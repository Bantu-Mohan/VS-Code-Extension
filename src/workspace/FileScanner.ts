import * as vscode from 'vscode';
import ignore from 'ignore';
import * as path from 'path';

/**
 * FileScanner discovers files recursively within a root directory.
 * Respects .gitignore and default ignore lists, and ignores files over 1MB.
 */
export class FileScanner {
  private readonly rootPath: string;
  private readonly gitignore = ignore();

  constructor(rootPath: string) {
    this.rootPath = rootPath;

    // Add standard defaults
    this.gitignore.add([
      'node_modules/**',
      '.git/**',
      'dist/**',
      'build/**',
      'out/**',
      '.vscode/**',
      'package-lock.json',
      'yarn.lock',
      'pnpm-lock.yaml',
      '*.vsix',
      '**/*.vsix',
      '.output/**',
      'coverage/**',
      'bin/**',
      'obj/**',
    ]);
  }

  /**
   * Loads the root .gitignore file if present.
   */
  async initialize(): Promise<void> {
    try {
      const gitignorePath = path.join(this.rootPath, '.gitignore');
      const gitignoreUri = vscode.Uri.file(gitignorePath);
      const content = await vscode.workspace.fs.readFile(gitignoreUri);
      const text = new TextDecoder().decode(content);
      this.gitignore.add(text);
    } catch {
      // No .gitignore present, continue with defaults
    }
  }

  /**
   * Scans the directories recursively and returns absolute paths.
   */
  async scan(): Promise<string[]> {
    const files: string[] = [];
    const config = vscode.workspace.getConfiguration('cortex');
    const maxFiles = config.get<number>('maxIndexedFiles') ?? 50000;

    await this.traverseDirectory(this.rootPath, files, maxFiles);
    return files;
  }

  private async traverseDirectory(
    currentPath: string,
    files: string[],
    maxFiles: number
  ): Promise<void> {
    if (files.length >= maxFiles) return;

    const uri = vscode.Uri.file(currentPath);
    try {
      const entries = await vscode.workspace.fs.readDirectory(uri);

      for (const [name, type] of entries) {
        const fullPath = path.join(currentPath, name);
        const relPath = path.relative(this.rootPath, fullPath).replace(/\\/g, '/');

        // Skip ignored paths (treating directories explicitly)
        const isDir = type === vscode.FileType.Directory;
        const checkPath = isDir ? `${relPath}/` : relPath;
        if (this.gitignore.ignores(checkPath)) {
          continue;
        }

        if (isDir) {
          await this.traverseDirectory(fullPath, files, maxFiles);
        } else if (type === vscode.FileType.File) {
          try {
            const stat = await vscode.workspace.fs.stat(vscode.Uri.file(fullPath));
            // Skip large binary files and logs (> 1MB)
            if (stat.size <= 1024 * 1024) {
              files.push(fullPath);
            }
          } catch {
            // Skip file if unreadable
          }
        }
      }
    } catch {
      // Skip directory if permission denied
    }
  }
}
