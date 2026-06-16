import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EmbeddingPipeline } from '../../../src/workspace/EmbeddingPipeline';
import { VectorStore } from '../../../src/services/VectorStore';
import type { EmbeddingService } from '../../../src/services/EmbeddingService';
import type { WorkspaceIndexer } from '../../../src/workspace/WorkspaceIndexer';
import { WorkspaceMap } from '../../../src/workspace/WorkspaceMap';
import type { EmbeddingRecord } from '../../../src/types/workspace';

// ─── Test Helpers ──────────────────────────────────────────────────────────────

function makeEmbeddingService(dim = 4): EmbeddingService {
  return {
    embedFile: vi.fn(async (fileId: string, _content: string): Promise<EmbeddingRecord[]> => [
      {
        fileId,
        chunkIndex: 0,
        content: 'chunk content',
        vector: new Float32Array([1, 0, 0, 0]),
        tokenCount: 50,
        createdAt: Date.now(),
      },
    ]),
    embedText: vi.fn(async () => new Float32Array(dim)),
    embedTexts: vi.fn(async (texts: string[]) => texts.map(() => new Float32Array(dim))),
    chunkText: vi.fn((text: string) => [text]),
  } as unknown as EmbeddingService;
}

function makeFileNode(id: string, relPath: string, absPath: string, isEmbedded = false) {
  return {
    id,
    relativePath: relPath,
    absolutePath: absPath,
    language: 'typescript',
    sizeBytes: 100,
    lastModified: Date.now(),
    isIndexed: true,
    isEmbedded,
    symbols: [],
    imports: [],
    exports: [],
    tokenEstimate: 50,
    fileId: id,
  };
}

function makeIndexer(files: Map<string, ReturnType<typeof makeFileNode>>): WorkspaceIndexer {
  const map = new WorkspaceMap('/test/root');
  for (const [relPath, node] of files) {
    map.files.set(relPath, node as any);
  }

  return {
    getMap: () => map,
    docFrequencies: new Map(),
    termFrequencies: new Map(),
    docLengths: new Map(),
    avgDocLength: 0,
    status: { phase: 'complete', processed: 0, total: 0 },
  } as unknown as WorkspaceIndexer;
}

// ─── EmbeddingPipeline.runForAll ──────────────────────────────────────────────

