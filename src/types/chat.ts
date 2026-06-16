import type { SlashCommandType, ContextReference } from './events';

// ─── Chat / Conversation Types ────────────────────────────────────────────────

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

export interface ConversationState {
  conversations: Map<string, Conversation>;
  activeConversationId: string | null;
}

// ─── Slash Command Types ──────────────────────────────────────────────────────

export const VALID_SLASH_COMMANDS = [
  'explain',
  'fix',
  'tests',
  'refactor',
  'doc',
  'commit',
] as const;

export interface SlashCommand {
  type: SlashCommandType;
  args: string;
  selectedCode?: string;
  selectedFilePath?: string;
  selectedLanguage?: string;
}

export interface SlashCommandDefinition {
  type: SlashCommandType;
  label: string;
  description: string;
  icon: string;
  promptTemplate: (args: SlashCommand) => string;
}

// ─── Reference Types ──────────────────────────────────────────────────────────

export interface ResolvedFileRef {
  type: 'file';
  value: string;       // relative path
  absolutePath: string;
  content: string;
  language: string;
  tokenEstimate: number;
}

export interface ResolvedFolderRef {
  type: 'folder';
  value: string;
  absolutePath: string;
  files: string[];
  summary: string;
}

export interface ResolvedWorkspaceRef {
  type: 'workspace';
  value: '';
  summary: string;
  fileCount: number;
  languages: string[];
}

export interface ResolvedTerminalRef {
  type: 'terminal';
  value: '';
  lastOutput: string;
  cwd: string;
}

export interface ResolvedGitRef {
  type: 'git';
  value: '';
  branch: string;
  status: string;
  recentCommits: string[];
}

export type ResolvedReference =
  | ResolvedFileRef
  | ResolvedFolderRef
  | ResolvedWorkspaceRef
  | ResolvedTerminalRef
  | ResolvedGitRef;

// ─── Context Assembly ─────────────────────────────────────────────────────────

export interface PromptContext {
  systemPrompt: string;
  history: Array<{ role: MessageRole; content: string }>;
  resolvedRefs: ResolvedReference[];
  relevantFiles: RelevantFileContext[];
  tokenBudget: number;
  tokenUsed: number;
}

export interface RelevantFileContext {
  path: string;
  content: string;
  language: string;
  score: number;
  tokenCount: number;
}
