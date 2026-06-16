import { create } from 'zustand';
import type { ModelInfoSummary, WorkspaceSummaryData } from '../lib/messageTypes';

interface SettingsState {
  models: ModelInfoSummary[];
  selectedModel: string;
  tokenValid: boolean;
  tokenError: string | null;
  isValidating: boolean;

  // Workspace Indexing & Summary
  indexingProgress: { phase: string; processed: number; total: number } | null;
  workspaceSummary: WorkspaceSummaryData | null;

  setModels: (models: ModelInfoSummary[], selected: string) => void;
  setSelectedModel: (id: string) => void;
  setTokenValidation: (valid: boolean, error?: string) => void;
  setValidating: (v: boolean) => void;

  setIndexingProgress: (progress: { phase: string; processed: number; total: number } | null) => void;
  setWorkspaceSummary: (summary: WorkspaceSummaryData | null) => void;
}

export const useSettingsStore = create<SettingsState>((set) => ({
  models: [],
  selectedModel: 'gpt-4o',
  tokenValid: false,
  tokenError: null,
  isValidating: false,

  indexingProgress: null,
  workspaceSummary: null,

  setModels: (models, selected) => set({ models, selectedModel: selected }),
  setSelectedModel: (id) => set({ selectedModel: id }),
  setTokenValidation: (valid, error) =>
    set({ tokenValid: valid, tokenError: error ?? null, isValidating: false }),
  setValidating: (v) => set({ isValidating: v }),

  setIndexingProgress: (progress) => set({ indexingProgress: progress }),
  setWorkspaceSummary: (summary) => set({ workspaceSummary: summary }),
}));