describe('EmbeddingPipeline.runForAll', () => {
  let vectorStore: VectorStore;
  let embeddingService: EmbeddingService;
  let fileReader: (absPath: string) => Promise<string>;

  beforeEach(() => {
    vectorStore = new VectorStore();
    embeddingService = makeEmbeddingService();
    fileReader = vi.fn(async () => 'file content here');
  });

  it('embeds all non-embedded files in the workspace', async () => {
    const files = new Map([
      ['src/a.ts', makeFileNode('id-a', 'src/a.ts', '/test/root/src/a.ts')],
      ['src/b.ts', makeFileNode('id-b', 'src/b.ts', '/test/root/src/b.ts')],
    ]);
    const indexer = makeIndexer(files);
    const pipeline = new EmbeddingPipeline(embeddingService, vectorStore, fileReader);

    await pipeline.runForAll(indexer);

    expect(vi.mocked(embeddingService.embedFile)).toHaveBeenCalledTimes(2);
    expect(vectorStore.fileCount).toBe(2);
  });

  it('skips files already marked isEmbedded = true', async () => {
    const files = new Map([
      ['src/a.ts', makeFileNode('id-a', 'src/a.ts', '/test/root/src/a.ts', true)],  // already embedded
      ['src/b.ts', makeFileNode('id-b', 'src/b.ts', '/test/root/src/b.ts', false)],  // not embedded
    ]);
    const indexer = makeIndexer(files);
    const pipeline = new EmbeddingPipeline(embeddingService, vectorStore, fileReader);

    await pipeline.runForAll(indexer);

    // Only b.ts should be embedded
    expect(vi.mocked(embeddingService.embedFile)).toHaveBeenCalledTimes(1);
  });

  it('marks FileNode.isEmbedded = true after success', async () => {
    const nodeA = makeFileNode('id-a', 'src/a.ts', '/test/root/src/a.ts');
    const files = new Map([['src/a.ts', nodeA]]);
    const indexer = makeIndexer(files);
    const pipeline = new EmbeddingPipeline(embeddingService, vectorStore, fileReader);

    await pipeline.runForAll(indexer);

    expect(nodeA.isEmbedded).toBe(true);
  });

  it('calls onProgress callback for each embedded file', async () => {
    const files = new Map([
      ['src/a.ts', makeFileNode('id-a', 'src/a.ts', '/test/root/src/a.ts')],
      ['src/b.ts', makeFileNode('id-b', 'src/b.ts', '/test/root/src/b.ts')],
    ]);
    const indexer = makeIndexer(files);
    const pipeline = new EmbeddingPipeline(embeddingService, vectorStore, fileReader);

    const progressCalls: [number, number][] = [];
    await pipeline.runForAll(indexer, (processed, total) => {
      progressCalls.push([processed, total]);
    });

    expect(progressCalls).toHaveLength(2);
    expect(progressCalls[progressCalls.length - 1]![0]).toBe(2); // final processed count
  });

  it('continues despite embedding errors for individual files', async () => {
    vi.mocked(embeddingService.embedFile)
      .mockRejectedValueOnce(new Error('API error'))  // a.ts fails
      .mockResolvedValueOnce([                         // b.ts succeeds
        {
          fileId: 'id-b',
          chunkIndex: 0,
          content: 'content',
          vector: new Float32Array([1, 0, 0, 0]),
          tokenCount: 50,
          createdAt: Date.now(),
        },
      ]);

    const files = new Map([
      ['src/a.ts', makeFileNode('id-a', 'src/a.ts', '/test/root/src/a.ts')],
      ['src/b.ts', makeFileNode('id-b', 'src/b.ts', '/test/root/src/b.ts')],
    ]);
    const indexer = makeIndexer(files);
    const pipeline = new EmbeddingPipeline(embeddingService, vectorStore, fileReader);

    // Should NOT throw — errors are swallowed gracefully
    await expect(pipeline.runForAll(indexer)).resolves.toBeUndefined();

    // b.ts should still be embedded
    expect(vectorStore.fileCount).toBe(1);
  });

  it('skips empty files', async () => {
    vi.mocked(fileReader as any).mockResolvedValue('');

    const files = new Map([
      ['src/empty.ts', makeFileNode('id-empty', 'src/empty.ts', '/test/root/src/empty.ts')],
    ]);
    const indexer = makeIndexer(files);
    const pipeline = new EmbeddingPipeline(embeddingService, vectorStore, fileReader);

    await pipeline.runForAll(indexer);

    // embedFile should not be called for empty content
    expect(vi.mocked(embeddingService.embedFile)).not.toHaveBeenCalled();
    expect(vectorStore.size).toBe(0);
  });
});

// ─── EmbeddingPipeline.runForFile ─────────────────────────────────────────────

describe('EmbeddingPipeline.runForFile', () => {
  it('replaces stale vectors in the VectorStore', async () => {
    const vectorStore = new VectorStore();
    const embeddingService = makeEmbeddingService();
    const fileReader = vi.fn(async () => 'content');
    const pipeline = new EmbeddingPipeline(embeddingService, vectorStore, fileReader);

    const node = makeFileNode('fid', 'src/f.ts', '/root/src/f.ts');
    const indexer = makeIndexer(new Map([['src/f.ts', node]]));

    // First embed
    await pipeline.runForFile('fid', 'src/f.ts', '/root/src/f.ts', indexer);
    expect(vectorStore.size).toBe(1);

    // Second embed (should replace, not add)
    await pipeline.runForFile('fid', 'src/f.ts', '/root/src/f.ts', indexer);
    expect(vectorStore.size).toBe(1);  // still 1, not 2
  });
});
