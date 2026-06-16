import type { WorkspaceIndexer } from './WorkspaceIndexer';
import type { VectorStore } from '../services/VectorStore';
import type { FileScore } from '../types/workspace';
import { Logger } from '../utils/logger';

const logger = Logger.getInstance();

/**
 * ContextSelector implements BM25 relevance scoring, combining term frequencies,
 * path matching, and symbol mapping to select the most relevant files.
 *
 * When a VectorStore is provided, the async selectWithSemantic() method blends
 * BM25 scores with cosine-similarity scores for improved recall on conceptual queries.
 */
export class ContextSelector {
  private readonly indexer: WorkspaceIndexer;
  private readonly vectorStore: VectorStore | undefined;
  private readonly k1 = 1.2;
  private readonly b = 0.75;

  /** BM25-to-semantic blend weights (must sum to 1.0) */
  private readonly BM25_WEIGHT = 0.6;
  private readonly SEMANTIC_WEIGHT = 0.4;

  constructor(indexer: WorkspaceIndexer, vectorStore?: VectorStore) {
    this.indexer = indexer;
    this.vectorStore = vectorStore;
  }

  /**
   * Evaluates workspace relevance for a search query and returns files matching within the token budget.
   */
  select(query: string, maxTokens = 32000): FileScore[] {
    const queryTerms = this.tokenizeQuery(query);
    if (queryTerms.length === 0) return [];

    const map = this.indexer.getMap();
    const N = map.files.size;
    if (N === 0) return [];

    const scores: FileScore[] = [];

    // Precompute IDF for each unique query term
    const idfMap = new Map<string, number>();
    const uniqueQueryTerms = Array.from(new Set(queryTerms));
    for (const term of uniqueQueryTerms) {
      const n = this.indexer.docFrequencies.get(term) || 0;
      // BM25 IDF formula capped at 0
      const idf = Math.max(0.0001, Math.log(1 + (N - n + 0.5) / (n + 0.5)));
      idfMap.set(term, idf);
    }

    for (const [relPath, fileNode] of map.files) {
      // 1. BM25 text content scoring
      let bm25Score = 0;
      const tfMap = this.indexer.termFrequencies.get(relPath);
      const docLen = this.indexer.docLengths.get(relPath) || 0;
      const avgdl = this.indexer.avgDocLength;

      if (tfMap && docLen > 0 && avgdl > 0) {
        for (const term of uniqueQueryTerms) {
          const tf = tfMap.get(term) || 0;
          if (tf > 0) {
            const idf = idfMap.get(term) || 0;
            const numerator = tf * (this.k1 + 1);
            const denominator = tf + this.k1 * (1 - this.b + this.b * (docLen / avgdl));
            bm25Score += idf * (numerator / denominator);
          }
        }
      }

      // 2. Path matching scoring
      let pathScore = 0;
      const relPathLower = relPath.toLowerCase();
      for (const term of uniqueQueryTerms) {
        if (relPathLower.includes(term)) {
          // Bonus if the filename itself (ends with term) matches
          pathScore += relPathLower.endsWith(term) ? 3.0 : 1.5;
        }
      }

      // 3. Symbol matching scoring
      let symbolScore = 0;
      for (const sym of fileNode.symbols) {
        const symNameLower = sym.name.toLowerCase();
        for (const term of uniqueQueryTerms) {
          if (symNameLower === term) {
            symbolScore += 2.0; // Exact match
          } else if (symNameLower.includes(term)) {
            symbolScore += 0.5; // Partial match
          }
        }
      }

      const totalScore = bm25Score + pathScore + symbolScore;

      if (totalScore > 0) {
        scores.push({
          fileId: fileNode.id,
          relativePath: relPath,
          scores: {
            bm25: bm25Score,
            recency: 0,
            path: pathScore,
            imports: 0,
            symbol: symbolScore,
            semantic: 0,
          },
          totalScore,
          tokenCount: fileNode.tokenEstimate,
        });
      }
    }

    // Sort by descending total score
    scores.sort((a, b) => b.totalScore - a.totalScore);

    // Pack files within the max token limit
    const selected: FileScore[] = [];
    let currentTokens = 0;
    for (const score of scores) {
      if (currentTokens + score.tokenCount <= maxTokens) {
        selected.push(score);
        currentTokens += score.tokenCount;
      } else {
        break; // Stop packing once token budget limit is reached
      }
    }

    return selected;
  }

