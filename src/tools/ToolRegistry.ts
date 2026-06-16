import type { IAgentTool } from './IAgentTool';
import type { ExecutionContext } from './ExecutionContext';
import type { ToolCall, ToolResult } from '../types/agent';
import type { ToolSchema } from '../types/models';
import { Logger } from '../utils/logger';

const logger = Logger.getInstance();

/**
 * ToolRegistry — the central registry for all agent tools.
 *
 * Responsibilities:
 *  - Register tools by name
 *  - Provide tool schemas to GitHubModelsProvider for function calling
 *  - Dispatch tool calls from the model to the correct tool implementation
 *  - Enforce approval gates for write tools
 */
export class ToolRegistry {
  private readonly tools: Map<string, IAgentTool> = new Map();

  /**
   * Register a tool. Throws if a tool with the same name is already registered.
   */
  register(tool: IAgentTool): void {
    if (this.tools.has(tool.name)) {
      throw new Error(`Tool "${tool.name}" is already registered in ToolRegistry`);
    }
    this.tools.set(tool.name, tool);
    logger.debug(`[ToolRegistry] Registered tool: ${tool.name}`);
  }

  /**
   * Register multiple tools at once.
   */
  registerAll(tools: IAgentTool[]): void {
    for (const tool of tools) {
      this.register(tool);
    }
  }

  /**
   * Get all tool schemas for providing to the model.
   * Filter to only non-approval tools by default (approval tools are included
   * only in full agent mode where the orchestrator handles approval flow).
   */
  getSchemas(includeApprovalRequired = true): ToolSchema[] {
    return [...this.tools.values()]
      .filter((t) => includeApprovalRequired || !t.requiresApproval)
      .map((t) => t.schema);
  }

  /**
   * Dispatch a tool call from the model.
   * If the tool requires approval, returns a ToolResult with requiresApproval set.
   * The AgentOrchestrator handles the approval gate before calling executeApproved().
   */
  async dispatch(
    toolCall: ToolCall,
    context: ExecutionContext,
    skipApprovalCheck = false
  ): Promise<ToolResult> {
    const tool = this.tools.get(toolCall.name);
    if (!tool) {
      logger.error(`[ToolRegistry] Unknown tool called: ${toolCall.name}`);
      return {
        toolCallId: toolCall.id,
        toolName: toolCall.name,
        success: false,
        error: `Unknown tool: "${toolCall.name}". Available tools: ${[...this.tools.keys()].join(', ')}`,
      };
    }

    if (tool.requiresApproval && !skipApprovalCheck) {
      // Return a pending result — AgentOrchestrator will show diff UI
      logger.info(`[ToolRegistry] Tool "${tool.name}" requires approval — staging for review`);
      const stagingResult = await tool.execute(toolCall.arguments, context);
      return {
        ...stagingResult,
        toolCallId: toolCall.id,
        toolName: toolCall.name,
      };
    }

    logger.info(`[ToolRegistry] Dispatching tool: ${tool.name}`);
    const start = Date.now();

    try {
      const result = await tool.execute(toolCall.arguments, context);
      return {
        ...result,
        toolCallId: toolCall.id,
        toolName: toolCall.name,
        durationMs: Date.now() - start,
      };
    } catch (error) {
      logger.error(`[ToolRegistry] Tool "${tool.name}" threw: ${String(error)}`);
      return {
        toolCallId: toolCall.id,
        toolName: toolCall.name,
        success: false,
        error: `Tool execution failed: ${String(error)}`,
        durationMs: Date.now() - start,
      };
    }
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  getToolNames(): string[] {
    return [...this.tools.keys()];
  }
}
