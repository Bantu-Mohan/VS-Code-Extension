import * as vscode from 'vscode';
import { SecretStore } from './storage/SecretStore';
import { GitHubModelsProvider } from './models/GitHubModelsProvider';
import { DEFAULT_GITHUB_MODELS_CONFIG } from './models/GitHubModelsConfig';
import { RateLimitHandler } from './models/RateLimitHandler';
import { ChatViewProvider } from './extension/providers/ChatViewProvider';
import { StatusBarProvider } from './extension/providers/StatusBarProvider';
import { ToolRegistry } from './tools/ToolRegistry';
import {
  ReadFileTool,
  ListFilesTool,
  SearchCodeTool,
  RunCommandTool,
  CreateFileTool,
  EditFileTool,
  DeleteFileTool,
} from './tools/tools';
import { Logger } from './utils/logger';
import {
  registerChatCommands,
  registerCodeCommands,
  registerAgentCommands,
} from './extension/commands';
import { WorkspaceIndexer } from './workspace/WorkspaceIndexer';
import { IncrementalIndexer } from './workspace/IncrementalIndexer';
import { EmbeddingService } from './services/EmbeddingService';
import { VectorStore } from './services/VectorStore';
import { EmbeddingPipeline } from './workspace/EmbeddingPipeline';
import { DiffService } from './services/DiffService';

const logger = Logger.getInstance();

/**
 * Extension entry point — called once when VS Code activates Cortex AI.
 *
 * Wires together all core services and registers all contribution points.
 * Everything flows from this function — no global singletons outside it.
 */
export async function activate(context: vscode.ExtensionContext): Promise<void> {
  logger.info('[Cortex] Activating Cortex AI extension...');

  // ─── Workspace Indexing ─────────────────────────────────────────────────────
  const workspaceFolders = vscode.workspace.workspaceFolders;
  let indexer: WorkspaceIndexer | undefined;
  let incrementalIndexer: IncrementalIndexer | undefined;

  if (workspaceFolders && workspaceFolders.length > 0 && workspaceFolders[0]) {
    const rootPath = workspaceFolders[0].uri.fsPath;
    indexer = new WorkspaceIndexer(rootPath);
    incrementalIndexer = new IncrementalIndexer(indexer);
    context.subscriptions.push(incrementalIndexer);
  }

  // ─── Core Services ──────────────────────────────────────────────────────────
  const secretStore = new SecretStore(context.secrets);
  const rateLimitHandler = new RateLimitHandler();
  const modelProvider = new GitHubModelsProvider(
    secretStore,
    DEFAULT_GITHUB_MODELS_CONFIG,
    rateLimitHandler
  );

  // ─── Semantic RAG Layer ──────────────────────────────────────────────────────
  const vectorStore = new VectorStore();
  const embeddingService = new EmbeddingService(modelProvider);

  // VS Code fileReader — used by EmbeddingPipeline to read file content
  const fileReader = async (absPath: string): Promise<string> => {
    const uri = vscode.Uri.file(absPath);
    const bytes = await vscode.workspace.fs.readFile(uri);
    return new TextDecoder().decode(bytes);
  };

  const embeddingPipeline = new EmbeddingPipeline(embeddingService, vectorStore, fileReader);

  // Register embedding pipeline BEFORE starting indexing so the embedding phase is included
  if (indexer) {
    indexer.setEmbeddingPipeline(embeddingPipeline);

    // Trigger full indexing (BM25 + embedding) asynchronously
    void indexer.startIndexing().catch((err) => {
      logger.error('[Cortex] Failed to run initial workspace indexing', err);
    });
  }

  // ─── Diff Service ─────────────────────────────────────────────────────────────
  const diffService = new DiffService(context.globalStorageUri);

  // ─── Tool Registry ───────────────────────────────────────────────────────────
  const toolRegistry = new ToolRegistry();
  toolRegistry.registerAll([
    new ReadFileTool(),
    new ListFilesTool(),
    new SearchCodeTool(),
    new RunCommandTool(),
    new CreateFileTool(),
    new EditFileTool(),
    new DeleteFileTool(),
  ]);

  // ─── Webview Providers ──────────────────────────────────────────────────────
  const chatViewProvider = new ChatViewProvider(
    context,
    modelProvider,
    toolRegistry,
    secretStore,
    indexer,
    embeddingService,
    vectorStore,
    diffService
  );


  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      ChatViewProvider.VIEW_ID,
      chatViewProvider,
      { webviewOptions: { retainContextWhenHidden: true } }
    )
  );

  // ─── Status Bar ─────────────────────────────────────────────────────────────
  const statusBar = new StatusBarProvider(context, secretStore, rateLimitHandler);
  context.subscriptions.push(statusBar);

  // ─── Commands ───────────────────────────────────────────────────────────────
  const disposables = [
    ...registerChatCommands(chatViewProvider, secretStore, modelProvider),
    ...registerCodeCommands(chatViewProvider),
    ...registerAgentCommands(chatViewProvider, toolRegistry),
  ];
  context.subscriptions.push(...disposables);

  // ─── PAT Change Listener ────────────────────────────────────────────────────
  context.subscriptions.push(
    secretStore.onDidChange(async (e) => {
      if (e.key === 'cortex.github.pat') {
        logger.info('[Cortex] PAT changed — re-validating credentials');
        await statusBar.refresh();
        chatViewProvider.notifyTokenChanged();
      }
    })
  );

  // ─── First Run Check ────────────────────────────────────────────────────────
  const hasPAT = await secretStore.hasPAT();
  if (!hasPAT) {
    void vscode.window.showInformationMessage(
      'Welcome to Cortex AI! Set your GitHub PAT to get started.',
      'Set GitHub PAT'
    ).then((action) => {
      if (action === 'Set GitHub PAT') {
        void vscode.commands.executeCommand('cortex.setToken');
      }
    });
  }

  logger.info('[Cortex] Extension activated successfully.');
}

/**
 * Called when VS Code deactivates the extension (window close, disable, uninstall).
 */
export function deactivate(): void {
  logger.info('[Cortex] Deactivating...');
  Logger.getInstance().dispose();
}
