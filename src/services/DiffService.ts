import * as vscode from 'vscode';
import * as path from 'path';
import type { FileChange } from '../types/agent';
import { Logger } from '../utils/logger';

const logger = Logger.getInstance();

export class DiffService {
  private readonly storageUri: vscode.Uri;
  private readonly pendingChanges = new Map<string, FileChange>();
  private readonly appliedChanges = new Map<string, FileChange>();

  constructor(storageUri: vscode.Uri) {
    this.storageUri = vscode.Uri.joinPath(storageUri, 'cortex-backups');
    // Ensure backup directory exists
    vscode.workspace.fs.createDirectory(this.storageUri).then(undefined, (e) => {
      logger.error(`[DiffService] Failed to create backup directory: ${String(e)}`);
    });
  }

  /**
   * Register a proposed change.
   */
  proposeChange(change: FileChange): void {
    this.pendingChanges.set(change.id, change);
    logger.debug(`[DiffService] Registered proposed change ${change.id} for ${change.filePath}`);
  }

  /**
   * Get all pending changes for a task.
   */
  getPendingChanges(): FileChange[] {
    return Array.from(this.pendingChanges.values());
  }

  /**
   * Get a specific change by ID.
   */
  getChange(changeId: string): FileChange | undefined {
    return this.pendingChanges.get(changeId) ?? this.appliedChanges.get(changeId);
  }

  /**
   * Apply a specific change to disk and create a backup for undo.
   */
  async applyChange(changeId: string): Promise<boolean> {
    const change = this.pendingChanges.get(changeId);
    if (!change) {
      logger.warn(`[DiffService] Change ${changeId} not found in pending queue.`);
      return false;
    }

    try {
      const fileUri = vscode.Uri.file(change.filePath);
      let backupPath: string | undefined;

      // Create backup if modifying an existing file
      if (change.operation === 'edit' || change.operation === 'delete') {
        const backupUri = vscode.Uri.joinPath(this.storageUri, `${changeId}.backup`);
        try {
          const originalBytes = await vscode.workspace.fs.readFile(fileUri);
          await vscode.workspace.fs.writeFile(backupUri, originalBytes);
          backupPath = backupUri.fsPath;
        } catch (e) {
          logger.warn(`[DiffService] Could not create backup for ${change.filePath}: ${String(e)}`);
          // Note: we still proceed even if backup fails to read (e.g. file was deleted externally)
        }
      }

      // Apply operation
      if (change.operation === 'create' || change.operation === 'edit') {
        if (!change.newContent) throw new Error('No new content provided for create/edit operation.');
        await vscode.workspace.fs.writeFile(fileUri, Buffer.from(change.newContent, 'utf-8'));
      } else if (change.operation === 'delete') {
        await vscode.workspace.fs.delete(fileUri, { useTrash: false });
      }

      // Move to applied
      change.status = 'applied';
      if (backupPath) change.backupPath = backupPath;
      change.appliedAt = Date.now();
      
      this.pendingChanges.delete(changeId);
      this.appliedChanges.set(changeId, change);

      logger.info(`[DiffService] Successfully applied change ${changeId} (${change.operation} on ${change.filePath})`);
      return true;
    } catch (error) {
      logger.error(`[DiffService] Failed to apply change ${changeId}: ${String(error)}`);
      return false;
    }
  }

  /**
   * Undo an applied change using the backup.
   */
  async undoChange(changeId: string): Promise<boolean> {
    const change = this.appliedChanges.get(changeId);
    if (!change) {
      logger.warn(`[DiffService] Change ${changeId} not found in applied queue.`);
      return false;
    }

    try {
      const fileUri = vscode.Uri.file(change.filePath);

      if (change.operation === 'create') {
        // Undo create = delete
        await vscode.workspace.fs.delete(fileUri, { useTrash: false });
      } else if (change.operation === 'edit' || change.operation === 'delete') {
        // Undo edit/delete = restore from backup
        if (!change.backupPath) {
          throw new Error('No backup available for this change.');
        }
        const backupUri = vscode.Uri.file(change.backupPath);
        const backupBytes = await vscode.workspace.fs.readFile(backupUri);
        await vscode.workspace.fs.writeFile(fileUri, backupBytes);
      }

      change.status = 'undone';
      
      this.appliedChanges.delete(changeId);
      logger.info(`[DiffService] Successfully undone change ${changeId}`);
      return true;
    } catch (error) {
      logger.error(`[DiffService] Failed to undo change ${changeId}: ${String(error)}`);
      return false;
    }
  }

  /**
   * Clear all pending changes (e.g., if task is cancelled).
   */
  clearPending(): void {
    this.pendingChanges.clear();
  }
}
