import type { ModelInfo } from '../types/models';

/**
 * Approved GitHub Models list — version-controlled manifest.
 * Only models listed here can be selected by users.
 * No user-submitted model IDs are accepted.
 */

export const APPROVED_CHAT_MODELS: ModelInfo[] = [
  {
    id: 'gpt-4o',
    name: 'GPT-4o',
    vendor: 'OpenAI',
    contextWindow: 128_000,
    supportsTools: true,
    supportsVision: true,
    supportsStreaming: true,
    category: 'chat',
  },
  {
    id: 'gpt-4o-mini',
    name: 'GPT-4o Mini',
    vendor: 'OpenAI',
    contextWindow: 128_000,
    supportsTools: true,
    supportsVision: true,
    supportsStreaming: true,
    category: 'chat',
  },
  {
    id: 'Meta-Llama-3.1-405B-Instruct',
    name: 'Llama 3.1 405B',
    vendor: 'Meta',
    contextWindow: 128_000,
    supportsTools: true,
    supportsVision: false,
    supportsStreaming: true,
    category: 'chat',
  },
  {
    id: 'Meta-Llama-3.1-70B-Instruct',
    name: 'Llama 3.1 70B',
    vendor: 'Meta',
    contextWindow: 128_000,
    supportsTools: true,
    supportsVision: false,
    supportsStreaming: true,
    category: 'chat',
  },
  {
    id: 'Meta-Llama-3.3-70B-Instruct',
    name: 'Llama 3.3 70B',
    vendor: 'Meta',
    contextWindow: 128_000,
    supportsTools: true,
    supportsVision: false,
    supportsStreaming: true,
    category: 'chat',
  },
  {
    id: 'Mistral-large-2407',
    name: 'Mistral Large',
    vendor: 'Mistral AI',
    contextWindow: 128_000,
    supportsTools: true,
    supportsVision: false,
    supportsStreaming: true,
    category: 'chat',
  },
  {
    id: 'Mistral-small',
    name: 'Mistral Small',
    vendor: 'Mistral AI',
    contextWindow: 32_000,
    supportsTools: true,
    supportsVision: false,
    supportsStreaming: true,
    category: 'chat',
  },
  {
    id: 'Phi-3.5-MoE-instruct',
    name: 'Phi 3.5 MoE',
    vendor: 'Microsoft',
    contextWindow: 128_000,
    supportsTools: false,
    supportsVision: false,
    supportsStreaming: true,
    category: 'chat',
  },
  {
    id: 'Phi-3.5-mini-instruct',
    name: 'Phi 3.5 Mini',
    vendor: 'Microsoft',
    contextWindow: 128_000,
    supportsTools: false,
    supportsVision: false,
    supportsStreaming: true,
    category: 'chat',
  },
  {
    id: 'Cohere-command-r-plus-08-2024',
    name: 'Cohere Command R+',
    vendor: 'Cohere',
    contextWindow: 128_000,
    supportsTools: true,
    supportsVision: false,
    supportsStreaming: true,
    category: 'chat',
  },
  {
    id: 'DeepSeek-V3',
    name: 'DeepSeek V3',
    vendor: 'DeepSeek',
    contextWindow: 128_000,
    supportsTools: false,
    supportsVision: false,
    supportsStreaming: true,
    category: 'chat',
  },
];

export const APPROVED_EMBEDDING_MODELS: ModelInfo[] = [
  {
    id: 'text-embedding-3-small',
    name: 'Text Embedding 3 Small',
    vendor: 'OpenAI',
    contextWindow: 8_192,
    supportsTools: false,
    supportsVision: false,
    supportsStreaming: false,
    category: 'embedding',
  },
  {
    id: 'text-embedding-3-large',
    name: 'Text Embedding 3 Large',
    vendor: 'OpenAI',
    contextWindow: 8_192,
    supportsTools: false,
    supportsVision: false,
    supportsStreaming: false,
    category: 'embedding',
  },
];

export const DEFAULT_CHAT_MODEL = 'gpt-4o';
export const DEFAULT_EMBEDDING_MODEL = 'text-embedding-3-small';

/** Set of approved model IDs — for O(1) validation */
export const APPROVED_MODEL_IDS = new Set([
  ...APPROVED_CHAT_MODELS.map((m) => m.id),
  ...APPROVED_EMBEDDING_MODELS.map((m) => m.id),
]);

/**
 * Validates that a model ID is from the approved list.
 * Call this before every API request to prevent unauthorized model usage.
 */
export function assertApprovedModel(modelId: string): void {
  if (!APPROVED_MODEL_IDS.has(modelId)) {
    throw new Error(
      `Model "${modelId}" is not in the approved list. ` +
        `Approved models: ${[...APPROVED_MODEL_IDS].join(', ')}`
    );
  }
}

export function getModelById(id: string): ModelInfo | undefined {
  return (
    APPROVED_CHAT_MODELS.find((m) => m.id === id) ??
    APPROVED_EMBEDDING_MODELS.find((m) => m.id === id)
  );
}
