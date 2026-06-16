import type { IModelProvider } from './IModelProvider';
import type {
  ModelInfo,
  CompletionRequest,
  StreamChunk,
  ValidationResult,
  ToolSchema,
} from '../types/models';
import type { ToolCall, ToolResult } from '../types/agent';
import { GitHubModelsConfig, DEFAULT_GITHUB_MODELS_CONFIG } from './GitHubModelsConfig';
import { RateLimitHandler } from './RateLimitHandler';
import { SecretStore } from '../storage/SecretStore';
import {
  APPROVED_CHAT_MODELS,
  APPROVED_EMBEDDING_MODELS,
  assertApprovedModel,
} from './ModelRegistry';
import { Logger } from '../utils/logger';
import { secretRedactor } from '../utils/secretRedactor';

const logger = Logger.getInstance();

interface ApiError extends Error {
  status: number;
  body: unknown;
}

function createApiError(status: number, message: string, body: unknown): ApiError {
  const err = new Error(message) as ApiError;
  err.status = status;
  err.body = body;
  return err;
}

/**
 * GitHubModelsProvider — primary AI provider implementation.
 *
 * All URLs come from GitHubModelsConfig — never hardcoded here.
 * PAT is retrieved from SecretStore at call time — never stored in memory.
 * Supports streaming completions, streaming tool calls, and embeddings.
 */
export class GitHubModelsProvider implements IModelProvider {
  readonly providerId = 'github-models';

  private readonly config: GitHubModelsConfig;
  private readonly rateLimitHandler: RateLimitHandler;
  private readonly secretStore: SecretStore;

  constructor(
    secretStore: SecretStore,
    config: GitHubModelsConfig = DEFAULT_GITHUB_MODELS_CONFIG,
    rateLimitHandler?: RateLimitHandler
  ) {
    this.secretStore = secretStore;
    this.config = config;
    this.rateLimitHandler = rateLimitHandler ?? new RateLimitHandler();
  }

  // ─── Credential Validation ─────────────────────────────────────────────────

  async validateCredentials(): Promise<ValidationResult> {
    const pat = await this.getPAT();
    if (!pat) {
      return { valid: false, error: 'No GitHub PAT configured. Run "Cortex: Set GitHub PAT".' };
    }

    try {
      const response = await this.rateLimitHandler.withRetry(
        () =>
          fetch(this.config.chatUrl, {
            method: 'POST',
            headers: this.buildHeaders(pat),
            body: JSON.stringify({
              model: 'gpt-4o-mini',
              messages: [{ role: 'user', content: 'hi' }],
              max_tokens: 1,
              stream: false,
            }),
            signal: AbortSignal.timeout(10_000),
          }),
        'validateCredentials'
      );

      this.rateLimitHandler.parseHeaders(response.headers);

      if (response.status === 401) {
        return { valid: false, error: 'Invalid GitHub PAT. Please check your token and try again.' };
      }
      if (response.status === 403) {
        return { valid: false, error: 'PAT lacks required scopes. Ensure it has "models:read" permission.' };
      }
      if (!response.ok) {
        const body = await response.text();
        return { valid: false, error: `API error ${response.status}: ${body}` };
      }

      return {
        valid: true,
        rateLimitRemaining: this.rateLimitHandler.rateLimitInfo?.remaining,
      };
    } catch (error) {
      logger.error(`[GitHubModelsProvider] Credential validation failed: ${String(error)}`);
      return { valid: false, error: `Connection failed: ${String(error)}` };
    }
  }

  // ─── Model Listing ─────────────────────────────────────────────────────────

  async listModels(): Promise<ModelInfo[]> {
    return APPROVED_CHAT_MODELS;
  }

  // ─── Streaming Completion ──────────────────────────────────────────────────

  async streamCompletion(
    request: CompletionRequest,
    onChunk: (chunk: StreamChunk) => void,
    signal: AbortSignal
  ): Promise<void> {
    assertApprovedModel(request.model);
    const pat = await this.requirePAT();

    const messages = this.buildMessages(request);

    await this.rateLimitHandler.withRetry(async () => {
      const response = await fetch(this.config.chatUrl, {
        method: 'POST',
        headers: this.buildHeaders(pat),
        body: JSON.stringify({
          model: request.model,
          messages,
          max_tokens: request.maxTokens ?? 4096,
          temperature: request.temperature ?? 0.3,
          top_p: request.topP ?? 1,
          stream: true,
        }),
        signal,
      });

      this.rateLimitHandler.parseHeaders(response.headers);
      await this.assertResponseOk(response);
      await this.processSSEStream(response, onChunk, signal);
    }, 'streamCompletion');
  }

