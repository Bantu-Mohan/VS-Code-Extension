import { describe, it, expect, beforeEach } from 'vitest';
import { VectorStore } from '../../../src/services/VectorStore';
import type { EmbeddingRecord } from '../../../src/types/workspace';

/** Helper: create a fake EmbeddingRecord with a deterministic vector */
function makeRecord(
  fileId: string,
  chunkIndex: number,
  values: number[],
  content = `Content for ${fileId} chunk ${chunkIndex}`
): EmbeddingRecord {
  return {
    fileId,
    chunkIndex,
    content,
    vector: new Float32Array(values),
    tokenCount: 100,
    createdAt: Date.now(),
  };
}

// ─── Static Math Helpers ───────────────────────────────────────────────────────

describe('VectorStore static math', () => {
  it('computes dot product correctly', () => {
    const a = new Float32Array([1, 2, 3]);
    const b = new Float32Array([4, 5, 6]);
    expect(VectorStore.dot(a, b)).toBeCloseTo(32); // 1*4 + 2*5 + 3*6
  });

  it('computes magnitude correctly', () => {
    const v = new Float32Array([3, 4]); // magnitude = 5
    expect(VectorStore.magnitude(v)).toBeCloseTo(5);
  });

  it('computes cosine similarity of parallel vectors as 1', () => {
    const a = new Float32Array([1, 0, 0]);
    const b = new Float32Array([2, 0, 0]);
    expect(VectorStore.cosineSimilarity(a, b)).toBeCloseTo(1.0);
  });

  it('computes cosine similarity of orthogonal vectors as 0', () => {
    const a = new Float32Array([1, 0]);
    const b = new Float32Array([0, 1]);
    expect(VectorStore.cosineSimilarity(a, b)).toBeCloseTo(0);
  });

  it('returns 0 cosine similarity for zero vector', () => {
    const a = new Float32Array([0, 0]);
    const b = new Float32Array([1, 0]);
    expect(VectorStore.cosineSimilarity(a, b)).toBe(0);
  });
});

// ─── Store Mutation ────────────────────────────────────────────────────────────

describe('VectorStore add / size', () => {
  let store: VectorStore;

  beforeEach(() => {
    store = new VectorStore();
  });

  it('starts empty', () => {
    expect(store.size).toBe(0);
    expect(store.fileCount).toBe(0);
  });

  it('adds records and reports correct size and fileCount', () => {
    store.add(makeRecord('file1', 0, [1, 0, 0]), 'src/file1.ts');
    store.add(makeRecord('file1', 1, [0, 1, 0]), 'src/file1.ts');
    store.add(makeRecord('file2', 0, [0, 0, 1]), 'src/file2.ts');

    expect(store.size).toBe(3);
    expect(store.fileCount).toBe(2);
  });

  it('replaces existing chunk with same fileId + chunkIndex', () => {
    store.add(makeRecord('file1', 0, [1, 0, 0], 'old content'), 'src/file1.ts');
    store.add(makeRecord('file1', 0, [0, 1, 0], 'new content'), 'src/file1.ts');

    // Should still be 1 record (replaced, not appended)
    expect(store.size).toBe(1);
  });

  it('skips zero-magnitude vectors', () => {
    store.add(makeRecord('bad', 0, [0, 0, 0]), 'bad.ts');
    expect(store.size).toBe(0);
  });

  it('deleteByFileId removes all chunks for a file', () => {
    store.add(makeRecord('file1', 0, [1, 0, 0]), 'src/file1.ts');
    store.add(makeRecord('file1', 1, [0, 1, 0]), 'src/file1.ts');
    store.add(makeRecord('file2', 0, [0, 0, 1]), 'src/file2.ts');

    store.deleteByFileId('file1');

    expect(store.size).toBe(1);
    expect(store.fileCount).toBe(1);
  });

  it('clear() empties the store', () => {
    store.add(makeRecord('file1', 0, [1, 0, 0]), 'src/file1.ts');
    store.clear();

    expect(store.size).toBe(0);
    expect(store.fileCount).toBe(0);
  });
});

// ─── Search ────────────────────────────────────────────────────────────────────

describe('VectorStore search', () => {
  let store: VectorStore;

  beforeEach(() => {
    store = new VectorStore();
    // file1 points in +X direction, file2 in +Y, file3 in +Z
    store.add(makeRecord('f1', 0, [1, 0, 0]), 'file1.ts');
    store.add(makeRecord('f2', 0, [0, 1, 0]), 'file2.ts');
    store.add(makeRecord('f3', 0, [0, 0, 1]), 'file3.ts');
  });

  it('returns empty array for zero query vector', () => {
    const results = store.search(new Float32Array([0, 0, 0]), 10);
    expect(results).toHaveLength(0);
  });

  it('ranks the most similar vector first', () => {
    // Query aligns with file1
    const results = store.search(new Float32Array([1, 0, 0]), 3);
    expect(results[0]?.fileId).toBe('f1');
    expect(results[0]?.score).toBeCloseTo(1.0);
  });

  it('excludes orthogonal vectors (score = 0)', () => {
    // Query in +X — file2 (+Y) and file3 (+Z) are orthogonal
    const results = store.search(new Float32Array([1, 0, 0]), 10);
    // Only file1 should appear (score > 0)
    expect(results).toHaveLength(1);
    expect(results[0]?.fileId).toBe('f1');
  });

  it('respects topK limit', () => {
    // Add a 4th file in a diagonal direction — now all 4 have positive similarity
    store.add(makeRecord('f4', 0, [1, 1, 1]), 'file4.ts');

    // Query in [1, 1, 1] direction — all 4 have positive similarity
    const results = store.search(new Float32Array([1, 1, 1]), 2);
    expect(results.length).toBeLessThanOrEqual(2);
  });

  it('searchByFile de-duplicates multiple chunks from the same file', () => {
    // file1 has two chunks, both pointing in +X direction
    store.add(makeRecord('f1', 1, [0.9, 0, 0]), 'file1.ts');

    const results = store.searchByFile(new Float32Array([1, 0, 0]), 5);
    // file1 should appear only once despite having 2 chunks
    const f1Count = results.filter((r) => r.fileId === 'f1').length;
    expect(f1Count).toBe(1);
  });

  it('searchByFile returns best-scoring result for de-duped file', () => {
    // Add a lower-score chunk for f1
    store.add(makeRecord('f1', 1, [0.1, 0.99, 0]), 'file1.ts'); // more Y than X

    const results = store.searchByFile(new Float32Array([1, 0, 0]), 5);
    const f1Result = results.find((r) => r.fileId === 'f1');
    // Should pick the higher scoring chunk (chunk 0 = [1,0,0])
    expect(f1Result?.score).toBeGreaterThan(0.9);
  });
});
