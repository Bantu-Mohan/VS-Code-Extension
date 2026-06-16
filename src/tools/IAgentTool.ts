import type { ExecutionContext } from './ExecutionContext';
import type { ToolResult } from '../types/agent';
import type { ToolSchema } from '../types/models';

/**
 * IAgentTool — interface that every tool in the ToolRegistry must implement.
 *
 * Tools are the atomic units of agent capability. The model calls them by name
 * during streamToolCompletion. Each tool:
 *  - Declares its JSON schema (fed to the model for structured args)
 *  - Declares whether it requires user approval before executing
 *  - Executes safely within workspace boundaries
 */
export interface IAgentTool<TArgs = Record<string, unknown>, TResult = unknown> {
  /** Unique name — must match the function name in the tool schema */
  readonly name: string;

  /** Human-readable description shown in ProgressTimeline UI */
  readonly description: string;

  /** JSON Schema for the tool's arguments (provided to the model) */
  readonly schema: ToolSchema;

  /**
   * If true, the tool proposes a FileChange and waits for user approval
   * before executing. CreateFileTool, EditFileTool, DeleteFileTool = true.
   * ReadFileTool, ListFilesTool, SearchCodeTool = false.
   */
  readonly requiresApproval: boolean;

  /**
   * Execute the tool. Should be deterministic and side-effect-free
   * unless requiresApproval is true (in which case changes are staged).
   */
  execute(args: TArgs, context: ExecutionContext): Promise<ToolResult<TResult>>;
}
