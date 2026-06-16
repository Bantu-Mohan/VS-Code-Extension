import * as vscode from 'vscode';
import * as path from 'path';
import { WorkspaceMap } from './WorkspaceMap';
import { FileScanner } from './FileScanner';
import { SymbolExtractor } from './SymbolExtractor';
import { DependencyAnalyzer } from './DependencyAnalyzer';
import type { EmbeddingPipeline } from './EmbeddingPipeline';
import type { FileNode, IndexingStatus } from '../types/workspace';
import { Logger } from '../utils/logger';

const logger = Logger.getInstance();

/**
 * WorkspaceIndexer orchestrates the workspace indexing pipeline.
 * Extracts symbols and dependencies, maps files to terms, and builds the BM25 index.
 */
export class WorkspaceIndexer {
  private readonly rootPath: string;
  private readonly workspaceMap: WorkspaceMap;

  // BM25 Indexes
  readonly docFrequencies: Map<string, number> = new Map(); // term -> doc count
  readonly termFrequencies: Map<string, Map<string, number>> = new Map(); // fileRelativePath -> term -> count
  readonly docLengths: Map<string, number> = new Map(); // fileRelativePath -> term count
  avgDocLength = 0;

  // Status & Event Listeners
  status: IndexingStatus = { phase: 'idle', processed: 0, total: 0 };
  private progressListeners: ((status: IndexingStatus) => void)[] = [];

  /** Optional semantic embedding pipeline — set before startIndexing() */
  private embeddingPipeline?: EmbeddingPipeline;

  constructor(rootPath: string) {
    this.rootPath = rootPath.replace(/\\/g, '/');
    this.workspaceMap = new WorkspaceMap(this.rootPath);
  }

  /**
   * Register a semantic EmbeddingPipeline that runs after BM25 extraction.
   * Call this before startIndexing() to activate the embedding phase.
   */
  setEmbeddingPipeline(pipeline: EmbeddingPipeline): void {
    this.embeddingPipeline = pipeline;
    logger.info('[WorkspaceIndexer] EmbeddingPipeline registered — semantic phase enabled');
  }

  getMap(): WorkspaceMap {
    return this.workspaceMap;
  }

  /**
   * Registers progress change callback listeners.
   */
  onDidProgress(listener: (status: IndexingStatus) => void): vscode.Disposable {
    this.progressListeners.push(listener);
    return {
      dispose: () => {
        this.progressListeners = this.progressListeners.filter((l) => l !== listener);
      },
    };
  }

  private notifyProgress(): void {
    for (const listener of this.progressListeners) {
      listener({ ...this.status });
    }
  }

  /**
   * Starts a full scan of the workspace.
   */
  async startIndexing(): Promise<void> {
    logger.info(`[WorkspaceIndexer] Starting full workspace index for: ${this.rootPath}`);
    this.status = { phase: 'scanning', processed: 0, total: 0, startedAt: Date.now() };
    this.notifyProgress();

    this.workspaceMap.clear();
    this.docFrequencies.clear();
    this.termFrequencies.clear();
    this.docLengths.clear();
    this.avgDocLength = 0;

    const scanner = new FileScanner(this.rootPath);
    await scanner.initialize();
    const files = await scanner.scan();

    this.status.total = files.length;
    this.status.phase = 'extracting';
    this.notifyProgress();

    const allWorkspaceFilesSet = new Set(
      files.map((f) => path.relative(this.rootPath, f).replace(/\\/g, '/'))
    );

    for (const fileAbs of files) {
      const relPath = path.relative(this.rootPath, fileAbs).replace(/\\/g, '/');
      try {
        await this.indexFileInternal(fileAbs, relPath, allWorkspaceFilesSet);
      } catch (err) {
        logger.error(`[WorkspaceIndexer] Failed to index file: ${relPath}`, err);
      }

      this.status.processed++;
      this.notifyProgress();
    }

    // Post-processing: construct reverse imports graph and aggregate languages
    this.postProcessGraphs();

    // ─── Embedding Phase ─────────────────────────────────────────────────────
    if (this.embeddingPipeline) {
      this.status.phase = 'embedding';
      this.status.processed = 0;
      this.status.total = this.workspaceMap.files.size;
      this.notifyProgress();

      await this.embeddingPipeline.runForAll(this, (processed, total) => {
        this.status.processed = processed;
        this.status.total = total;
        this.notifyProgress();
      });
    }

    this.status.phase = 'complete';
    this.status.completedAt = Date.now();
    this.notifyProgress();

    logger.info(
      `[WorkspaceIndexer] Full index complete. Total files: ${this.workspaceMap.files.size}, ` +
      `embedded: ${this.workspaceMap.embeddedFiles}, avgDocLength: ${this.avgDocLength.toFixed(1)}`
    );
  }

