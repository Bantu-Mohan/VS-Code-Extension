import type { IModelProvider } from '../models/IModelProvider';
import type { ChatHistory } from './ChatHistory';
import type { Message, PromptContext } from '../types/chat';
import { StreamingHandler } from './StreamingHandler';
import { Logger } from '../utils/logger';
import type { WorkspaceIndexer } from '../workspace/WorkspaceIndexer';
import { ContextAssembler } from './ContextAssembler';
import type { EmbeddingService } from '../services/EmbeddingService';
import type { VectorStore } from '../services/VectorStore';
import type { ContextReference } from '../types/events';

const logger = Logger.getInstance();

/**
 * ChatSession coordinates model execution, AbortController tracking, and
 * updating conversation history in real time.
 */
export class ChatSession {
  private abortController: AbortController | null = null;
  private streamingHandler: StreamingHandler | null = null;

  constructor(
    public readonly conversationId: string,
    private readonly modelProvider: IModelProvider,
    private readonly chatHistory: ChatHistory,
    private readonly indexer?: WorkspaceIndexer,
    private readonly embeddingService?: EmbeddingService,
    private readonly vectorStore?: VectorStore
  ) {}

  /**
   * Executes a completion stream. Saves messages, batches tokens, and handles abort / error states.
   */
  async ask(
    userText: string,
    modelId: string,
    options: {
      systemPrompt: string;
      refs?: ContextReference[];
      onChunk: (delta: string, messageId: string) => void;
      onComplete: (usage: { promptTokens: number; completionTokens: number } | undefined, messageId: string) => void;
      onError: (error: string, messageId: string) => void;
    }
  ): Promise<void> {
    this.stop(); // Abort any active run

    this.abortController = new AbortController();
    const { signal } = this.abortController;

    // 1. Get or create conversation
    let conv = this.chatHistory.getConversation(this.conversationId);
    if (!conv) {
      conv = this.chatHistory.createConversation(this.conversationId, modelId);
    }

    // 2. Append user message if not already the last message (e.g. during regenerate)
    const lastMsg = conv.messages[conv.messages.length - 1];
    let activeRefs = options.refs;
    if (!(lastMsg && lastMsg.role === 'user' && lastMsg.content === userText)) {
      const userMessage: Message = {
        id: `msg_${Date.now()}_user`,
        role: 'user',
        content: userText,
        status: 'complete',
        timestamp: Date.now(),
        contextRefs: options.refs,
      };
      this.chatHistory.addMessage(this.conversationId, userMessage);
    } else if (lastMsg && lastMsg.role === 'user') {
      activeRefs = lastMsg.contextRefs || options.refs;
    }

    // 3. Create placeholder assistant message
    const assistantMessageId = `msg_${Date.now()}_assistant`;
    const assistantMessage: Message = {
      id: assistantMessageId,
      role: 'assistant',
      content: '',
      status: 'streaming',
      timestamp: Date.now(),
    };
    this.chatHistory.addMessage(this.conversationId, assistantMessage);

    // 4. Enrich context if indexer is available and context references are present
    let enrichedUserContent = userText;
    if (this.indexer && ((activeRefs && activeRefs.length > 0) || userText.toLowerCase().includes('@workspace'))) {
      const assembler = new ContextAssembler(this.indexer, this.embeddingService, this.vectorStore);
      const historyForAssembler = conv.messages
        .filter((msg) => msg.id !== assistantMessageId && msg.role !== 'system')
        .map((msg) => ({
          role: msg.role === 'assistant' ? ('assistant' as const) : ('user' as const),
          content: msg.content,
        }));
      try {
        const promptContext = await assembler.assemble(userText, activeRefs || [], historyForAssembler);
        enrichedUserContent = this.formatEnrichedContent(userText, promptContext);
      } catch (err) {
        logger.error('[ChatSession] Context assembly failed', err);
      }
    }

    // Prepare API messages list (excluding the placeholder assistant message)
    const rawApiMessages = conv.messages.filter((msg) => msg.id !== assistantMessageId);
    const apiMessages = rawApiMessages.map((msg, idx) => {
      const isLast = idx === rawApiMessages.length - 1;
      const role = msg.role === 'assistant' ? ('assistant' as const) : ('user' as const);
      if (isLast && role === 'user') {
        return {
          role,
          content: enrichedUserContent,
        };
      }
      return {
        role,
        content: msg.content,
      };
    });

    // Setup streaming batcher
    this.streamingHandler = new StreamingHandler(
      (delta) => {
        const currentConv = this.chatHistory.getConversation(this.conversationId);
        const msg = currentConv?.messages.find((m) => m.id === assistantMessageId);
        if (msg) {
          this.chatHistory.updateMessage(this.conversationId, assistantMessageId, {
            content: msg.content + delta,
          });
        }
        options.onChunk(delta, assistantMessageId);
      },
      (usage) => {
        this.chatHistory.updateMessage(this.conversationId, assistantMessageId, {
          status: 'complete',
          usage,
        });
        this.cleanup();
        options.onComplete(usage, assistantMessageId);
      },
      (error) => {
        const errorMsg = error instanceof Error ? error.message : String(error);
        this.chatHistory.updateMessage(this.conversationId, assistantMessageId, {
          status: 'error',
          error: errorMsg,
        });
        this.cleanup();
        options.onError(errorMsg, assistantMessageId);
      }
    );

    try {
      await this.modelProvider.streamCompletion(
        {
          model: modelId,
          messages: apiMessages,
          systemPrompt: options.systemPrompt,
          maxTokens: 4096,
          temperature: 0.3,
        },
        (chunk) => {
          this.streamingHandler?.handleChunk(chunk);
        },
        signal
      );
    } catch (error) {
      if (signal.aborted) {
        // If aborted, keep whatever content was generated and complete the state
        this.chatHistory.updateMessage(this.conversationId, assistantMessageId, {
          status: 'complete',
        });
        this.cleanup();
        return;
      }
      this.streamingHandler?.handleError(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Aborts the request.
   */
  stop(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
      logger.info(`[ChatSession] Stream generation aborted for conversation: ${this.conversationId}`);
    }
    this.cleanup();
  }

  private cleanup(): void {
    if (this.streamingHandler) {
      this.streamingHandler.dispose();
      this.streamingHandler = null;
    }
  }

  /**
   * Formats the assembled prompt context into the final LLM user prompt.
   */
  private formatEnrichedContent(userText: string, context: PromptContext): string {
    let contextStr = '';
    const addedPaths = new Set<string>();

    // 1. Process explicit resolved refs
    for (const ref of context.resolvedRefs) {
      if (ref.type === 'file' && ref.content) {
        const pathNorm = ref.value;
        if (!addedPaths.has(pathNorm)) {
          contextStr += `\n--- File: ${pathNorm} ---\n\`\`\`${ref.language || ''}\n${ref.content}\n\`\`\`\n`;
          addedPaths.add(pathNorm);
        }
      } else if (ref.type === 'git' && ref.status) {
        contextStr += `\n--- Git Status ---\nBranch: ${ref.branch}\nStatus:\n${ref.status}\n`;
        if (ref.recentCommits && ref.recentCommits.length > 0) {
          contextStr += `Recent Commits:\n${ref.recentCommits.map((c) => `- ${c}`).join('\n')}\n`;
        }
      } else if (ref.type === 'terminal' && ref.lastOutput) {
        contextStr += `\n--- Terminal Output ---\nCwd: ${ref.cwd}\nLast Output:\n${ref.lastOutput}\n`;
      }
    }

    // 2. Process relevant BM25 files or files scanned from folders
    for (const file of context.relevantFiles) {
      const pathNorm = file.path;
      if (!addedPaths.has(pathNorm)) {
        contextStr += `\n--- File: ${pathNorm} ---\n\`\`\`${file.language || ''}\n${file.content}\n\`\`\`\n`;
        addedPaths.add(pathNorm);
      }
    }

    if (contextStr) {
      return `${userText}\n\n=== Additional Context ===\n${contextStr}`;
    }

    return userText;
  }
}
