// All Webview ↔ Extension host message types — the single source of truth.
// These must stay in sync between src/ and webview-ui/src/lib/messageTypes.ts

// ─── Messages: Webview → Extension ──────────────────────────────────────────

export interface SendMessageMsg {
  type: 'sendMessage';
  text: string;
  contextRefs: ContextReference[];
  slashCommand?: SlashCommandType;
  conversationId: string;
}

export interface StopGenerationMsg {
  type: 'stopGeneration';
  conversationId: string;
}

export interface RegenerateMsg {
  type: 'regenerate';
  conversationId: string;
}

export interface ApproveChangeMsg {
  type: 'approveChange';
  changeId: string;
  taskId: string;
}

export interface RejectChangeMsg {
  type: 'rejectChange';
  changeId: string;
  taskId: string;
}

export interface ApproveAllChangesMsg {
  type: 'approveAllChanges';
  taskId: string;
}

export interface UndoChangesMsg {
  type: 'undoChanges';
  taskId: string;
}

export interface PreviewDiffMsg {
  type: 'previewDiff';
  changeId: string;
}

export interface SetTokenMsg {
  type: 'setToken';
  token: string;
}

export interface SelectModelMsg {
  type: 'selectModel';
  modelId: string;
}

export interface RequestWorkspaceSummaryMsg {
  type: 'requestWorkspaceSummary';
}

export interface RequestConversationHistoryMsg {
  type: 'requestConversationHistory';
}

export interface ClearHistoryMsg {
  type: 'clearHistory';
}

export interface DeleteConversationMsg {
  type: 'deleteConversation';
  conversationId: string;
}

export interface InsertCodeAtCursorMsg {
  type: 'insertCodeAtCursor';
  code: string;
}


export type WebviewToExtensionMessage =
  | SendMessageMsg
  | StopGenerationMsg
  | RegenerateMsg
  | ApproveChangeMsg
  | RejectChangeMsg
  | ApproveAllChangesMsg
  | UndoChangesMsg
  | PreviewDiffMsg
  | SetTokenMsg
  | SelectModelMsg
  | RequestWorkspaceSummaryMsg
  | RequestConversationHistoryMsg
  | ClearHistoryMsg
  | DeleteConversationMsg
  | InsertCodeAtCursorMsg;

// ─── Messages: Extension → Webview ──────────────────────────────────────────

export interface StreamChunkMsg {
  type: 'streamChunk';
  conversationId: string;
  messageId: string;
  delta: string;
}

export interface StreamCompleteMsg {
  type: 'streamComplete';
  conversationId: string;
  messageId: string;
  usage?: { promptTokens: number; completionTokens: number };
}

export interface StreamErrorMsg {
  type: 'streamError';
  conversationId: string;
  messageId?: string;
  error: string;
  retryable: boolean;
}

export interface ToolCallProgressMsg {
  type: 'toolCallProgress';
  taskId: string;
  toolName: string;
  args: Record<string, unknown>;
  status: 'started' | 'completed' | 'failed';
  result?: unknown;
}

export interface ApprovalRequiredMsg {
  type: 'approvalRequired';
  taskId: string;
  changeId: string;
  change: FileChangeSummary;
}

export interface PlanGeneratedMsg {
  type: 'planGenerated';
  taskId: string;
  plan: AgentPlanSummary;
}

export interface ReplanningMsg {
  type: 'replanning';
  taskId: string;
  reason: string;
  replanCount: number;
}

export interface ChangesAppliedMsg {
  type: 'changesApplied';
  taskId: string;
  appliedCount: number;
}

export interface ChangesUndoneMsg {
  type: 'changesUndone';
  taskId: string;
}

export interface WorkspaceSummaryMsg {
  type: 'workspaceSummary';
  summary: WorkspaceSummaryData;
}

import type { Conversation } from './chat';

export interface ConversationHistoryMsg {
  type: 'conversationHistory';
  conversations: Conversation[];
}

export interface ModelListMsg {
  type: 'modelList';
  models: ModelInfoSummary[];
  selectedModel: string;
}

export interface TokenValidationMsg {
  type: 'tokenValidation';
  valid: boolean;
  error?: string;
}

export interface IndexingProgressMsg {
  type: 'indexingProgress';
  phase: 'scanning' | 'extracting' | 'embedding' | 'complete';
  processed: number;
  total: number;
}

export interface ErrorMsg {
  type: 'error';
  message: string;
  code?: string;
}

export type ExtensionToWebviewMessage =
  | StreamChunkMsg
  | StreamCompleteMsg
  | StreamErrorMsg
  | ToolCallProgressMsg
  | ApprovalRequiredMsg
  | PlanGeneratedMsg
  | ReplanningMsg
  | ChangesAppliedMsg
  | ChangesUndoneMsg
  | WorkspaceSummaryMsg
  | ConversationHistoryMsg
  | ModelListMsg
  | TokenValidationMsg
  | IndexingProgressMsg
  | ErrorMsg;

// ─── Shared Data Shapes ──────────────────────────────────────────────────────

export type SlashCommandType =
  | 'explain'
  | 'fix'
  | 'tests'
  | 'refactor'
  | 'doc'
  | 'commit';

export type ReferenceType = 'file' | 'folder' | 'workspace' | 'terminal' | 'git';

export interface ContextReference {
  type: ReferenceType;
  value: string;
}

export interface FileChangeSummary {
  changeId: string;
  filePath: string;
  operation: 'create' | 'edit' | 'rename' | 'delete';
  originalPath?: string;
  linesAdded: number;
  linesRemoved: number;
}

export interface AgentPlanSummary {
  goal: string;
  steps: Array<{
    index: number;
    description: string;
    toolName: string;
    estimatedFiles: string[];
  }>;
}

export interface WorkspaceSummaryData {
  rootPath: string;
  fileCount: number;
  languages: string[];
  mainFramework?: string;
  isIndexed: boolean;
  lastIndexed?: string;
}

export interface ConversationSummary {
  id: string;
  title: string;
  messageCount: number;
  lastUpdated: string;
}

export interface ModelInfoSummary {
  id: string;
  name: string;
  vendor: string;
  contextWindow: number;
}
