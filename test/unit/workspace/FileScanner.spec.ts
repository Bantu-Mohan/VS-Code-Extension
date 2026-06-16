import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FileScanner } from '../../../src/workspace/FileScanner';
import * as vscode from 'vscode';
import * as path from 'path';

describe('FileScanner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should initialize and load .gitignore', async () => {
    const gitignoreContent = 'ignored_file.txt\ntarget/\n';
    vi.mocked(vscode.workspace.fs.readFile).mockResolvedValueOnce(
      new TextEncoder().encode(gitignoreContent)
    );

    const scanner = new FileScanner('/test/root');
    await scanner.initialize();

    expect(vscode.workspace.fs.readFile).toHaveBeenCalledWith(
      expect.objectContaining({ fsPath: path.join('/test/root', '.gitignore') })
    );
  });

  it('should recursively scan directory and respect ignore rules', async () => {
    const mockEntries: [string, number][] = [
      ['file1.ts', 1], // File
      ['node_modules', 2], // Directory
      ['subdir', 2], // Directory
      ['large_file.bin', 1], // File
    ];

    const mockSubdirEntries: [string, number][] = [
      ['file2.js', 1], // File
      ['ignored.vsix', 1], // File
    ];

    vi.mocked(vscode.workspace.fs.readDirectory).mockImplementation(async (uri: any) => {
      const p = uri.fsPath.replace(/\\/g, '/');
      if (p.endsWith('subdir')) {
        return mockSubdirEntries;
      }
      return mockEntries;
    });

    vi.mocked(vscode.workspace.fs.stat).mockImplementation(async (uri: any) => {
      const p = uri.fsPath.replace(/\\/g, '/');
      if (p.endsWith('large_file.bin')) {
        return { size: 2 * 1024 * 1024 } as any; // 2MB (too large)
      }
      return { size: 100 } as any; // 100 bytes
    });

    const scanner = new FileScanner('/test/root');
    const files = await scanner.scan();

    const normalizedFiles = files.map(f => f.replace(/\\/g, '/'));
    expect(normalizedFiles).toContain('/test/root/file1.ts');
    expect(normalizedFiles).toContain('/test/root/subdir/file2.js');
    expect(normalizedFiles).not.toContain('/test/root/node_modules');
    expect(normalizedFiles).not.toContain('/test/root/large_file.bin');
    expect(normalizedFiles).not.toContain('/test/root/subdir/ignored.vsix');
    expect(normalizedFiles.length).toBe(2);
  });
});
