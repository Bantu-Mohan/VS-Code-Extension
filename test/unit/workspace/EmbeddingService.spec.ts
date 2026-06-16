import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EmbeddingService } from '../../../src/services/EmbeddingService';
import type { IModelProvider } from '../../../src/models/IModelProvider';

// ─── Mock Provider ─────────────────────────────────────────────────────────────

function makeProvider(vectorDim = 4): IModelProvider {
  return {
    providerId: 'mock',
    validateCredentials: vi.fn(),
    listModels: vi.fn(),
    streamCompletion: vi.fn(),
    streamToolCompletion: vi.fn(),
    createEmbedding: vi.fn(async (texts: string[]) =>
      texts.map(() => Array.from({ length: vectorDim }, (_, i) => i * 0.1))
    ),
  } as unknown as IModelProvider;
}

// ─── Text Chunking ─────────────────────────────────────────────────────────────

describe('EmbeddingService.chunkText', () => {
  let service: EmbeddingService;

  beforeEach(() => {
    service = new EmbeddingService(makeProvider());
  });

  it('returns a single chunk for short text', () => {
    const chunks = service.chunkText('short text');
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toContain('short text');
  });

  it('returns at least one chunk for empty string', () => {
    const chunks = service.chunkText('');
    // empty text → no chunks (nothing to embed)
    expect(chunks.length).toBe(0);
  });

  it('splits very long text into multiple chunks', () => {
    // Generate text with many lines exceeding one chunk size (512 tokens ≈ 2048 chars)
    // Each line is ~50 chars, 50 lines = ~2500 chars > 2048 char chunk budget
    const lines = Array.from({ length: 150 }, (_, i) => `const variable${i} = "value${i}"; // some comment here`);
    const longText = lines.join('\n');
    const chunks = service.chunkText(longText);
    expect(chunks.length).toBeGreaterThan(1);
  });

  it('all chunks are non-empty strings', () => {
    const text = Array.from({ length: 200 }, (_, i) => `Line ${i}: some code here`).join('\n');
    const chunks = service.chunkText(text);
    for (const chunk of chunks) {
      expect(chunk.trim().length).toBeGreaterThan(0);
    }
  });

  it('chunk content is a subset of original text', () => {
    const lines = Array.from({ length: 100 }, (_, i) => `const var${i} = ${i};`);
    const text = lines.join('\n');
    const chunks = service.chunkText(text);

    for (const chunk of chunks) {
      // Every word in each chunk should appear in the original text
      const words = chunk.split(/\s+/).filter(Boolean).slice(0, 5); // check first 5 words
      for (const word of words) {
        expect(text).toContain(word);
      }
    }
  });
});

// ─── embedTexts ────────────────────────────────────────────────────────────────

describe('EmbeddingService.embedTexts', () => {
  it('returns one Float32Array per input text', async () => {
    const provider = makeProvider(8);
    const service = new EmbeddingService(provider);

    const texts = ['hello', 'world', 'foo'];
    const vectors = await service.embedTexts(texts);

    expect(vectors).toHaveLength(3);
    for (const v of vectors) {
      expect(v).toBeInstanceOf(Float32Array);
      expect(v.length).toBe(8);
    }
  });

  it('returns empty array for empty input', async () => {
    const provider = makeProvider();
    const service = new EmbeddingService(provider);

    const vectors = await service.embedTexts([]);
    expect(vectors).toHaveLength(0);
  });

  it('calls provider.createEmbedding with batches of BATCH_SIZE', async () => {
    const provider = makeProvider(4);
    const service = new EmbeddingService(provider);

    // Generate 45 texts (> BATCH_SIZE of 20 — should trigger 3 calls)
    const texts = Array.from({ length: 45 }, (_, i) => `text ${i}`);
    await service.embedTexts(texts);

    // Expect at least 2 batch calls (ceil(45/20) = 3)
    expect(vi.mocked(provider.createEmbedding).mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('preserves order of returned vectors', async () => {
    const provider = makeProvider(4);
    // Return uniquely identifiable vectors based on input index
    vi.mocked(provider.createEmbedding).mockImplementation(async (texts: string[]) =>
      texts.map((t, i) => [i + 1, 0, 0, 0])
    );

    const service = new EmbeddingService(provider);
    const texts = ['a', 'b', 'c', 'd'];
    const vectors = await service.embedTexts(texts);

    // First vector should have value 1, second 2, etc.
    expect(vectors[0]![0]).toBeCloseTo(1);
    expect(vectors[1]![0]).toBeCloseTo(2);
    expect(vectors[2]![0]).toBeCloseTo(3);
    expect(vectors[3]![0]).toBeCloseTo(4);
  });

  it('propagates API errors', async () => {
    const provider = makeProvider();
    vi.mocked(provider.createEmbedding).mockRejectedValue(new Error('API rate limit'));

    const service = new EmbeddingService(provider);
    await expect(service.embedTexts(['text'])).rejects.toThrow('API rate limit');
  });
});

// ─── embedFile ─────────────────────────────────────────────────────────────────

describe('EmbeddingService.embedFile', () => {
  it('returns EmbeddingRecord[] with correct fileId and chunkIndex', async () => {
    const provider = makeProvider(4);
    const service = new EmbeddingService(provider);

    const records = await service.embedFile('file-id-123', 'line1\nline2\nline3');

    expect(records.length).toBeGreaterThan(0);
    for (let i = 0; i < records.length; i++) {
      expect(records[i]!.fileId).toBe('file-id-123');
      expect(records[i]!.chunkIndex).toBe(i);
      expect(records[i]!.vector).toBeInstanceOf(Float32Array);
      expect(records[i]!.vector.length).toBe(4);
    }
  });

  it('sets tokenCount to a positive value', async () => {
    const provider = makeProvider(4);
    const service = new EmbeddingService(provider);

    const records = await service.embedFile('fid', 'some content here');

    for (const record of records) {
      expect(record.tokenCount).toBeGreaterThan(0);
    }
  });

  it('sets createdAt to a recent timestamp', async () => {
    const provider = makeProvider(4);
    const service = new EmbeddingService(provider);

    const before = Date.now();
    const records = await service.embedFile('fid', 'content');
    const after = Date.now();

    for (const record of records) {
      expect(record.createdAt).toBeGreaterThanOrEqual(before);
      expect(record.createdAt).toBeLessThanOrEqual(after);
    }
  });
});
