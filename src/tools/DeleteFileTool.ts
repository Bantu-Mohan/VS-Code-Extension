import type { IAgentTool } from './IAgentTool';
import type { ExecutionContext } from './ExecutionContext';
import type { ToolResult, FileChange } from '../types/agent';
import type { ToolSchema } from '../types/models';
import * as vscode from 'vscode';
import * as path from 'path';
import { Logger } from '../utils/logger';

const logger = Logger.getInstance();

export class DeleteFileTool implements IAgentTool<{ path: string }> {
  readonly name = 'DeleteFileTool';
  readonly description = 'Propose deleting an existing file.';
  readonly requiresApproval = true;

  readonly schema: ToolSchema = {
    name: this.name,
    description: this.description,
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Workspace-relative path to the file to delete (e.g., "src/old-file.ts")',
        },
      },
      required: ['path'],
    },
  };

  async execute(
    args: { path: string },
    context: ExecutionContext
  ): Promise<ToolResult<void>> {
    const workspaceRoot = context.workspaceRoot;
    if (!workspaceRoot) {
      return { toolCallId: '', toolName: this.name, success: false, error: 'No workspace open' };
    }

    const absolutePath = path.resolve(workspaceRoot, args.path);
    if (!absolutePath.startsWith(workspaceRoot)) {
      return { toolCallId: '', toolName: this.name, success: false, error: 'Path is outside workspace' };
    }

    try {
      const uri = vscode.Uri.file(absolutePath);
      let stat: vscode.FileStat;
      try {
        stat = await vscode.workspace.fs.stat(uri);
      } catch {
        return { toolCallId: '', toolName: this.name, success: false, error: `File not found: ${args.path}` };
      }

      if (stat.type === vscode.FileType.Directory) {
        return { toolCallId: '', toolName: this.name, success: false, error: `Cannot delete directory: ${args.path}` };
      }

      // Read content so we can restore it on undo if needed
      let originalContent = '';
      if (stat.size <= 500_000) {
        const bytes = await vscode.workspace.fs.readFile(uri);
        originalContent = Buffer.from(bytes).toString('utf-8');
      }

      const linesRemoved = originalContent ? originalContent.split('\n').length : Math.ceil(stat.size / 50); // rough guess if too big

      const change: FileChange = {
        id: `change_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        operation: 'delete',
        filePath: absolutePath,
        originalContent,
        status: 'proposed',
        linesAdded: 0,
        linesRemoved,
      };

      logger.info(`[DeleteFileTool] Proposing deletion of ${args.path}`);

      return {
        toolCallId: '',
        toolName: this.name,
        success: true,
        requiresApproval: change,
      };
    } catch (error) {
      return {
        toolCallId: '',
        toolName: this.name,
        success: false,
        error: `Failed to propose file deletion: ${String(error)}`,
      };
    }
  }
}
