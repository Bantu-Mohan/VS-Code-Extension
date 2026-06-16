import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ChatSession } from '../../../src/chat/ChatSession';
import { ChatHistory } from '../../../src/chat/ChatHistory';
import type { IModelProvider } from '../../../src/models/IModelProvider';
import type * as vscode from 'vscode';

describe('ChatSession', () => {
  let mockHistory: ChatHistory;
  let mockProvider: IModelProvider;
  let mockStorage: vscode.Memento;
  let store: Record<string, any>;

  beforeEach(() => {
    store = {};
    mockStorage = {
      get: (key: string) => store[key],
      update: (key: string, value: any) => {
        store[key] = value;
        return Promise.resolve();
      },
      keys: () => Object.keys(store),
    } as any;
    mockHistory = new ChatHistory(mockStorage);

    mockProvider = {
      providerId: 'test-provider',
      validateCredentials: vi.fn(),
      listModels: vi.fn(),
      streamCompletion: vi.fn(async (request, onChunk, signal) => {
        onChunk({ delta: 'Hello', done: false });
        onChunk({ delta: ' world', done: false });
        onChunk({
          delta: '',
          done: true,
          usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
        });
      }),
    } as any;
  });

  it('should run streamCompletion, save history, and invoke callbacks', async () => {
    const session = new ChatSession('conv-1', mockProvider, mockHistory);

    const onChunk = vi.fn();
    const onComplete = vi.fn();
    const onError = vi.fn();

    vi.useFakeTimers();

    const askPromise = session.ask('ping', 'gpt-4o-mini', {
      systemPrompt: 'You are helpful.',
      onChunk,
      onComplete,
      onError,
    });

    vi.advanceTimersByTime(50);
    await askPromise;

    expect(mockProvider.streamCompletion).toHaveBeenCalled();
    expect(onChunk).toHaveBeenCalledWith('Hello world', expect.any(String));
    expect(onComplete).toHaveBeenCalledWith(
      { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
      expect.any(String)
    );

    const conv = mockHistory.getConversation('conv-1');
    expect(conv).toBeDefined();
    expect(conv?.messages.length).toBe(2);
    expect(conv?.messages[0].role).toBe('user');
    expect(conv?.messages[0].content).toBe('ping');
    expect(conv?.messages[1].role).toBe('assistant');
    expect(conv?.messages[1].content).toBe('Hello world');
    expect(conv?.messages[1].status).toBe('complete');

    vi.useRealTimers();
  });

  it('should support stop / abort', async () => {
    const session = new ChatSession('conv-1', mockProvider, mockHistory);

    const onChunk = vi.fn();
    const onComplete = vi.fn();
    const onError = vi.fn();

    let aborted = false;
    mockProvider.streamCompletion = vi.fn(async (request, onChunk, signal) => {
      signal.addEventListener('abort', () => {
        aborted = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
    });

    const askPromise = session.ask('ping', 'gpt-4o-mini', {
      systemPrompt: 'You are helpful.',
      onChunk,
      onComplete,
      onError,
    });

    session.stop();
    await askPromise;

    expect(aborted).toBe(true);
  });
});
