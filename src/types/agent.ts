// ─── Tool System Types ────────────────────────────────────────────────────────

export interface ToolSchema {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, ToolParameterSchema>;
    required: string[];
  };
}

export interface ToolParameterSchema {
  type: 'string' | 'number' | 'boolean' | 'array' | 'object';
  description: string;
  enum?: string[];
  items?: ToolParameterSchema;
  default?: unknown;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ToolResult<T = unknown> {
  toolCallId: string;
  toolName: string;
  success: boolean;
  data?: T;
  error?: string;
  requiresApproval?: FileChange; // populated for write tools
  durationMs?: number;
}

// ─── Agent Plan / Step / Action Types ────────────────────────────────────────

export type StepStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
export type TaskStatus =
  | 'idle'
  | 'planning'
  | 'awaiting_plan_approval'
  | 'executing'
  | 'observing'
  | 'replanning'
  | 'awaiting_change_approval'
  | 'applying'
  | 'done'
  | 'failed'
  | 'cancelled';

export interface PlanStep {
  index: number;
  description: string;
  toolName: string;
  toolArgs: Record<string, unknown>;
  estimatedFiles: string[];
  status: StepStatus;
  result?: ToolResult;
  startedAt?: number;
  completedAt?: number;
  error?: string;
}

export interface Plan {
  id: string;
  goal: string;
  steps: PlanStep[];
  estimatedFileChanges: number;
  createdAt: number;
  version: number;      // increments on each replan
}

export interface Observation {
  stepIndex: number;
  toolName: string;
  args: Record<string, unknown>;
  result: ToolResult;
  timestamp: number;
  isUnexpected: boolean;
  replanReason?: string;
}

export interface TaskState {
  id: string;
  goal: string;
  status: TaskStatus;
  currentPlan: Plan | null;
  completedSteps: PlanStep[];
  pendingSteps: PlanStep[];
  observations: Observation[];
  fileChanges: FileChange[];
  replanCount: number;
  maxReplans: number;
  createdAt: number;
  updatedAt: number;
  error?: string;
}

// ─── File Change Types ────────────────────────────────────────────────────────

export type FileOperation = 'create' | 'edit' | 'rename' | 'delete';
export type ChangeStatus = 'proposed' | 'approved' | 'rejected' | 'applied' | 'undone';

export interface FileChange {
  id: string;
  operation: FileOperation;
  filePath: string;          // target path (after rename = new path)
  originalPath?: string;     // for rename: original path
  originalContent?: string;  // for edit/delete: before content
  newContent?: string;       // for create/edit: after content
  patch?: string;            // unified diff patch (for edit)
  status: ChangeStatus;
  linesAdded: number;
  linesRemoved: number;
  backupPath?: string;       // set after apply, for undo
  approvedAt?: number;
  appliedAt?: number;
}

export interface BatchFileChange {
  taskId: string;
  changes: FileChange[];
  totalFiles: number;
  totalLinesAdded: number;
  totalLinesRemoved: number;
}
