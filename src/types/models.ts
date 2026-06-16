// ─── Model & Provider Types ───────────────────────────────────────────────────

export interface ModelInfo {
  id: string;
  name: string;
  vendor: string;
  contextWindow: number;
  supportsTools: boolean;
  supportsVision: boolean;
  supportsStreaming: boolean;
  category: 'chat' | 'embedding';
}

export interface ModelCapabilities {
  maxOutputTokens: number;
  supportsSystemPrompt: boolean;
  supportsTools: boolean;
  supportsVision: boolean;
  toolChoiceStrategies: ('auto' | 'required' | 'none')[];
}

export interface EndpointConfig {
  baseUrl: string;
  chatCompletionsPath: string;
  embeddingsPath: string;
  timeout: number;
  maxRetries: number;
}

// ─── Completion Request / Response Types ─────────────────────────────────────

export type MessageRole = 'system' | 'user' | 'assistant' | 'tool';

export interface ChatMessage {
  role: MessageRole;
  content: string;
  name?: string;        // for tool messages
  toolCallId?: string;  // for tool response messages
}

export interface ToolSchema {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, {
      type: string;
      description: string;
      enum?: string[];
    }>;
    required: string[];
  };
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface StreamChunk {
  delta: string;
  done: boolean;
  toolCall?: ToolCall;
  usage?: TokenUsage;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface CompletionRequest {
  model: string;
  messages: ChatMessage[];
  maxTokens?: number;
  temperature?: number;
  topP?: number;
  systemPrompt?: string;
  tools?: ToolSchema[];
  toolChoice?: 'auto' | 'required' | 'none';
}

export interface ValidationResult {
  valid: boolean;
  error?: string;
  rateLimitRemaining?: number;
}

// ─── Rate Limit Types ─────────────────────────────────────────────────────────

export interface RateLimitInfo {
  remaining: number;
  reset: Date;
  limit: number;
}

export interface RetryConfig {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  jitterFactor: number;
}
