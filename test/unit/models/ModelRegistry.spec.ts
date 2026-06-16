import { describe, it, expect } from 'vitest';
import {
  APPROVED_CHAT_MODELS,
  APPROVED_EMBEDDING_MODELS,
  APPROVED_MODEL_IDS,
  assertApprovedModel,
  getModelById,
  DEFAULT_CHAT_MODEL,
  DEFAULT_EMBEDDING_MODEL,
} from '../../../src/models/ModelRegistry';

describe('ModelRegistry', () => {
  it('has at least 5 approved chat models', () => {
    expect(APPROVED_CHAT_MODELS.length).toBeGreaterThanOrEqual(5);
  });

  it('has at least 2 approved embedding models', () => {
    expect(APPROVED_EMBEDDING_MODELS.length).toBeGreaterThanOrEqual(2);
  });

  it('every chat model has required fields', () => {
    for (const model of APPROVED_CHAT_MODELS) {
      expect(model.id).toBeTruthy();
      expect(model.name).toBeTruthy();
      expect(model.vendor).toBeTruthy();
      expect(model.contextWindow).toBeGreaterThan(0);
      expect(typeof model.supportsTools).toBe('boolean');
      expect(model.category).toBe('chat');
    }
  });

  it('every embedding model has category "embedding"', () => {
    for (const model of APPROVED_EMBEDDING_MODELS) {
      expect(model.category).toBe('embedding');
      expect(model.supportsTools).toBe(false);
      expect(model.supportsStreaming).toBe(false);
    }
  });

  it('APPROVED_MODEL_IDS contains all model IDs', () => {
    for (const model of [...APPROVED_CHAT_MODELS, ...APPROVED_EMBEDDING_MODELS]) {
      expect(APPROVED_MODEL_IDS.has(model.id)).toBe(true);
    }
  });

  it('assertApprovedModel throws for unknown models', () => {
    expect(() => assertApprovedModel('gpt-5-turbo-ultra')).toThrow();
    expect(() => assertApprovedModel('')).toThrow();
    expect(() => assertApprovedModel('claude-3-opus')).toThrow();
  });

  it('assertApprovedModel does not throw for approved models', () => {
    expect(() => assertApprovedModel(DEFAULT_CHAT_MODEL)).not.toThrow();
    expect(() => assertApprovedModel(DEFAULT_EMBEDDING_MODEL)).not.toThrow();
  });

  it('getModelById returns correct model', () => {
    const model = getModelById('gpt-4o');
    expect(model).toBeDefined();
    expect(model?.name).toBe('GPT-4o');
  });

  it('getModelById returns undefined for unknown model', () => {
    expect(getModelById('unknown-model-xyz')).toBeUndefined();
  });

  it('no duplicate model IDs', () => {
    const allIds = [...APPROVED_CHAT_MODELS, ...APPROVED_EMBEDDING_MODELS].map((m) => m.id);
    const uniqueIds = new Set(allIds);
    expect(uniqueIds.size).toBe(allIds.length);
  });
});
