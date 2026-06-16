/**
 * Shared message types — kept in sync with src/types/events.ts.
 * This file is the Webview's copy of the message contract.
 */

export type SlashCommandType = 'explain' | 'fix' | 'tests' | 'refactor' | 'doc' | 'commit';
export type ReferenceType = 'file' | 'folder' | 'workspace' | 'terminal' | 'git';

export interface ContextReference {
  type: ReferenceType;
  value: string;
}

export interface ModelInfoSummary {
  id: string;
  name: string;
  vendor: string;
  contextWindow: number;
}

// ─── Webview → Extension ──────────────────────────────────────────────────────

export type WebviewToExtensionMessage =
  | { type: 'sendMessage'; text: string; contextRefs: ContextReference[]; slashCommand?: SlashCommandType; conversationId: string }
  | { type: 'stopGeneration'; conversationId: string }
  | { type: 'regenerate'; conversationId: string }
  | { type: 'approveChange'; changeId: string; taskId: string }
  | { type: 'rejectChange'; changeId: string; taskId: string }
  | { type: 'approveAllChanges'; taskId: string }
  | { type: 'undoChanges'; taskId: string }
  | { type: 'previewDiff'; changeId: string }
  | { type: 'setToken'; token: string }
  | { type: 'selectModel'; modelId: string }
  | { type: 'requestWorkspaceSummary' }
  | { type: 'requestConversationHistory' }
  | { type: 'clearHistory' }
  | { type: 'deleteConversation'; conversationId: string }
  | { type: 'insertCodeAtCursor'; code: string };

// ─── Extension → Webview ──────────────────────────────────────────────────────

export type ExtensionToWebviewMessage =
  | { type: 'streamChunk'; conversationId: string; messageId: string; delta: string }
  | { type: 'streamComplete'; conversationId: string; messageId: string; usage?: { promptTokens: number; completionTokens: number } }
  | { type: 'streamError'; conversationId: string; messageId?: string; error: string; retryable: boolean }
  | { type: 'toolCallProgress'; taskId: string; toolName: string; args: Record<string, unknown>; status: 'started' | 'completed' | 'failed'; result?: unknown }
  | { type: 'approvalRequired'; taskId: string; changeId: string; change: FileChangeSummary }
  | { type: 'planGenerated'; taskId: string; plan: AgentPlanSummary }
  | { type: 'replanning'; taskId: string; reason: string; replanCount: number }
  | { type: 'changesApplied'; taskId: string; appliedCount: number }
  | { type: 'changesUndone'; taskId: string }
  | { type: 'workspaceSummary'; summary: WorkspaceSummaryData }
  | { type: 'conversationHistory'; conversations: Conversation[] }
  | { type: 'modelList'; models: ModelInfoSummary[]; selectedModel: string }
  | { type: 'tokenValidation'; valid: boolean; error?: string }
  | { type: 'indexingProgress'; phase: string; processed: number; total: number }
  | { type: 'error'; message: string; code?: string };

export interface FileChangeSummary {
  changeId: string;
  filePath: string;
  operation: 'create' | 'edit' | 'rename' | 'delete';
  linesAdded: number;
  linesRemoved: number;
}

export interface AgentPlanSummary {
  goal: string;
  steps: Array<{ index: number; description: string; toolName: string; estimatedFiles: string[] }>;
}

export interface WorkspaceSummaryData {
  rootPath: string;
  fileCount: number;
  languages: string[];
  mainFramework?: string;
  isIndexed: boolean;
  lastIndexed?: string;
}

export type MessageRole = 'user' | 'assistant' | 'system' | 'tool';
export type MessageStatus = 'pending' | 'streaming' | 'complete' | 'error';

export interface Message {
  id: string;
  role: MessageRole;
  content: string;
  status: MessageStatus;
  timestamp: number;
  contextRefs?: ContextReference[];
  slashCommand?: SlashCommandType;
  usage?: {
    promptTokens: number;
    completionTokens: number;
  };
  error?: string;
}

export interface Conversation {
  id: string;
  title: string;
  messages: Message[];
  model: string;
  createdAt: number;
  updatedAt: number;
}

