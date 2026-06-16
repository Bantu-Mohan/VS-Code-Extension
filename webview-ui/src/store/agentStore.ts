import { create } from 'zustand';
import type { AgentPlanSummary, FileChangeSummary } from '../lib/messageTypes';

export type TaskStatus = 'idle' | 'planning' | 'executing' | 'awaiting_approval' | 'replanning' | 'done' | 'failed';

export interface ToolCallState {
  name: string;
  args: Record<string, unknown>;
  status: 'started' | 'completed' | 'failed';
  result?: unknown;
}

export interface AgentTaskState {
  taskId: string;
  status: TaskStatus;
  plan?: AgentPlanSummary;
  toolCalls: ToolCallState[];
  pendingChanges: FileChangeSummary[];
  error?: string;
  replanCount: number;
}

interface AgentStoreState {
  activeTask: AgentTaskState | null;

  // Actions
  startTask: (taskId: string) => void;
  setPlan: (taskId: string, plan: AgentPlanSummary) => void;
  addToolCall: (taskId: string, toolCall: ToolCallState) => void;
  updateToolCallStatus: (taskId: string, name: string, status: 'started' | 'completed' | 'failed', result?: unknown) => void;
  setStatus: (taskId: string, status: TaskStatus) => void;
  addPendingChange: (taskId: string, change: FileChangeSummary) => void;
  removePendingChange: (taskId: string, changeId: string) => void;
  incrementReplan: (taskId: string) => void;
  clearTask: () => void;
}

export const useAgentStore = create<AgentStoreState>((set) => ({
  activeTask: null,

  startTask: (taskId) =>
    set({
      activeTask: {
        taskId,
        status: 'planning',
        toolCalls: [],
        pendingChanges: [],
        replanCount: 0,
      },
    }),

  setPlan: (taskId, plan) =>
    set((state) => {
      if (state.activeTask?.taskId !== taskId) return state;
      return { activeTask: { ...state.activeTask, plan, status: 'executing' } };
    }),

  addToolCall: (taskId, toolCall) =>
    set((state) => {
      if (state.activeTask?.taskId !== taskId) return state;
      return {
        activeTask: {
          ...state.activeTask,
          toolCalls: [...state.activeTask.toolCalls, toolCall],
        },
      };
    }),

  updateToolCallStatus: (taskId, name, status, result) =>
    set((state) => {
      if (state.activeTask?.taskId !== taskId) return state;
      const calls = [...state.activeTask.toolCalls];
      // Update the last matching tool call
      for (let i = calls.length - 1; i >= 0; i--) {
        if (calls[i].name === name && calls[i].status === 'started') {
          calls[i] = { ...calls[i], status, result };
          break;
        }
      }
      return { activeTask: { ...state.activeTask, toolCalls: calls } };
    }),

  setStatus: (taskId, status) =>
    set((state) => {
      if (state.activeTask?.taskId !== taskId) return state;
      return { activeTask: { ...state.activeTask, status } };
    }),

  addPendingChange: (taskId, change) =>
    set((state) => {
      if (state.activeTask?.taskId !== taskId) return state;
      // Replace if exists, otherwise push
      const existingIdx = state.activeTask.pendingChanges.findIndex((c) => c.changeId === change.changeId);
      const newChanges = [...state.activeTask.pendingChanges];
      if (existingIdx >= 0) newChanges[existingIdx] = change;
      else newChanges.push(change);

      return {
        activeTask: {
          ...state.activeTask,
          pendingChanges: newChanges,
          status: 'awaiting_approval',
        },
      };
    }),

  removePendingChange: (taskId, changeId) =>
    set((state) => {
      if (state.activeTask?.taskId !== taskId) return state;
      const newChanges = state.activeTask.pendingChanges.filter((c) => c.changeId !== changeId);
      const status = newChanges.length === 0 && state.activeTask.status === 'awaiting_approval' 
        ? 'executing' 
        : state.activeTask.status;

      return {
        activeTask: {
          ...state.activeTask,
          pendingChanges: newChanges,
          status,
        },
      };
    }),

  incrementReplan: (taskId) =>
    set((state) => {
      if (state.activeTask?.taskId !== taskId) return state;
      return {
        activeTask: {
          ...state.activeTask,
          replanCount: state.activeTask.replanCount + 1,
          status: 'replanning',
        },
      };
    }),

  clearTask: () => set({ activeTask: null }),
}));