  // ─── Streaming Tool Completion ─────────────────────────────────────────────

  async streamToolCompletion(
    request: CompletionRequest,
    tools: ToolSchema[],
    onToolCall: (call: ToolCall) => Promise<ToolResult>,
    onChunk: (chunk: StreamChunk) => void,
    signal: AbortSignal
  ): Promise<void> {
    assertApprovedModel(request.model);
    const pat = await this.requirePAT();

    const messages = this.buildMessages(request);
    const apiTools = tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }));

    // Agentic loop: call model → handle tool calls → append results → call again
    let iteration = 0;
    const MAX_TOOL_ITERATIONS = 20;

    while (iteration < MAX_TOOL_ITERATIONS && !signal.aborted) {
      iteration++;
      const toolCallsThisRound: ToolCall[] = [];
      let assistantContent = '';

      await this.rateLimitHandler.withRetry(async () => {
        const response = await fetch(this.config.chatUrl, {
          method: 'POST',
          headers: this.buildHeaders(pat),
          body: JSON.stringify({
            model: request.model,
            messages,
            tools: apiTools,
            tool_choice: request.toolChoice ?? 'auto',
            max_tokens: request.maxTokens ?? 4096,
            temperature: request.temperature ?? 0.1,
            stream: true,
          }),
          signal,
        });

        this.rateLimitHandler.parseHeaders(response.headers);
        await this.assertResponseOk(response);

        // Parse SSE stream, collecting tool calls and text deltas
        await this.processSSEStreamWithTools(
          response,
          onChunk,
          (tc) => toolCallsThisRound.push(tc),
          (delta) => { assistantContent += delta; },
          signal
        );
      }, `streamToolCompletion[${iteration}]`);

      if (toolCallsThisRound.length === 0) {
        // No tool calls — model produced final answer; done
        break;
      }

      // Append assistant message with tool calls
      messages.push({
        role: 'assistant',
        content: assistantContent || null,
        tool_calls: toolCallsThisRound.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: JSON.stringify(tc.arguments) },
        })),
      } as never);

      // Execute each tool call and append results
      for (const toolCall of toolCallsThisRound) {
        const result = await onToolCall(toolCall);
        messages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: result.success
            ? JSON.stringify(result.data)
            : `ERROR: ${result.error ?? 'Unknown error'}`,
        } as never);
      }
    }
  }

  // ─── Embeddings ────────────────────────────────────────────────────────────

  async createEmbedding(texts: string[], model: string): Promise<number[][]> {
    assertApprovedModel(model);
    const embeddingModels = APPROVED_EMBEDDING_MODELS.map((m) => m.id);
    if (!embeddingModels.includes(model)) {
      throw new Error(`Model "${model}" is not an approved embedding model`);
    }

    const pat = await this.requirePAT();

    const response = await this.rateLimitHandler.withRetry(
      () =>
        fetch(this.config.embeddingsUrl, {
          method: 'POST',
          headers: this.buildHeaders(pat),
          body: JSON.stringify({ model, input: texts }),
          signal: AbortSignal.timeout(this.config.timeout),
        }),
      'createEmbedding'
    );

    this.rateLimitHandler.parseHeaders(response.headers);
    await this.assertResponseOk(response);

    const json = (await response.json()) as {
      data: Array<{ embedding: number[]; index: number }>;
    };

    // Sort by index to preserve input order
    return json.data
      .sort((a, b) => a.index - b.index)
      .map((d) => d.embedding);
  }

  // ─── Private Helpers ───────────────────────────────────────────────────────

  private buildHeaders(pat: string): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${pat}`,
      'User-Agent': 'cortex-vscode/0.1.0',
    };
  }

  private buildMessages(
    request: CompletionRequest
  ): Array<{ role: string; content: string }> {
    const messages: Array<{ role: string; content: string }> = [];

    if (request.systemPrompt) {
      messages.push({ role: 'system', content: request.systemPrompt });
    }

    for (const msg of request.messages) {
      messages.push({ role: msg.role, content: msg.content });
    }

    return messages;
  }

  private async processSSEStream(
    response: Response,
    onChunk: (chunk: StreamChunk) => void,
    signal: AbortSignal
  ): Promise<void> {
    const reader = response.body?.getReader();
    if (!reader) throw new Error('Response body is null');

    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (!signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const data = trimmed.slice(5).trim();
          if (data === '[DONE]') {
            onChunk({ delta: '', done: true });
            return;
          }
          try {
            const parsed = JSON.parse(data) as {
              choices?: Array<{ delta?: { content?: string }; finish_reason?: string }>;
              usage?: { prompt_tokens: number; completion_tokens: number };
            };
            const delta = parsed.choices?.[0]?.delta?.content ?? '';
            const isDone = parsed.choices?.[0]?.finish_reason !== null &&
                           parsed.choices?.[0]?.finish_reason !== undefined;
            onChunk({
              delta,
              done: isDone,
              usage: parsed.usage
                ? {
                    promptTokens: parsed.usage.prompt_tokens,
                    completionTokens: parsed.usage.completion_tokens,
                    totalTokens:
                      parsed.usage.prompt_tokens + parsed.usage.completion_tokens,
                  }
                : undefined,
            });
          } catch {
            // Ignore malformed SSE lines
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  private async processSSEStreamWithTools(
    response: Response,
    onChunk: (chunk: StreamChunk) => void,
    onToolCall: (tc: ToolCall) => void,
    onText: (delta: string) => void,
    signal: AbortSignal
  ): Promise<void> {
    const reader = response.body?.getReader();
    if (!reader) throw new Error('Response body is null');

    const decoder = new TextDecoder();
    let buffer = '';
    // Accumulate tool call deltas by index
    const toolCallAccumulators: Map<number, { id: string; name: string; argsRaw: string }> =
      new Map();

    try {
      while (!signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const data = trimmed.slice(5).trim();
          if (data === '[DONE]') {
            // Finalize any accumulated tool calls
            for (const [, acc] of toolCallAccumulators) {
              try {
                onToolCall({
                  id: acc.id,
                  name: acc.name,
                  arguments: JSON.parse(acc.argsRaw) as Record<string, unknown>,
                });
              } catch {
                logger.warn(`[GitHubModelsProvider] Failed to parse tool call args: ${acc.argsRaw}`);
              }
            }
            onChunk({ delta: '', done: true });
            return;
          }

          try {
            const parsed = JSON.parse(data) as {
              choices?: Array<{
                delta?: {
                  content?: string;
                  tool_calls?: Array<{
                    index: number;
                    id?: string;
                    function?: { name?: string; arguments?: string };
                  }>;
                };
                finish_reason?: string;
              }>;
            };

            const delta = parsed.choices?.[0]?.delta;
            if (!delta) continue;

            // Handle text deltas
            if (delta.content) {
              onText(delta.content);
              onChunk({ delta: delta.content, done: false });
            }

            // Accumulate tool call deltas
            for (const tc of delta.tool_calls ?? []) {
              if (!toolCallAccumulators.has(tc.index)) {
                toolCallAccumulators.set(tc.index, { id: '', name: '', argsRaw: '' });
              }
              const acc = toolCallAccumulators.get(tc.index)!;
              if (tc.id) acc.id = tc.id;
              if (tc.function?.name) acc.name = tc.function.name;
              if (tc.function?.arguments) acc.argsRaw += tc.function.arguments;
            }
          } catch {
            // Ignore malformed SSE lines
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  private async assertResponseOk(response: Response): Promise<void> {
    if (!response.ok) {
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        body = await response.text();
      }
      throw createApiError(
        response.status,
        `GitHub Models API error ${response.status}: ${JSON.stringify(body)}`,
        body
      );
    }
  }

  private async getPAT(): Promise<string | undefined> {
    return this.secretStore.getPAT();
  }

  private async requirePAT(): Promise<string> {
    const pat = await this.getPAT();
    if (!pat) {
      throw new Error('No GitHub PAT configured. Run "Cortex: Set GitHub PAT".');
    }
    // Log that we're using a token, but never log the token itself
    logger.debug(`[GitHubModelsProvider] Using PAT: ${secretRedactor.mask(pat)}`);
    return pat;
  }
}
