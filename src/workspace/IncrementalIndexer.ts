import * as vscode from 'vscode';
import type { WorkspaceIndexer } from './WorkspaceIndexer';
import { Logger } from '../utils/logger';

const logger = Logger.getInstance();

/**
 * IncrementalIndexer listens to VS Code file modification events
 * and triggers incremental index updates in the WorkspaceIndexer.
 */
export class IncrementalIndexer implements vscode.Disposable {
  private readonly indexer: WorkspaceIndexer;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(indexer: WorkspaceIndexer) {
    this.indexer = indexer;
    this.registerListeners();
  }

  private registerListeners(): void {
    // File saved listener
    this.disposables.push(
      vscode.workspace.onDidSaveTextDocument(async (doc) => {
        if (doc.uri.scheme === 'file') {
          try {
            await this.indexer.indexFile(doc.uri.fsPath);
          } catch (err) {
            logger.error(`[IncrementalIndexer] Save index failure: ${doc.uri.fsPath}`, err);
          }
        }
      })
    );

    // File created listener
    this.disposables.push(
      vscode.workspace.onDidCreateFiles(async (e) => {
        for (const uri of e.files) {
          if (uri.scheme === 'file') {
            try {
              await this.indexer.indexFile(uri.fsPath);
            } catch (err) {
              logger.error(`[IncrementalIndexer] Create index failure: ${uri.fsPath}`, err);
            }
          }
        }
      })
    );

    // File deleted listener
    this.disposables.push(
      vscode.workspace.onDidDeleteFiles((e) => {
        for (const uri of e.files) {
          if (uri.scheme === 'file') {
            try {
              this.indexer.removeFile(uri.fsPath);
            } catch (err) {
              logger.error(`[IncrementalIndexer] Delete index failure: ${uri.fsPath}`, err);
            }
          }
        }
      })
    );
  }

  dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }
}
