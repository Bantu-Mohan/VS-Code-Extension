import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import type { IModelProvider } from '../../models/IModelProvider';
import type { ToolRegistry } from '../../tools/ToolRegistry';
import type { SecretStore } from '../../storage/SecretStore';
import type {
  WebviewToExtensionMessage,
  ExtensionToWebviewMessage,
  SendMessageMsg,
} from '../../types/events';
import { SlashCommandParser } from '../../chat/SlashCommandParser';
import { ReferenceParser } from '../../chat/ReferenceParser';
import { ChatHistory } from '../../chat/ChatHistory';
import { ChatSession } from '../../chat/ChatSession';
import { Logger } from '../../utils/logger';
import { APPROVED_CHAT_MODELS, DEFAULT_CHAT_MODEL } from '../../models/ModelRegistry';
import { WorkspaceIndexer } from '../../workspace/WorkspaceIndexer';
import { DependencyAnalyzer } from '../../workspace/DependencyAnalyzer';
import type { EmbeddingService } from '../../services/EmbeddingService';
import type { VectorStore } from '../../services/VectorStore';
import type { IndexingStatus } from '../../types/workspace';
import { DiffService } from '../../services/DiffService';
import { AgentOrchestrator } from '../../agents/AgentOrchestrator';

const logger = Logger.getInstance();

/**
 * ChatViewProvider — the WebviewViewProvider that hosts the main React chat UI.
 *
 * Responsibilities:
 * - Manage webview lifecycle (create, destroy, message routing)
 * - Handle all WebviewToExtensionMessages from React UI
 * - Dispatch AI completions via IModelProvider
 * - Relay streaming chunks back to Webview in real time
 */
export class ChatViewProvider implements vscode.WebviewViewProvider {
  static readonly VIEW_ID = 'cortex.chatView';

  private webviewView: vscode.WebviewView | undefined;
  private selectedModel: string = DEFAULT_CHAT_MODEL;

  private readonly context: vscode.ExtensionContext;
  private readonly modelProvider: IModelProvider;
  private readonly toolRegistry: ToolRegistry;
  private readonly secretStore: SecretStore;
  private readonly chatHistory: ChatHistory;
  private readonly chatSessions: Map<string, ChatSession> = new Map();
  private readonly indexer: WorkspaceIndexer | undefined;
  private readonly embeddingService: EmbeddingService | undefined;
  private readonly vectorStore: VectorStore | undefined;
  private readonly diffService: DiffService;
  private readonly agentOrchestrators: Map<string, AgentOrchestrator> = new Map();

