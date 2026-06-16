import { describe, it, expect, beforeEach } from 'vitest';
import { ChatHistory } from '../../../src/chat/ChatHistory';
import type * as vscode from 'vscode';

describe('ChatHistory', () => {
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
  });

  it('should create and retrieve conversations', () => {
    const history = new ChatHistory(mockStorage);
    const conv = history.createConversation('test-id', 'gpt-4o-mini', 'My Title');
    expect(conv.id).toBe('test-id');
    expect(conv.model).toBe('gpt-4o-mini');
    expect(conv.title).toBe('My Title');

    const retrieved = history.getConversation('test-id');
    expect(retrieved).toBeDefined();
    expect(retrieved?.title).toBe('My Title');
  });

  it('should add and update messages', () => {
    const history = new ChatHistory(mockStorage);
    history.createConversation('test-id', 'gpt-4o-mini');
    
    history.addMessage('test-id', {
      id: 'msg-1',
      role: 'user',
      content: 'hello',
      status: 'complete',
      timestamp: Date.now()
    });

    const conv = history.getConversation('test-id');
    expect(conv?.messages.length).toBe(1);
    expect(conv?.messages[0].content).toBe('hello');
    expect(conv?.title).toBe('hello');

    history.updateMessage('test-id', 'msg-1', { content: 'updated hello' });
    expect(history.getConversation('test-id')?.messages[0].content).toBe('updated hello');
  });

  it('should delete a conversation', () => {
    const history = new ChatHistory(mockStorage);
    history.createConversation('test-id', 'gpt-4o-mini');
    expect(history.getConversation('test-id')).toBeDefined();
    
    history.deleteConversation('test-id');
    expect(history.getConversation('test-id')).toBeUndefined();
  });

  it('should clear all history', () => {
    const history = new ChatHistory(mockStorage);
    history.createConversation('test-id-1', 'gpt-4o-mini');
    history.createConversation('test-id-2', 'gpt-4o-mini');
    
    expect(history.getConversations().length).toBe(2);
    history.clear();
    expect(history.getConversations().length).toBe(0);
  });
});