  /**
   * Semantic + BM25 hybrid selection.
   *
   * Given a pre-computed query vector (Float32Array from EmbeddingService),
   * blends BM25 keyword relevance with cosine-similarity semantic scores.
   *
   * Blend formula:
   *   totalScore = BM25_WEIGHT * normalizedBM25 + SEMANTIC_WEIGHT * cosineSim
   *
   * Files that appear only in semantic results (missed by keyword search) are
   * included with a pure semantic score — expanding recall for conceptual queries.
   *
   * @param query        Raw query text for BM25 scoring
   * @param queryVector  Pre-computed embedding of the query text
   * @param maxTokens    Token budget for context packing
   */
  selectWithSemantic(
    query: string,
    queryVector: Float32Array,
    maxTokens = 32000
  ): FileScore[] {
    if (!this.vectorStore || this.vectorStore.size === 0) {
      // Fall back to BM25-only if no vectors are stored
      return this.select(query, maxTokens);
    }

    const map = this.indexer.getMap();

    // 1. BM25 results (may not include all semantically relevant files)
    const bm25Results = this.select(query, maxTokens);

    // Normalise BM25 scores to [0, 1]
    const maxBM25 = bm25Results.length > 0
      ? Math.max(...bm25Results.map((r) => r.totalScore))
      : 1;
    const bm25ByPath = new Map<string, FileScore>(bm25Results.map((r) => [r.relativePath, r]));

    // 2. Semantic results (top 20 chunks, de-duplicated to one per file)
    const semanticResults = this.vectorStore.searchByFile(queryVector, 20);
    const semanticByPath = new Map<string, number>(
      semanticResults.map((r) => [r.relativePath, r.score])
    );

    // 3. Merge: union of BM25 + semantic file sets
    const allPaths = new Set<string>([
      ...bm25ByPath.keys(),
      ...semanticByPath.keys(),
    ]);

    const merged: FileScore[] = [];

    for (const relPath of allPaths) {
      const bm25Score = bm25ByPath.get(relPath);
      const semanticScore = semanticByPath.get(relPath) ?? 0;
      const normalizedBM25 = bm25Score ? bm25Score.totalScore / maxBM25 : 0;

      const blendedTotal =
        this.BM25_WEIGHT * normalizedBM25 + this.SEMANTIC_WEIGHT * semanticScore;

      if (blendedTotal <= 0) continue;

      const fileNode = map.files.get(relPath);
      if (!fileNode) continue;

      merged.push({
        fileId: fileNode.id,
        relativePath: relPath,
        scores: {
          bm25: bm25Score?.scores.bm25 ?? 0,
          recency: 0,
          path: bm25Score?.scores.path ?? 0,
          imports: 0,
          symbol: bm25Score?.scores.symbol ?? 0,
          semantic: semanticScore,
        },
        totalScore: blendedTotal,
        tokenCount: fileNode.tokenEstimate,
      });
    }

    // 4. Sort and apply token budget
    merged.sort((a, b) => b.totalScore - a.totalScore);

    const selected: FileScore[] = [];
    let currentTokens = 0;
    for (const score of merged) {
      if (currentTokens + score.tokenCount <= maxTokens) {
        selected.push(score);
        currentTokens += score.tokenCount;
      } else {
        break;
      }
    }

    logger.debug(
      `[ContextSelector] selectWithSemantic: ${bm25Results.length} BM25 + ${semanticResults.length} semantic → ${selected.length} merged`
    );

    return selected;
  }

  private tokenizeQuery(query: string): string[] {
    // Standardize query tokens using indexer tokenization rules
    const rawTerms = query.split(/[^a-zA-Z0-9_]+/);
    const terms: string[] = [];

    for (const t of rawTerms) {
      if (t && t.length > 1) {
        terms.push(t.toLowerCase());
      }
    }
    return terms;
  }
}
