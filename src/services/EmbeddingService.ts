import type { IModelProvider } from '../models/IModelProvider';
import type { EmbeddingRecord } from '../types/workspace';
import { DEFAULT_EMBEDDING_MODEL } from '../models/ModelRegistry';
import { Logger } from '../utils/logger';

const logger = Logger.getInstance();

/** Characters-to-tokens ratio used for budget estimation (conservative) */
const CHARS_PER_TOKEN = 4;

/** Maximum tokens per chunk — matches text-embedding-3-small's 8192 ctx but we stay conservative */
const CHUNK_TOKENS = 512;

/** Overlap between consecutive chunks in tokens — reduces context loss at boundaries */
const OVERLAP_TOKENS = 64;

/** Maximum number of texts per embedding API call */
const BATCH_SIZE = 20;

/** Delay between consecutive batches to reduce rate-limit pressure (ms) */
const BATCH_DELAY_MS = 150;

/**
 * EmbeddingService — generates Float32Array embeddings for text via the GitHub Models API.
 *
 * Responsibilities:
 * 1. Chunk long source files into overlapping windows for embedding
 * 2. Batch texts into groups of BATCH_SIZE to minimize API round-trips
 * 3. Convert API float[] responses to Float32Array for memory efficiency
 * 4. Expose errors cleanly so EmbeddingPipeline can decide whether to retry/skip
 */
export class EmbeddingService {
  private readonly provider: IModelProvider;
  private readonly model: string;

  constructor(provider: IModelProvider, model: string = DEFAULT_EMBEDDING_MODEL) {
    this.provider = provider;
    this.model = model;
  }

  // ─── Public API ────────────────────────────────────────────────────────────

  /**
   * Embed an array of raw text strings.
   * Batches internally and returns one Float32Array per input text (in order).
   */
  async embedTexts(texts: string[]): Promise<Float32Array[]> {
    if (texts.length === 0) return [];

    const allVectors: Float32Array[] = new Array(texts.length);
    const batches = this.createBatches(texts, BATCH_SIZE);

    let globalIdx = 0;

    for (const batch of batches) {
      logger.debug(`[EmbeddingService] Embedding batch of ${batch.length} texts via "${this.model}"`);

      try {
        const rawVectors = await this.provider.createEmbedding(batch, this.model);

        for (let i = 0; i < rawVectors.length; i++) {
          allVectors[globalIdx++] = new Float32Array(rawVectors[i]!);
        }
      } catch (error) {
        logger.error(`[EmbeddingService] Batch embedding failed: ${String(error)}`);
        throw error; // propagate — pipeline decides whether to continue
      }

      if (batches.indexOf(batch) < batches.length - 1) {
        await delay(BATCH_DELAY_MS);
      }
    }

    return allVectors;
  }

  /**
   * Embed a single text string. Convenience wrapper around embedTexts().
   */
  async embedText(text: string): Promise<Float32Array> {
    const [vector] = await this.embedTexts([text]);
    if (!vector) throw new Error('[EmbeddingService] No vector returned for single text');
    return vector;
  }

  /**
   * Chunk a source file's text content into overlapping windows ready for embedding.
   *
   * Strategy:
   * - Split by newlines to preserve code structure
   * - Accumulate lines until chunk token budget is exhausted
   * - Emit chunk; backtrack by OVERLAP_TOKENS lines before starting the next chunk
   *
   * Returns at least one chunk even for very short texts.
   */
  chunkText(text: string): string[] {
    const lines = text.split('\n');
    const chunkCharBudget = CHUNK_TOKENS * CHARS_PER_TOKEN;
    const overlapCharBudget = OVERLAP_TOKENS * CHARS_PER_TOKEN;

    const chunks: string[] = [];
    let startLine = 0;

    while (startLine < lines.length) {
      let charCount = 0;
      let endLine = startLine;

      // Accumulate lines up to chunk size
      while (endLine < lines.length) {
        const lineLen = (lines[endLine]?.length ?? 0) + 1; // +1 for \n
        if (charCount + lineLen > chunkCharBudget && endLine > startLine) {
          break;
        }
        charCount += lineLen;
        endLine++;
      }

      const chunkText = lines.slice(startLine, endLine).join('\n').trim();
      if (chunkText.length > 0) {
        chunks.push(chunkText);
      }

      if (endLine >= lines.length) break;

      // Move forward but keep overlap: backtrack from endLine by overlap amount
      let overlapChars = 0;
      let backLine = endLine;
      while (backLine > startLine && overlapChars < overlapCharBudget) {
        backLine--;
        overlapChars += (lines[backLine]?.length ?? 0) + 1;
      }

      startLine = backLine === startLine ? endLine : backLine;
    }

    // Always return at least one chunk
    if (chunks.length === 0 && text.trim().length > 0) {
      chunks.push(text.trim().slice(0, chunkCharBudget));
    }

    return chunks;
  }

  /**
   * Full pipeline: chunk a file's content, embed all chunks, and return EmbeddingRecords.
   * The caller is responsible for storing records in VectorStore.
   */
  async embedFile(
    fileId: string,
    content: string,
    createdAt = Date.now()
  ): Promise<EmbeddingRecord[]> {
    const chunks = this.chunkText(content);
    logger.debug(`[EmbeddingService] File "${fileId}" → ${chunks.length} chunk(s)`);

    const vectors = await this.embedTexts(chunks);

    return chunks.map((chunkContent, idx) => ({
      fileId,
      chunkIndex: idx,
      content: chunkContent,
      vector: vectors[idx]!,
      tokenCount: Math.ceil(chunkContent.length / CHARS_PER_TOKEN),
      createdAt,
    }));
  }

  // ─── Private Helpers ───────────────────────────────────────────────────────

  private createBatches<T>(items: T[], size: number): T[][] {
    const batches: T[][] = [];
    for (let i = 0; i < items.length; i += size) {
      batches.push(items.slice(i, i + size));
    }
    return batches;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
