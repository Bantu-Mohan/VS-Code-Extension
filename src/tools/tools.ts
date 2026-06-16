import type { IAgentTool } from './IAgentTool';
import type { ExecutionContext } from './ExecutionContext';
import type { ToolResult } from '../types/agent';
import type { ToolSchema } from '../types/models';
import * as vscode from 'vscode';
import * as path from 'path';
import { Logger } from '../utils/logger';
import { truncateToTokenBudget } from '../utils/tokenCounter';

const logger = Logger.getInstance();
const MAX_FILE_SIZE_BYTES = 500_000; // 500KB hard limit

// ─── ReadFileTool ─────────────────────────────────────────────────────────────

export class ReadFileTool implements IAgentTool<{ path: string; maxTokens?: number }> {
  readonly name = 'ReadFileTool';
  readonly description = 'Read the content of a file within the workspace';
  readonly requiresApproval = false;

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
        maxTokens: {
          type: 'number',
          description: 'Optional token limit for large files (default: 2000)',
        },
      },
      required: ['path'],
    },
  };

  async execute(
    args: { path: string; maxTokens?: number },
    context: ExecutionContext
  ): Promise<ToolResult<string>> {
    const absolutePath = this.resolveWorkspacePath(args.path, context);
    if (!absolutePath) {
      return { toolCallId: '', toolName: this.name, success: false, error: `Path "${args.path}" is outside the workspace` };
    }

    try {
      const stat = await vscode.workspace.fs.stat(vscode.Uri.file(absolutePath));
      if (stat.size > MAX_FILE_SIZE_BYTES) {
        return { toolCallId: '', toolName: this.name, success: false, error: `File too large (${stat.size} bytes). Max: ${MAX_FILE_SIZE_BYTES}` };
      }

      const bytes = await vscode.workspace.fs.readFile(vscode.Uri.file(absolutePath));
      const content = Buffer.from(bytes).toString('utf-8');
      const maxTokens = args.maxTokens ?? 2000;
      const truncated = truncateToTokenBudget(content, maxTokens);

      return { toolCallId: '', toolName: this.name, success: true, data: truncated };
    } catch (error) {
      return { toolCallId: '', toolName: this.name, success: false, error: `Cannot read file: ${String(error)}` };
    }
  }

  private resolveWorkspacePath(relativePath: string, context: ExecutionContext): string | null {
    const workspaceRoot = context.workspaceRoot;
    if (!workspaceRoot) return null;
    const resolved = path.resolve(workspaceRoot, relativePath);
    // Guard: must stay within workspace
    if (!resolved.startsWith(workspaceRoot)) return null;
    return resolved;
  }
}

// ─── ListFilesTool ────────────────────────────────────────────────────────────

export class ListFilesTool implements IAgentTool<{ directory: string; pattern?: string; maxResults?: number }> {
  readonly name = 'ListFilesTool';
  readonly description = 'List files and directories within a workspace directory';
  readonly requiresApproval = false;

  readonly schema: ToolSchema = {
    name: this.name,
    description: this.description,
    parameters: {
      type: 'object',
      properties: {
        directory: {
          type: 'string',
          description: 'Workspace-relative directory path (e.g., "src" or ".")',
        },
        pattern: {
          type: 'string',
          description: 'Optional glob pattern filter (e.g., "*.ts")',
        },
        maxResults: {
          type: 'number',
          description: 'Max entries to return (default: 100)',
        },
      },
      required: ['directory'],
    },
  };

  async execute(
    args: { directory: string; pattern?: string; maxResults?: number },
    context: ExecutionContext
  ): Promise<ToolResult<string[]>> {
    const workspaceRoot = context.workspaceRoot;
    if (!workspaceRoot) {
      return { toolCallId: '', toolName: this.name, success: false, error: 'No workspace open' };
    }

    const absoluteDir = path.resolve(workspaceRoot, args.directory);
    if (!absoluteDir.startsWith(workspaceRoot)) {
      return { toolCallId: '', toolName: this.name, success: false, error: 'Directory is outside workspace' };
    }

    try {
      const entries = await vscode.workspace.fs.readDirectory(vscode.Uri.file(absoluteDir));
      const maxResults = args.maxResults ?? 100;

      let results = entries
        .map(([name, type]) => {
          const rel = path.join(args.directory, name);
          return type === vscode.FileType.Directory ? `${rel}/` : rel;
        })
        .slice(0, maxResults);

      if (args.pattern) {
        const regex = new RegExp(args.pattern.replace(/\*/g, '.*').replace(/\?/g, '.'));
        results = results.filter((r) => regex.test(r));
      }

      return { toolCallId: '', toolName: this.name, success: true, data: results };
    } catch (error) {
      return { toolCallId: '', toolName: this.name, success: false, error: `Cannot list directory: ${String(error)}` };
    }
  }
}