  /**
   * Incremental index method for when a file is saved or created.
   */
  async indexFile(filePathAbs: string): Promise<void> {
    const relPath = path.relative(this.rootPath, filePathAbs).replace(/\\/g, '/');
    const allWorkspaceFilesSet = new Set(this.workspaceMap.files.keys());
    allWorkspaceFilesSet.add(relPath);

    logger.debug(`[WorkspaceIndexer] Incrementally indexing file: ${relPath}`);
    
    // Decrement old document frequencies before re-indexing
    this.removeFileFromBM25(relPath);

    try {
      await this.indexFileInternal(filePathAbs, relPath, allWorkspaceFilesSet);
      this.postProcessGraphs();

      // Incrementally embed the updated file if pipeline is active
      if (this.embeddingPipeline) {
        const fileNode = this.workspaceMap.files.get(relPath);
        if (fileNode) {
          fileNode.isEmbedded = false; // force re-embed
          await this.embeddingPipeline.runForFile(fileNode.id, relPath, filePathAbs, this);
        }
      }
    } catch (err) {
      logger.error(`[WorkspaceIndexer] Failed to incrementally index file: ${relPath}`, err);
    }
  }

  /**
   * Incremental deletion helper.
   */
  removeFile(filePathAbs: string): void {
    const relPath = path.relative(this.rootPath, filePathAbs).replace(/\\/g, '/');
    logger.debug(`[WorkspaceIndexer] Removing file from index: ${relPath}`);

    this.removeFileFromBM25(relPath);
    this.workspaceMap.files.delete(relPath);
    this.workspaceMap.importGraph.delete(relPath);

    this.postProcessGraphs();
  }

  private async indexFileInternal(
    fileAbs: string,
    relPath: string,
    allWorkspaceFilesSet: Set<string>
  ): Promise<void> {
    const uri = vscode.Uri.file(fileAbs);
    const contentBytes = await vscode.workspace.fs.readFile(uri);
    const text = new TextDecoder().decode(contentBytes);

    const ext = path.extname(relPath).toLowerCase();
    const language = this.mapExtensionToLanguage(ext);

    // Extract symbols
    const symbols = await SymbolExtractor.extract(uri, text);

    // Extract imports
    const imports = DependencyAnalyzer.extractImports(relPath, text, allWorkspaceFilesSet);

    // Tokenize for BM25 term weighting
    const terms = WorkspaceIndexer.tokenize(text);
    const tfMap = new Map<string, number>();
    for (const term of terms) {
      tfMap.set(term, (tfMap.get(term) || 0) + 1);
    }

    // Save term frequencies
    this.termFrequencies.set(relPath, tfMap);
    this.docLengths.set(relPath, terms.length);

    // Update global document frequencies
    for (const term of tfMap.keys()) {
      this.docFrequencies.set(term, (this.docFrequencies.get(term) || 0) + 1);
    }

    // Save FileNode
    const node: FileNode = {
      id: Buffer.from(relPath).toString('base64'),
      relativePath: relPath,
      absolutePath: fileAbs,
      language,
      sizeBytes: contentBytes.length,
      lastModified: Date.now(),
      isIndexed: true,
      isEmbedded: false,
      symbols,
      imports,
      exports: [],
      tokenEstimate: Math.ceil(terms.length * 1.3), // rough estimate
    };

    this.workspaceMap.files.set(relPath, node);
  }

