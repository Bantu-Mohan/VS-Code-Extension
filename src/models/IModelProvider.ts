import type {
  ModelInfo,
  CompletionRequest,
  StreamChunk,
  ValidationResult,
  ToolSchema,
} from '../types/models';
import type { ToolCall, ToolResult } from '../types/agent';

/**
 * IModelProvider — abstract interface for AI model providers.
 *
 * GitHubModelsProvider is the primary implementation.
 * Implement this interface to add future providers (e.g., Azure OpenAI direct,
 * Anthropic, local Ollama) while keeping the rest of the system unchanged.
 */
export interface IModelProvider {
  /** Unique identifier for this provider */
  readonly providerId: string;

  /**
   * Validate stored credentials without making a completion call.
   * Should be fast and cheap (e.g., list models endpoint).
   */
  validateCredentials(): Promise<ValidationResult>;

  /**
   * Return all models available from this provider.
   * For GitHubModelsProvider, returns APPROVED_CHAT_MODELS only.
   */
  listModels(): Promise<ModelInfo[]>;

  /**
   * Standard streaming text completion.
   * Calls onChunk for each token delta, resolves when stream ends.
   * Respects AbortSignal for stop-generation support.
   */
  streamCompletion(
    request: CompletionRequest,
    onChunk: (chunk: StreamChunk) => void,
    signal: AbortSignal
  ): Promise<void>;

  /**
   * ★ Streaming tool call completion (agent mode).
   * As the model emits tool_call deltas, onToolCall is invoked immediately.
   * The caller (AgentOrchestrator) executes the tool and returns the result.
   * The provider appends the result to context and continues the stream.
   *
   * This enables the Plan→Execute→Observe loop at the streaming level.
   */
  streamToolCompletion(
    request: CompletionRequest,
    tools: ToolSchema[],
    onToolCall: (call: ToolCall) => Promise<ToolResult>,
    onChunk: (chunk: StreamChunk) => void,
    signal: AbortSignal
  ): Promise<void>;

  /**
   * ★ Generate embeddings for a batch of texts.
   * Used by EmbeddingService → VectorStore for semantic search.
   * Returns one float array per input text.
   */
  createEmbedding(
    texts: string[],
    model: string
  ): Promise<number[][]>;
}