// ─── SearchCodeTool ───────────────────────────────────────────────────────────

export class SearchCodeTool implements IAgentTool<{ query: string; filePattern?: string; maxResults?: number }> {
  readonly name = 'SearchCodeTool';
  readonly description = 'Search for code patterns or text across workspace files';
  readonly requiresApproval = false;

  readonly schema: ToolSchema = {
    name: this.name,
    description: this.description,
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Text or regex pattern to search for',
        },
        filePattern: {
          type: 'string',
          description: 'Glob pattern for files to search (e.g., "**/*.ts")',
        },
        maxResults: {
          type: 'number',
          description: 'Max results to return (default: 20)',
        },
      },
      required: ['query'],
    },
  };

  async execute(
    args: { query: string; filePattern?: string; maxResults?: number },
    _context: ExecutionContext
  ): Promise<ToolResult<Array<{ file: string; line: number; preview: string }>>> {
    try {
      const maxResults = args.maxResults ?? 20;
      const results: Array<{ file: string; line: number; preview: string }> = [];

      await vscode.workspace.findFiles(
        args.filePattern ?? '**/*.{ts,tsx,js,jsx,py,java,go,rs,cs,cpp,c,h}',
        '**/node_modules/**',
        500
      ).then(async (uris) => {
        for (const uri of uris) {
          if (results.length >= maxResults) break;
          try {
            const bytes = await vscode.workspace.fs.readFile(uri);
            const content = Buffer.from(bytes).toString('utf-8');
            const lines = content.split('\n');
            const rel = vscode.workspace.asRelativePath(uri);

            for (let i = 0; i < lines.length; i++) {
              if (results.length >= maxResults) break;
              if (lines[i]?.toLowerCase().includes(args.query.toLowerCase())) {
                results.push({
                  file: rel,
                  line: i + 1,
                  preview: lines[i]?.trim() ?? '',
                });
              }
            }
          } catch {
            // Skip unreadable files
          }
        }
      });

      return { toolCallId: '', toolName: this.name, success: true, data: results };
    } catch (error) {
      return { toolCallId: '', toolName: this.name, success: false, error: String(error) };
    }
  }
}

// ─── RunCommandTool ───────────────────────────────────────────────────────────

export class RunCommandTool implements IAgentTool<{ command: string; explanation: string }> {
  readonly name = 'RunCommandTool';
  readonly description =
    'Suggest a terminal command for the user to run. The user must explicitly click Run — this tool NEVER auto-executes commands.';
  readonly requiresApproval = true; // always require user click

  readonly schema: ToolSchema = {
    name: this.name,
    description: this.description,
    parameters: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          description: 'The shell command to suggest (e.g., "npm install", "git status")',
        },
        explanation: {
          type: 'string',
          description: 'Plain-language explanation of what this command does and why',
        },
      },
      required: ['command', 'explanation'],
    },
  };

  async execute(
    args: { command: string; explanation: string },
    _context: ExecutionContext
  ): Promise<ToolResult<{ command: string; explanation: string }>> {
    // This tool only proposes — execution happens via TerminalManager on user click
    logger.info(`[RunCommandTool] Proposing command: ${args.command}`);
    return {
      toolCallId: '',
      toolName: this.name,
      success: true,
      data: { command: args.command, explanation: args.explanation },
      requiresApproval: undefined, // handled differently (not a FileChange)
    };
  }
}

export { CreateFileTool } from './CreateFileTool';
export { EditFileTool } from './EditFileTool';
export { DeleteFileTool } from './DeleteFileTool';