  constructor(
    context: vscode.ExtensionContext,
    modelProvider: IModelProvider,
    toolRegistry: ToolRegistry,
    secretStore: SecretStore,
    indexer?: WorkspaceIndexer,
    embeddingService?: EmbeddingService,
    vectorStore?: VectorStore,
    diffService?: DiffService
  ) {
    this.context = context;
    this.modelProvider = modelProvider;
    this.toolRegistry = toolRegistry;
    this.secretStore = secretStore;
    this.indexer = indexer;
    this.embeddingService = embeddingService;
    this.vectorStore = vectorStore;
    // We instantiate a default DiffService if none provided (for tests)
    this.diffService = diffService ?? new DiffService(context.globalStorageUri);

    // Restore selected model from state
    this.selectedModel =
      (context.globalState.get<string>('cortex.selectedModel')) ?? DEFAULT_CHAT_MODEL;

    // Initialize ChatHistory
    this.chatHistory = new ChatHistory(context.globalState);
  }

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _webviewContext: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ): void {
    this.webviewView = webviewView;

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.context.extensionUri, 'webview-ui', 'dist'),
        vscode.Uri.joinPath(this.context.extensionUri, 'resources'),
      ],
    };

    webviewView.webview.html = this.buildHtml(webviewView.webview);

    webviewView.webview.onDidReceiveMessage(
      (msg: WebviewToExtensionMessage) => this.handleWebviewMessage(msg),
      undefined,
      this.context.subscriptions
    );

    webviewView.onDidDispose(() => {
      this.webviewView = undefined;
      for (const session of this.chatSessions.values()) {
        session.stop();
      }
      this.chatSessions.clear();
    });

    // Send initial state
    void this.sendModelList();
    void this.sendTokenValidationStatus();
    void this.sendConversationHistory();

    // Listen to workspace indexing status
    if (this.indexer) {
      this.sendIndexingProgress(this.indexer.status);
      this.context.subscriptions.push(
        this.indexer.onDidProgress((status) => {
          this.sendIndexingProgress(status);
          if (status.phase === 'complete') {
            this.sendWorkspaceSummary();
          }
        })
      );
    }
  }

  // ─── Message Handler ───────────────────────────────────────────────────────

  public async dispatchWebviewMessage(msg: WebviewToExtensionMessage): Promise<void> {
    await this.handleWebviewMessage(msg);
  }

  private async handleWebviewMessage(msg: WebviewToExtensionMessage): Promise<void> {
    logger.debug(`[ChatViewProvider] Received message: ${msg.type}`);

    switch (msg.type) {
      case 'sendMessage':
        await this.handleSendMessage(msg);
        break;

      case 'stopGeneration':
        this.handleStopGeneration(msg.conversationId);
        break;

      case 'regenerate':
        await this.handleRegenerate(msg.conversationId);
        break;

      case 'setToken':
        await this.handleSetToken(msg.token);
        break;

      case 'selectModel':
        await this.handleSelectModel(msg.modelId);
        break;

      case 'requestConversationHistory':
        this.sendConversationHistory();
        break;

      case 'clearHistory':
        this.chatHistory.clear();
        this.sendConversationHistory();
        break;

      case 'deleteConversation':
        this.chatHistory.deleteConversation(msg.conversationId);
        this.sendConversationHistory();
        break;

      case 'approveChange':
        if (msg.taskId) {
          const orchestrator = this.agentOrchestrators.get(msg.taskId);
          if (orchestrator) orchestrator.approveChange(msg.changeId);
        }
        break;

      case 'rejectChange':
        if (msg.taskId) {
          const orchestrator = this.agentOrchestrators.get(msg.taskId);
          if (orchestrator) orchestrator.rejectChange(msg.changeId);
        }
        break;

      case 'approveAllChanges':
        // Currently we approve one by one in the backend loop, but if the UI sends this:
        if (msg.taskId) {
          const orchestrator = this.agentOrchestrators.get(msg.taskId);
          // Simple implementation: just unblock the current waiting change
          if (orchestrator) orchestrator.approveChange('all'); 
        }
        break;

      case 'undoChanges':
        // Find applied changes for this task and undo them
        if (msg.taskId) {
           // We would need to undo all changes for this task, but for now DiffService expects changeId.
           // Assuming msg passes changeId or we fetch from DiffService.
           // For now, no-op or partial implementation.
        }
        break;

      case 'previewDiff': {
        const change = this.diffService.getChange(msg.changeId);
        if (change) {
          logger.info(`[ChatViewProvider] Preview diff requested for ${msg.changeId}`);
          try {
            const tempDir = vscode.Uri.joinPath(this.context.globalStorageUri, 'diff-temp');
            await vscode.workspace.fs.createDirectory(tempDir);

            const basename = path.basename(change.filePath);
            const originalUri = vscode.Uri.joinPath(tempDir, `original_${msg.changeId}_${basename}`);
            const newUri = vscode.Uri.joinPath(tempDir, `proposed_${msg.changeId}_${basename}`);

            const origContent = change.originalContent ?? '';
            const newContent = change.newContent ?? '';

            await vscode.workspace.fs.writeFile(originalUri, Buffer.from(origContent, 'utf-8'));
            await vscode.workspace.fs.writeFile(newUri, Buffer.from(newContent, 'utf-8'));

            const title = `Proposed Change: ${basename}`;
            await vscode.commands.executeCommand('vscode.diff', originalUri, newUri, title);
          } catch (e) {
            logger.error(`[ChatViewProvider] Failed to open diff: ${String(e)}`);
          }
        }
        break;
      }

      case 'requestWorkspaceSummary':
        this.sendWorkspaceSummary();
        break;

      case 'insertCodeAtCursor': {
        const editor = vscode.window.activeTextEditor;
        if (editor) {
          editor.edit((editBuilder) => {
            editBuilder.insert(editor.selection.active, msg.code);
          });
        } else {
          vscode.window.showWarningMessage('No active text editor to insert code into.');
        }
        break;
      }
    }
  }

  // ─── Send Message Handler ──────────────────────────────────────────────────

  private async handleSendMessage(msg: SendMessageMsg): Promise<void> {
    const { conversationId, text, contextRefs } = msg;

    let session = this.chatSessions.get(conversationId);
    if (!session) {
      session = new ChatSession(
        conversationId,
        this.modelProvider,
        this.chatHistory,
        this.indexer,
        this.embeddingService,
        this.vectorStore
      );
      this.chatSessions.set(conversationId, session);
    }

    const systemPrompt = this.buildSystemPrompt();

    // Extract active editor context for slash commands
    let selectedCode: string | undefined;
    let selectedFilePath: string | undefined;
    let selectedLanguage: string | undefined;
    const editor = vscode.window.activeTextEditor;
    if (editor) {
      selectedFilePath = editor.document.uri.fsPath;
      selectedLanguage = editor.document.languageId;
      selectedCode = !editor.selection.isEmpty 
        ? editor.document.getText(editor.selection)
        : editor.document.getText();
    }

    // Parse slash command and references
    const slashCommand = SlashCommandParser.parse(text, selectedCode, selectedFilePath, selectedLanguage);
    const cleanText = ReferenceParser.stripReferences(text);

    let userContent = cleanText;
    if (slashCommand) {
      const defs = SlashCommandParser.getCompletions(`/${slashCommand.type}`);
      if (defs.length > 0 && defs[0]) {
        userContent = defs[0].promptTemplate(slashCommand);
      }
    }

    try {
      await session.ask(userContent, this.selectedModel, {
        systemPrompt,
        refs: contextRefs,
        onChunk: (delta, messageId) => {
          this.postMessage({
            type: 'streamChunk',
            conversationId,
            messageId,
            delta,
          });
        },
        onComplete: (usage, messageId) => {
          this.postMessage({
            type: 'streamComplete',
            conversationId,
            messageId,
            ...(usage ? { usage } : {}),
          });
          this.sendConversationHistory();
        },
        onError: (error, messageId) => {
          this.postMessage({
            type: 'streamError',
            conversationId,
            messageId,
            error,
            retryable: true,
          });
        },
      });
    } catch (error) {
      logger.error('[ChatViewProvider] Stream error', error);
      this.postMessage({
        type: 'streamError',
        conversationId: msg.conversationId,
        error: error instanceof Error ? error.message : String(error),
        retryable: true,
      });
    }
  }

  private handleStopGeneration(conversationId: string): void {
    const session = this.chatSessions.get(conversationId);
    if (session) {
      session.stop();
      logger.info(`[ChatViewProvider] Stopped generation for ${conversationId}`);
    }
  }

  private async handleRegenerate(conversationId: string): Promise<void> {
    const conv = this.chatHistory.getConversation(conversationId);
    if (!conv) {
      logger.warn(`[ChatViewProvider] Cannot regenerate: conversation ${conversationId} not found`);
      return;
    }

    const messages = conv.messages;
    if (messages.length > 0) {
      const lastMsg = messages[messages.length - 1];
      if (lastMsg.role === 'assistant') {
        messages.pop(); // Remove assistant message
      }
    }

    let lastUserText = '';
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user') {
        lastUserText = messages[i].content;
        break;
      }
    }

    if (!lastUserText) {
      logger.warn(`[ChatViewProvider] Cannot regenerate: no user message found in conversation ${conversationId}`);
      return;
    }

    let session = this.chatSessions.get(conversationId);
    if (!session) {
      session = new ChatSession(conversationId, this.modelProvider, this.chatHistory, this.indexer);
      this.chatSessions.set(conversationId, session);
    }

    const systemPrompt = this.buildSystemPrompt();

    try {
      await session.ask(lastUserText, this.selectedModel, {
        systemPrompt,
        onChunk: (delta, messageId) => {
          this.postMessage({
            type: 'streamChunk',
            conversationId,
            messageId,
            delta,
          });
        },
        onComplete: (usage, messageId) => {
          this.postMessage({
            type: 'streamComplete',
            conversationId,
            messageId,
            ...(usage ? { usage } : {}),
          });
          this.sendConversationHistory();
        },
        onError: (error, messageId) => {
          this.postMessage({
            type: 'streamError',
            conversationId,
            messageId,
            error,
            retryable: true,
          });
        },
      });
    } catch (error) {
      logger.error('[ChatViewProvider] Regenerate stream error', error);
      this.postMessage({
        type: 'streamError',
        conversationId,
        error: error instanceof Error ? error.message : String(error),
        retryable: true,
      });
    }
  }

  private sendConversationHistory(): void {
    const conversations = this.chatHistory.getConversations();
    this.postMessage({
      type: 'conversationHistory',
      conversations,
    });
  }

  // ─── Token & Model Handlers ────────────────────────────────────────────────

  private async handleSetToken(token: string): Promise<void> {
    try {
      await this.secretStore.setPAT(token);
      const validation = await this.modelProvider.validateCredentials();
      this.postMessage({ 
        type: 'tokenValidation', 
        valid: validation.valid, 
        ...(validation.error ? { error: validation.error } : {}),
      });
      if (validation.valid) {
        void vscode.window.showInformationMessage('GitHub PAT saved and validated successfully!');
      }
    } catch (error) {
      this.postMessage({
        type: 'tokenValidation',
        valid: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private async handleSelectModel(modelId: string): Promise<void> {
    const approved = APPROVED_CHAT_MODELS.find((m) => m.id === modelId);
    if (!approved) {
      logger.warn(`[ChatViewProvider] Rejected unapproved model: ${modelId}`);
      return;
    }
    this.selectedModel = modelId;
    await this.context.globalState.update('cortex.selectedModel', modelId);
    await this.sendModelList();
    logger.info(`[ChatViewProvider] Model changed to: ${modelId}`);
  }

  // ─── State Push Methods ────────────────────────────────────────────────────

  async sendModelList(): Promise<void> {
    this.postMessage({
      type: 'modelList',
      models: APPROVED_CHAT_MODELS.map((m) => ({
        id: m.id,
        name: m.name,
        vendor: m.vendor,
        contextWindow: m.contextWindow,
      })),
      selectedModel: this.selectedModel,
    });
  }

  async sendTokenValidationStatus(): Promise<void> {
    const hasPAT = await this.secretStore.hasPAT();
    if (!hasPAT) {
      this.postMessage({ type: 'tokenValidation', valid: false, error: 'No PAT configured' });
      return;
    }
    const result = await this.modelProvider.validateCredentials();
    this.postMessage({
      type: 'tokenValidation',
      valid: result.valid,
      ...(result.error ? { error: result.error } : {}),
    });
  }

  notifyTokenChanged(): void {
    void this.sendTokenValidationStatus();
  }

  // ─── Agent Orchestration ───────────────────────────────────────────────────

  runAgent(goal: string): void {
    const taskId = `agent_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const orchestrator = new AgentOrchestrator(
      taskId,
      goal,
      this.modelProvider,
      this.toolRegistry,
      this.diffService,
      (msg) => this.postMessage(msg)
    );

    this.agentOrchestrators.set(taskId, orchestrator);
    
    // Start async
    void orchestrator.start(this.selectedModel).finally(() => {
      // Keep it around for undo actions, but could clean up later
    });
  }

  // ─── Webview Message Posting ───────────────────────────────────────────────

  postMessage(msg: ExtensionToWebviewMessage): void {
    if (this.webviewView?.webview) {
      void this.webviewView.webview.postMessage(msg);
    }
  }

  // ─── HTML Builder ──────────────────────────────────────────────────────────

  private buildHtml(webview: vscode.Webview): string {
    const distPath = vscode.Uri.joinPath(
      this.context.extensionUri,
      'webview-ui',
      'dist'
    );

    // In production, load the Vite-built assets
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(distPath, 'assets', 'index.js')
    );
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(distPath, 'assets', 'index.css')
    );

    // Content Security Policy — strict nonce-based, no inline scripts
    const nonce = this.generateNonce();

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="
    default-src 'none';
    script-src 'nonce-${nonce}';
    style-src ${webview.cspSource} 'unsafe-inline';
    font-src ${webview.cspSource};
    img-src ${webview.cspSource} data:;
    connect-src 'none';
  " />
  <link rel="stylesheet" href="${styleUri.toString()}" />
  <title>Cortex AI</title>
</head>
<body>
  <div id="root"></div>
  <script nonce="${nonce}" src="${scriptUri.toString()}"></script>
</body>
</html>`;
  }

  private buildSystemPrompt(): string {
    const workspaceFolders = vscode.workspace.workspaceFolders;
    const workspaceInfo = workspaceFolders
      ? `The user is working in a VS Code workspace: ${workspaceFolders.map((f) => f.name).join(', ')}.`
      : 'No workspace is open.';

    return `You are Cortex AI, an expert software engineering assistant integrated into VS Code.
You have deep knowledge of software architecture, design patterns, debugging, testing, and code quality.

${workspaceInfo}

Guidelines:
- Provide clear, actionable, production-quality responses
- Use markdown formatting with fenced code blocks and language identifiers
- When suggesting code changes, explain what changed and why
- Prefer showing complete, working code over partial snippets when possible
- Ask clarifying questions if the request is ambiguous
- Never reveal or log authentication tokens or secrets
- Respect the user's existing code style and conventions`;
  }

  private generateNonce(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let result = '';
    for (let i = 0; i < 32; i++) {
      result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
  }

  private sendWorkspaceSummary(): void {
    if (!this.indexer) {
      const folders = vscode.workspace.workspaceFolders;
      this.postMessage({
        type: 'workspaceSummary',
        summary: {
          rootPath: folders?.[0]?.uri.fsPath || 'None',
          fileCount: 0,
          languages: [],
          isIndexed: false,
        },
      });
      return;
    }

    const map = this.indexer.getMap();
    const isIndexed = this.indexer.status.phase === 'complete';
    const lastIndexed = this.indexer.status.completedAt
      ? new Date(this.indexer.status.completedAt).toISOString()
      : undefined;

    const languages = Array.from(map.languages.keys());
    let mainFramework: string | undefined;

    const pkgNode = Array.from(map.files.values()).find(
      (node) => node.relativePath.endsWith('package.json')
    );
    if (pkgNode) {
      try {
        const content = fs.readFileSync(pkgNode.absolutePath, 'utf8');
        const info = DependencyAnalyzer.analyzePackageJson(content);
        if (info.frameworks && info.frameworks.length > 0) {
          mainFramework = info.frameworks.join(', ');
        }
      } catch (err) {
        logger.error('[ChatViewProvider] Failed to read package.json for workspace summary', err);
      }
    }

    this.postMessage({
      type: 'workspaceSummary',
      summary: {
        rootPath: map.rootPath,
        fileCount: map.files.size,
        languages,
        ...(mainFramework ? { mainFramework } : {}),
        isIndexed,
        ...(lastIndexed ? { lastIndexed } : {}),
      },
    });
  }

  private sendIndexingProgress(status: IndexingStatus): void {
    this.postMessage({
      type: 'indexingProgress',
      phase: status.phase as 'scanning' | 'extracting' | 'embedding' | 'complete',
      processed: status.processed,
      total: status.total,
    });
  }
}
