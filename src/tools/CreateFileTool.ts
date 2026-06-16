import type { IAgentTool } from './IAgentTool';
import type { ExecutionContext } from './ExecutionContext';
import type { ToolResult, FileChange } from '../types/agent';
import type { ToolSchema } from '../types/models';
import * as vscode from 'vscode';
import * as path from 'path';
import { Logger } from '../utils/logger';

const logger = Logger.getInstance();

export class CreateFileTool implements IAgentTool<{ path: string; content: string }> {
  readonly name = 'CreateFileTool';
  readonly description = 'Propose creating a new file with the specified content.';
  readonly requiresApproval = true;

  readonly schema: ToolSchema = {
    name: this.name,
    description: this.description,
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Workspace-relative path to the new file (e.g., "src/components/Button.tsx")',
        },
        content: {
          type: 'string',
          description: 'The initial content for the new file',
        },
      },
      required: ['path', 'content'],
    },
  };

  async execute(
    args: { path: string; content: string },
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
      // Check if file already exists
      let exists = false;
      try {
        await vscode.workspace.fs.stat(vscode.Uri.file(absolutePath));
        exists = true;
      } catch {
        exists = false; // Expected
      }

      if (exists) {
        return {
          toolCallId: '',
          toolName: this.name,
          success: false,
          error: `File already exists: ${args.path}. Use EditFileTool instead.`,
        };
      }

      const linesAdded = args.content.split('\n').length;

      const change: FileChange = {
        id: `change_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        operation: 'create',
        filePath: absolutePath,
        newContent: args.content,
        status: 'proposed',
        linesAdded,
        linesRemoved: 0,
      };

      logger.info(`[CreateFileTool] Proposing creation of ${args.path}`);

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
        error: `Failed to propose file creation: ${String(error)}`,
      };
    }
  }
}
