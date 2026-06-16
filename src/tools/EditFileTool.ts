import type { IAgentTool } from './IAgentTool';
import type { ExecutionContext } from './ExecutionContext';
import type { ToolResult, FileChange } from '../types/agent';
import type { ToolSchema } from '../types/models';
import * as vscode from 'vscode';
import * as path from 'path';
import { Logger } from '../utils/logger';
import { createTwoFilesPatch } from 'diff';

const logger = Logger.getInstance();

export class EditFileTool implements IAgentTool<{ path: string; targetContent: string; replacementContent: string }> {
  readonly name = 'EditFileTool';
  readonly description = 'Propose an edit to an existing file by replacing a specific block of text.';
  readonly requiresApproval = true;

  readonly schema: ToolSchema = {
    name: this.name,
    description: this.description,
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Workspace-relative path to the file (e.g., "src/auth.ts")',
        },
        targetContent: {
          type: 'string',
          description: 'The exact block of text to replace. Must exactly match the current file content.',
        },
        replacementContent: {
          type: 'string',
          description: 'The new block of text that will replace the targetContent.',
        },
      },
      required: ['path', 'targetContent', 'replacementContent'],
    },
  };

  async execute(
    args: { path: string; targetContent: string; replacementContent: string },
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

      if (stat.size > 500_000) {
        return { toolCallId: '', toolName: this.name, success: false, error: 'File too large to edit (>500KB)' };
      }

      const bytes = await vscode.workspace.fs.readFile(uri);
      const originalContent = Buffer.from(bytes).toString('utf-8');

      if (!originalContent.includes(args.targetContent)) {
        return {
          toolCallId: '',
          toolName: this.name,
          success: false,
          error: `targetContent block not found in file. Ensure exact match including whitespace.`,
        };
      }

      // Replace first occurrence (or throw if we wanted to replace all? Usually it's better to replace first, or we can use replaceAll if we assume uniqueness)
      // For agent tool, standard is usually a unique block.
      const newContent = originalContent.replace(args.targetContent, args.replacementContent);

      const patch = createTwoFilesPatch(
        args.path,
        args.path,
        originalContent,
        newContent,
        'Original',
        'Proposed'
      );

      const linesRemoved = args.targetContent.split('\n').length;
      const linesAdded = args.replacementContent.split('\n').length;

      const change: FileChange = {
        id: `change_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        operation: 'edit',
        filePath: absolutePath,
        originalContent,
        newContent,
        patch,
        status: 'proposed',
        linesAdded,
        linesRemoved,
      };

      logger.info(`[EditFileTool] Proposing edit for ${args.path}`);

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
        error: `Failed to propose file edit: ${String(error)}`,
      };
    }
  }
}
