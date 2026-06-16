import { create } from 'zustand';
import type { Conversation, Message, MessageStatus } from '../lib/messageTypes';

// ─── Chat Store ───────────────────────────────────────────────────────────────

interface ChatState {
  conversations: Record<string, Conversation>;
  activeConversationId: string;
  isStreaming: boolean;
  streamingMessageId: string | null;

  // Actions
  initConversation: (model: string) => string;
  setActiveConversationId: (id: string) => void;
  setConversations: (conversations: Record<string, Conversation> | Conversation[]) => void;
  addUserMessage: (conversationId: string, content: string) => string;
  startAssistantMessage: (conversationId: string, messageId: string) => void;
  appendChunk: (conversationId: string, messageId: string, delta: string) => void;
  completeMessage: (
    conversationId: string,
    messageId: string,
    usage?: { promptTokens: number; completionTokens: number }
  ) => void;
  setMessageError: (conversationId: string, messageId: string, error: string) => void;
  clearConversation: (conversationId: string) => void;
  deleteConversation: (conversationId: string) => void;
  setStreaming: (streaming: boolean) => void;
}

export const useChatStore = create<ChatState>((set) => ({
  conversations: {},
  activeConversationId: 'default',
  isStreaming: false,
  streamingMessageId: null,

  initConversation: (model) => {
    const id = `conv_${Date.now()}`;
    set((state) => ({
      conversations: {
        ...state.conversations,
        [id]: {
          id,
          title: 'New conversation',
          messages: [],
          model,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      },
      activeConversationId: id,
    }));
    return id;
  },

  setActiveConversationId: (id) => set({ activeConversationId: id }),

  setConversations: (conversations) => {
    const conversationsRecord: Record<string, Conversation> = {};
    if (Array.isArray(conversations)) {
      for (const conv of conversations) {
        conversationsRecord[conv.id] = conv;
      }
    } else {
      Object.assign(conversationsRecord, conversations);
    }
    set((state) => {
      let activeId = state.activeConversationId;
      if (!conversationsRecord[activeId]) {
        activeId = Object.keys(conversationsRecord)[0] || 'default';
      }
      return {
        conversations: conversationsRecord,
        activeConversationId: activeId,
      };
    });
  },

  addUserMessage: (conversationId, content) => {
    const messageId = `msg_${Date.now()}_user`;
    const msg: Message = {
      id: messageId,
      role: 'user',
      content,
      status: 'complete',
      timestamp: Date.now(),
    };
    set((state) => {
      const conv = state.conversations[conversationId] ?? {
        id: conversationId,
        title: content.slice(0, 40) || 'Chat',
        messages: [],
        model: 'gpt-4o-mini',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      return {
        conversations: {
          ...state.conversations,
          [conversationId]: {
            ...conv,
            messages: [...conv.messages, msg],
            title: conv.title === 'New conversation' ? content.slice(0, 40) : conv.title,
            updatedAt: Date.now(),
          },
        },
      };
    });
    return messageId;
  },

  startAssistantMessage: (conversationId, messageId) => {
    const msg: Message = {
      id: messageId,
      role: 'assistant',
      content: '',
      status: 'streaming',
      timestamp: Date.now(),
    };
    set((state) => {
      const conv = state.conversations[conversationId] ?? {
        id: conversationId,
        title: 'Chat',
        messages: [],
        model: 'gpt-4o-mini',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      return {
        isStreaming: true,
        streamingMessageId: messageId,
        conversations: {
          ...state.conversations,
          [conversationId]: {
            ...conv,
            messages: [...conv.messages, msg],
            updatedAt: Date.now(),
          },
        },
      };
    });
  },

  appendChunk: (conversationId, messageId, delta) => {
    set((state) => {
      const conv = state.conversations[conversationId];
      if (!conv) return state;
      return {
        conversations: {
          ...state.conversations,
          [conversationId]: {
            ...conv,
            messages: conv.messages.map((m) =>
              m.id === messageId ? { ...m, content: m.content + delta } : m
            ),
          },
        },
      };
    });
  },

  completeMessage: (conversationId, messageId, usage) => {
    set((state) => {
      const conv = state.conversations[conversationId];
      if (!conv) return state;
      return {
        isStreaming: false,
        streamingMessageId: null,
        conversations: {
          ...state.conversations,
          [conversationId]: {
            ...conv,
            messages: conv.messages.map((m) =>
              m.id === messageId ? { ...m, status: 'complete' as MessageStatus, usage } : m
            ),
          },
        },
      };
    });
  },

  setMessageError: (conversationId, messageId, error) => {
    set((state) => {
      const conv = state.conversations[conversationId];
      if (!conv) return state;
      return {
        isStreaming: false,
        streamingMessageId: null,
        conversations: {
          ...state.conversations,
          [conversationId]: {
            ...conv,
            messages: conv.messages.map((m) =>
              m.id === messageId ? { ...m, status: 'error' as MessageStatus, error } : m
            ),
          },
        },
      };
    });
  },

  clearConversation: (conversationId) => {
    set((state) => {
      const conv = state.conversations[conversationId];
      if (!conv) return state;
      return {
        conversations: {
          ...state.conversations,
          [conversationId]: {
            ...conv,
            messages: [],
            updatedAt: Date.now(),
          },
        },
      };
    });
  },

  deleteConversation: (conversationId) => {
    set((state) => {
      const nextConversations = { ...state.conversations };
      delete nextConversations[conversationId];

      let activeId = state.activeConversationId;
      if (activeId === conversationId) {
        activeId = Object.keys(nextConversations)[0] || 'default';
      }

      return {
        conversations: nextConversations,
        activeConversationId: activeId,
      };
    });
  },

  setStreaming: (streaming) => set({ isStreaming: streaming }),
}));

