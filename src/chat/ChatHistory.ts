import * as vscode from 'vscode';
import type { Conversation, Message } from '../types/chat';
import type { ConversationSummary } from '../types/events';

/**
 * ChatHistory manages the persistence of conversations in the VS Code memento storage.
 */
export class ChatHistory {
  private static readonly STORAGE_KEY = 'cortex.conversations';
  private conversations: Map<string, Conversation> = new Map();
  private readonly storage: vscode.Memento;

  constructor(storage: vscode.Memento) {
    this.storage = storage;
    this.loadFromStorage();
  }

  private loadFromStorage(): void {
    try {
      const data = this.storage.get<string>(ChatHistory.STORAGE_KEY);
      if (data) {
        const parsed = JSON.parse(data) as Conversation[];
        if (Array.isArray(parsed)) {
          for (const conv of parsed) {
            this.conversations.set(conv.id, conv);
          }
        }
      }
    } catch (error) {
      // Ignore or fallback
    }
  }

  private saveToStorage(): void {
    try {
      const list = Array.from(this.conversations.values());
      void this.storage.update(ChatHistory.STORAGE_KEY, JSON.stringify(list));
    } catch (error) {
      // Ignore or fallback
    }
  }

  getConversations(): Conversation[] {
    return Array.from(this.conversations.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  getConversation(id: string): Conversation | undefined {
    return this.conversations.get(id);
  }

  createConversation(id: string, model: string, title?: string): Conversation {
    const conv: Conversation = {
      id,
      title: title || 'New conversation',
      messages: [],
      model,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.conversations.set(id, conv);
    this.saveToStorage();
    return conv;
  }

  addMessage(conversationId: string, message: Message): void {
    const conv = this.conversations.get(conversationId);
    if (conv) {
      conv.messages.push(message);
      conv.updatedAt = Date.now();
      // Update title based on the first user message if it's the default title
      if (conv.title === 'New conversation' && message.role === 'user') {
        conv.title = message.content.slice(0, 40) || 'New conversation';
      }
      this.saveToStorage();
    }
  }

  updateMessage(conversationId: string, messageId: string, updates: Partial<Message>): void {
    const conv = this.conversations.get(conversationId);
    if (conv) {
      conv.messages = conv.messages.map((msg) =>
        msg.id === messageId ? { ...msg, ...updates } : msg
      );
      conv.updatedAt = Date.now();
      this.saveToStorage();
    }
  }

  deleteConversation(id: string): void {
    this.conversations.delete(id);
    this.saveToStorage();
  }

  clear(): void {
    this.conversations.clear();
    this.saveToStorage();
  }

  getHistorySummary(): ConversationSummary[] {
    return Array.from(this.conversations.values())
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((conv) => ({
        id: conv.id,
        title: conv.title,
        messageCount: conv.messages.length,
        lastUpdated: new Date(conv.updatedAt).toISOString(),
      }));
  }
}
