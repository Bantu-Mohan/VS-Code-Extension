import { describe, it, expect } from 'vitest';
import { ContextSelector } from '../../../src/workspace/ContextSelector';
import type { WorkspaceIndexer } from '../../../src/workspace/WorkspaceIndexer';
import { WorkspaceMap } from '../../../src/workspace/WorkspaceMap';

describe('ContextSelector', () => {
  it('should score and select relevant files matching query', () => {
    // 1. Create a dummy map and indexer structure
    const map = new WorkspaceMap('/test/root');
    map.files.set('src/foo.ts', {
      id: 'foo-id',
      relativePath: 'src/foo.ts',
      absolutePath: '/test/root/src/foo.ts',
      language: 'typescript',
      sizeBytes: 100,
      lastModified: Date.now(),
      isIndexed: true,
      isEmbedded: false,
      symbols: [
        { name: 'MyClass', kind: 'class' as any, range: { start: 0, end: 10 } },
      ],
      imports: [],
      exports: [],
      tokenEstimate: 50,
    });
    map.files.set('src/bar.ts', {
      id: 'bar-id',
      relativePath: 'src/bar.ts',
      absolutePath: '/test/root/src/bar.ts',
      language: 'typescript',
      sizeBytes: 100,
      lastModified: Date.now(),
      isIndexed: true,
      isEmbedded: false,
      symbols: [],
      imports: [],
      exports: [],
      tokenEstimate: 40,
    });

    const docFrequencies = new Map<string, number>([
      ['myclass', 1],
      ['foo', 1],
    ]);
    const termFrequencies = new Map<string, Map<string, number>>([
      ['src/foo.ts', new Map([['myclass', 1]])],
      ['src/bar.ts', new Map([['bar', 1]])],
    ]);
    const docLengths = new Map<string, number>([
      ['src/foo.ts', 10],
      ['src/bar.ts', 10],
    ]);

    const mockIndexer = {
      getMap: () => map,
      docFrequencies,
      termFrequencies,
      docLengths,
      avgDocLength: 10,
    } as unknown as WorkspaceIndexer;

    const selector = new ContextSelector(mockIndexer);

    // 2. Select with query matching Class name
    const results1 = selector.select('MyClass');
    expect(results1.length).toBe(1);
    expect(results1[0].relativePath).toBe('src/foo.ts');
    expect(results1[0].scores.symbol).toBeGreaterThan(0);

    // 3. Select with query matching filename/path
    const results2 = selector.select('foo');
    expect(results2.length).toBe(1);
    expect(results2[0].relativePath).toBe('src/foo.ts');
    expect(results2[0].scores.path).toBeGreaterThan(0);
  });

  it('should respect token budget packing limit', () => {
    const map = new WorkspaceMap('/test/root');
    map.files.set('file1.ts', {
      id: 'id1',
      relativePath: 'file1.ts',
      absolutePath: '/test/root/file1.ts',
      language: 'typescript',
      sizeBytes: 100,
      lastModified: Date.now(),
      isIndexed: true,
      isEmbedded: false,
      symbols: [],
      imports: [],
      exports: [],
      tokenEstimate: 50,
    });
    map.files.set('file2.ts', {
      id: 'id2',
      relativePath: 'file2.ts',
      absolutePath: '/test/root/file2.ts',
      language: 'typescript',
      sizeBytes: 100,
      lastModified: Date.now(),
      isIndexed: true,
      isEmbedded: false,
      symbols: [],
      imports: [],
      exports: [],
      tokenEstimate: 60,
    });

    const docFrequencies = new Map<string, number>([['test', 2]]);
    const termFrequencies = new Map<string, Map<string, number>>([
      ['file1.ts', new Map([['test', 1]])],
      ['file2.ts', new Map([['test', 1]])],
    ]);
    const docLengths = new Map<string, number>([
      ['file1.ts', 10],
      ['file2.ts', 10],
    ]);

    const mockIndexer = {
      getMap: () => map,
      docFrequencies,
      termFrequencies,
      docLengths,
      avgDocLength: 10,
    } as unknown as WorkspaceIndexer;

    const selector = new ContextSelector(mockIndexer);

    // Score both, but set budget to 80 (only fits one of them or first one)
    const results = selector.select('test', 80);
    expect(results.length).toBe(1);
    expect(results[0].relativePath).toBe('file1.ts');
  });
});
