import type { EmbeddingRecord, SimilarityResult } from '../types/workspace';
import { Logger } from '../utils/logger';

const logger = Logger.getInstance();

/**
 * Internal record adds relativePath to EmbeddingRecord for efficient search results.
 */
interface StoredRecord {
  record: EmbeddingRecord;
  relativePath: string;
  /** Pre-computed vector magnitude for cosine similarity optimization */
  magnitude: number;
}

/**
 * VectorStore — in-memory vector similarity store for semantic code search.
 *
 * Stores Float32Array embedding vectors alongside file metadata and provides
 * fast cosine-similarity search across all stored chunks. For v1, this is a
 * linear-scan store which is sufficient for workspaces with < 50k chunks.
 *
 * Architecture:
 * - Records are grouped by fileId for efficient deletion (incremental indexing)
 * - Magnitudes are pre-computed on add() to avoid redundant sqrt() on every search
 * - Returned SimilarityResults are sorted descending by cosine score
 */
export class VectorStore {
  /** fileId → StoredRecord[] (all chunks for that file) */
  private readonly index: Map<string, StoredRecord[]> = new Map();

  // ─── Mutation ─────────────────────────────────────────────────────────────

  /**
   * Store one embedding record for the given file.
   * If a previous record with the same fileId+chunkIndex exists, it is replaced.
   */
  add(record: EmbeddingRecord, relativePath: string): void {
    const magnitude = VectorStore.magnitude(record.vector);
    if (magnitude === 0) {
      logger.warn(`[VectorStore] Zero-magnitude vector for file "${relativePath}" chunk ${record.chunkIndex} — skipping`);
      return;
    }

    const stored: StoredRecord = { record, relativePath, magnitude };
    const existing = this.index.get(record.fileId);

    if (existing) {
      // Replace existing chunk at same index, or append
      const idx = existing.findIndex((r) => r.record.chunkIndex === record.chunkIndex);
      if (idx >= 0) {
        existing[idx] = stored;
      } else {
        existing.push(stored);
      }
    } else {
      this.index.set(record.fileId, [stored]);
    }
  }

  /**
   * Remove all chunks for a given file (used during incremental re-indexing).
   */
  deleteByFileId(fileId: string): void {
    this.index.delete(fileId);
  }

  /** Remove all records */
  clear(): void {
    this.index.clear();
  }

  // ─── Query ────────────────────────────────────────────────────────────────

  /**
   * Find the topK most similar chunks to the query vector.
   * Uses cosine similarity. Returns results sorted descending by score.
   *
   * The query vector must have the same dimensionality as stored vectors.
   * A single file may appear multiple times (once per chunk).
   */
  search(queryVector: Float32Array, topK = 10): SimilarityResult[] {
    const qMag = VectorStore.magnitude(queryVector);
    if (qMag === 0) return [];

    const results: Array<{ fileId: string; relativePath: string; score: number; chunkContent: string }> = [];

    for (const chunks of this.index.values()) {
      for (const stored of chunks) {
        const dot = VectorStore.dot(queryVector, stored.record.vector);
        const score = dot / (qMag * stored.magnitude);
        // Clamp to [0, 1] — negative similarity is treated as irrelevant
        if (score > 0) {
          results.push({
            fileId: stored.record.fileId,
            relativePath: stored.relativePath,
            score,
            chunkContent: stored.record.content,
          });
        }
      }
    }

    // Sort descending by score, trim to topK
    results.sort((a, b) => b.score - a.score);
    return results.slice(0, topK);
  }

  /**
   * Returns the best similarity score per unique file (de-duplicated across chunks).
   * Useful when you only want one result per file.
   */
  searchByFile(queryVector: Float32Array, topK = 10): SimilarityResult[] {
    const all = this.search(queryVector, topK * 4); // over-fetch, then dedupe
    const seen = new Set<string>();
    const deduped: SimilarityResult[] = [];

    for (const r of all) {
      if (!seen.has(r.fileId)) {
        seen.add(r.fileId);
        deduped.push(r);
        if (deduped.length >= topK) break;
      }
    }

    return deduped;
  }

  // ─── Metrics ──────────────────────────────────────────────────────────────

  /** Total number of stored embedding records (across all chunks and files) */
  get size(): number {
    let count = 0;
    for (const chunks of this.index.values()) {
      count += chunks.length;
    }
    return count;
  }

  /** Number of unique files with at least one embedding */
  get fileCount(): number {
    return this.index.size;
  }

  // ─── Static Math Helpers ──────────────────────────────────────────────────

  /** Dot product of two equal-length Float32Array vectors */
  static dot(a: Float32Array, b: Float32Array): number {
    const len = Math.min(a.length, b.length);
    let sum = 0;
    for (let i = 0; i < len; i++) {
      sum += a[i]! * b[i]!;
    }
    return sum;
  }

  /** Euclidean magnitude (L2 norm) of a Float32Array vector */
  static magnitude(v: Float32Array): number {
    let sum = 0;
    for (let i = 0; i < v.length; i++) {
      sum += v[i]! * v[i]!;
    }
    return Math.sqrt(sum);
  }

  /** Cosine similarity between two vectors (range: -1 to 1) */
  static cosineSimilarity(a: Float32Array, b: Float32Array): number {
    const magA = VectorStore.magnitude(a);
    const magB = VectorStore.magnitude(b);
    if (magA === 0 || magB === 0) return 0;
    return VectorStore.dot(a, b) / (magA * magB);
  }
}