  private removeFileFromBM25(relPath: string): void {
    const tfMap = this.termFrequencies.get(relPath);
    if (tfMap) {
      for (const term of tfMap.keys()) {
        const df = this.docFrequencies.get(term);
        if (df !== undefined) {
          if (df <= 1) {
            this.docFrequencies.delete(term);
          } else {
            this.docFrequencies.set(term, df - 1);
          }
        }
      }
    }
    this.termFrequencies.delete(relPath);
    this.docLengths.delete(relPath);
  }

  private postProcessGraphs(): void {
    // Clear graphs
    this.workspaceMap.importGraph.clear();
    this.workspaceMap.reverseImportGraph.clear();
    this.workspaceMap.languages.clear();

    let totalLength = 0;
    const numFiles = this.workspaceMap.files.size;

    for (const [relPath, node] of this.workspaceMap.files) {
      // 1. Outgoing imports
      this.workspaceMap.importGraph.set(relPath, new Set(node.imports));

      // 2. Incoming imports
      for (const imp of node.imports) {
        if (!this.workspaceMap.reverseImportGraph.has(imp)) {
          this.workspaceMap.reverseImportGraph.set(imp, new Set());
        }
        this.workspaceMap.reverseImportGraph.get(imp)!.add(relPath);
      }

      // 3. Language aggregates
      const lang = node.language;
      this.workspaceMap.languages.set(lang, (this.workspaceMap.languages.get(lang) || 0) + 1);

      // 4. BM25 Lengths
      totalLength += this.docLengths.get(relPath) || 0;
    }

    this.avgDocLength = numFiles > 0 ? totalLength / numFiles : 0;
    this.workspaceMap.totalFiles = numFiles;
    this.workspaceMap.indexedFiles = numFiles;
    this.workspaceMap.lastFullScan = Date.now();
  }

  private mapExtensionToLanguage(ext: string): string {
    switch (ext) {
      case '.ts':
        return 'typescript';
      case '.tsx':
        return 'typescriptreact';
      case '.js':
        return 'javascript';
      case '.jsx':
        return 'javascriptreact';
      case '.py':
        return 'python';
      case '.css':
        return 'css';
      case '.html':
        return 'html';
      case '.json':
        return 'json';
      case '.md':
        return 'markdown';
      case '.yml':
      case '.yaml':
        return 'yaml';
      case '.sh':
        return 'shellscript';
      default:
        return ext.slice(1) || 'plaintext';
    }
  }

  /**
   * Splitting alphanumeric code words into query terms, maintaining camelCase and snake_case sub-words.
   */
  static tokenize(text: string): string[] {
    const words = text.split(/[^a-zA-Z0-9_]+/);
    const terms: string[] = [];

    for (const word of words) {
      if (!word || word.length <= 1) continue;

      const lowerWord = word.toLowerCase();
      terms.push(lowerWord);

      if (word.includes('_')) {
        const parts = word.split('_');
        for (const part of parts) {
          const lowerPart = part.toLowerCase();
          if (lowerPart && lowerPart.length > 1 && lowerPart !== lowerWord) {
            terms.push(lowerPart);
          }
        }
      } else {
        const parts = word.split(/(?=[A-Z])/);
        if (parts.length > 1) {
          for (const part of parts) {
            const lowerPart = part.toLowerCase();
            if (lowerPart && lowerPart.length > 1 && lowerPart !== lowerWord) {
              terms.push(lowerPart);
            }
          }
        }
      }
    }

    return terms;
  }
}
