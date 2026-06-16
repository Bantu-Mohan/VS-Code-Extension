import React, { useRef, useEffect, useState } from 'react';
import { useChatStore } from '../../store/chatStore';
import { useSettingsStore } from '../../store/settingsStore';
import { useVSCodeAPI } from '../../hooks/useVSCodeAPI';
import { AgentTaskView } from '../agent/AgentTaskView';
import { MarkdownRenderer } from './MarkdownRenderer';
import type { Message, WorkspaceSummaryData } from '../../lib/messageTypes';

/**
 * ChatContainer — the main chat shell.
 * Hosts the message list, input area, history sliding panel, and action buttons.
 */
export function ChatContainer(): React.ReactElement {
  const { postMessage } = useVSCodeAPI();
  const [inputValue, setInputValue] = useState('');
  const [showSlashMenu, setShowSlashMenu] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showModelMenu, setShowModelMenu] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);

  const activeConversationId = useChatStore((s) => s.activeConversationId);
  const conversations = useChatStore((s) => s.conversations);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const addUserMessage = useChatStore((s) => s.addUserMessage);
  const setActiveConversationId = useChatStore((s) => s.setActiveConversationId);
  const initConversation = useChatStore((s) => s.initConversation);

  const { tokenValid, tokenError, selectedModel, models, indexingProgress, workspaceSummary } = useSettingsStore((s) => ({
    tokenValid: s.tokenValid,
    tokenError: s.tokenError,
    selectedModel: s.selectedModel,
    models: s.models,
    indexingProgress: s.indexingProgress,
    workspaceSummary: s.workspaceSummary,
  }));

  const conversation = conversations[activeConversationId] ?? {
    id: activeConversationId,
    title: 'New conversation',
    messages: [],
    model: selectedModel,
  };

  // Find the last assistant message in the conversation (for showing Regenerate button)
  const assistantMessages = conversation.messages.filter((m) => m.role === 'assistant');
  const lastAssistantMsgId = assistantMessages[assistantMessages.length - 1]?.id;

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conversation.messages.length, isStreaming]);

  // Force scrollability via JS - this is a fallback for VS Code webview environments
  // where CSS overflow alone may not intercept trackpad/wheel events
  useEffect(() => {
    const el = messagesContainerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent): void => {
      const atTop = el.scrollTop === 0 && e.deltaY < 0;
      const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight && e.deltaY > 0;
      // Only prevent default (and handle ourselves) if the container can scroll
      if (!atTop && !atBottom) {
        e.preventDefault();
        el.scrollTop += e.deltaY;
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Explicitly compute and set the messages container height using JS
  // This is the most reliable approach for VS Code webviews where CSS height
  // calculations can fail due to iframe/document height expansion
  useEffect(() => {
    const updateMessagesHeight = (): void => {
      const container = messagesContainerRef.current;
      const header = document.querySelector<HTMLElement>('.chat-header');
      const inputArea = document.querySelector<HTMLElement>('.input-area');
      if (!container || !header || !inputArea) return;

      const totalHeight = window.innerHeight;
      const headerH = header.getBoundingClientRect().height;
      const inputH = inputArea.getBoundingClientRect().height;
      const availableH = totalHeight - headerH - inputH;

      container.style.height = `${availableH}px`;
      container.style.maxHeight = `${availableH}px`;
      container.style.overflowY = 'scroll';
    };

    // Run on mount and on every resize
    updateMessagesHeight();
    window.addEventListener('resize', updateMessagesHeight);
    return () => window.removeEventListener('resize', updateMessagesHeight);
  }, []);

  // Request initial state from extension on mount
  useEffect(() => {
    postMessage({ type: 'requestConversationHistory' });
    postMessage({ type: 'requestWorkspaceSummary' });
  }, [postMessage]);

  const handleSend = (): void => {
    const text = inputValue.trim();
    if (!text || isStreaming) return;

    // Resolve or initialize active conversation if it is the default placeholder
    let targetConvId = activeConversationId;
    if (targetConvId === 'default') {
      targetConvId = initConversation(selectedModel);
    }

    addUserMessage(targetConvId, text);
    postMessage({
      type: 'sendMessage',
      text,
      contextRefs: [],
      conversationId: targetConvId,
    });
    setInputValue('');
    setShowSlashMenu(false);
  };

  const handleStop = (): void => {
    postMessage({ type: 'stopGeneration', conversationId: activeConversationId });
  };

  const handleRegenerate = (): void => {
    if (isStreaming) return;
    postMessage({ type: 'regenerate', conversationId: activeConversationId });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
    if (e.key === 'Escape') {
      setShowSlashMenu(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>): void => {
    const val = e.target.value;
    setInputValue(val);
    setShowSlashMenu(val.startsWith('/') && val.length >= 1);
  };

  const handleSelectModel = (modelId: string): void => {
    postMessage({ type: 'selectModel', modelId });
    setShowModelMenu(false);
  };

  const handleNewChat = (): void => {
    const newId = initConversation(selectedModel);
    setActiveConversationId(newId);
    setShowHistory(false);
  };

  const handleDeleteConversation = (id: string, e: React.MouseEvent): void => {
    e.stopPropagation();
    postMessage({ type: 'deleteConversation', conversationId: id });
  };

  const selectedModelInfo = models.find((m) => m.id === selectedModel);

  return (
    <div className="chat-container">
      {/* Header */}
      <div className="chat-header">
        <button
          className="history-toggle-btn"
          onClick={() => setShowHistory(!showHistory)}
          title="Toggle Chat History"
        >
          ☰
        </button>

        <div className="chat-header-title">
          <span className="chat-header-icon">⬡</span>
          <span>Cortex AI</span>
        </div>
        
        {/* Placeholder for right-side alignment if needed */}
        <div style={{ width: 24 }}></div>
      </div>

      {/* Sliding History Sidebar */}
      {showHistory && (
        <div className="history-sidebar-overlay" onClick={() => setShowHistory(false)}>
          <div className="history-sidebar" onClick={(e) => e.stopPropagation()}>
            <div className="history-sidebar-header">
              <h3>Chat History</h3>
              <button className="new-chat-btn" onClick={handleNewChat} title="New Chat">
                ＋ New Chat
              </button>
            </div>
            <div className="history-sidebar-list">
              {Object.values(conversations).length === 0 ? (
                <div className="history-empty">No past conversations</div>
              ) : (
                Object.values(conversations)
                  .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
                  .map((conv) => (
                    <div
                      key={conv.id}
                      className={`history-item ${conv.id === activeConversationId ? 'active' : ''}`}
                      onClick={() => {
                        setActiveConversationId(conv.id);
                        setShowHistory(false);
                      }}
                    >
                      <div className="history-item-title" title={conv.title}>
                        {conv.title}
                      </div>
                      <button
                        className="history-item-delete"
                        onClick={(e) => handleDeleteConversation(conv.id, e)}
                        title="Delete Conversation"
                      >
                        🗑️
                      </button>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Token Warning */}
      {!tokenValid && (
        <div className="token-warning">
          <span>⚠️ {tokenError ?? 'Set your GitHub PAT to start chatting'}</span>
          <button
            className="token-warning-btn"
            onClick={() => postMessage({ type: 'setToken', token: '' })}
          >
            Set PAT
          </button>
        </div>
      )}

      {/* Indexing Progress */}
      {indexingProgress && indexingProgress.phase !== 'complete' && indexingProgress.phase !== 'idle' && (
        <div className="indexing-banner">
          <div className="indexing-banner-header">
            <span className="indexing-banner-icon">⚙️</span>
            <span className="indexing-banner-text">
              Indexing Workspace ({indexingProgress.phase}): {indexingProgress.processed} / {indexingProgress.total} files
            </span>
          </div>
          <div className="indexing-banner-progress-bar">
            <div
              className="indexing-banner-progress-fill"
              style={{
                width: `${
                  indexingProgress.total > 0
                    ? Math.min(100, Math.round((indexingProgress.processed / indexingProgress.total) * 100))
                    : 0
                }%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Messages */}
      <div ref={messagesContainerRef} className="messages-container">
        {conversation.messages.length === 0 ? (
          <WelcomeScreen workspaceSummary={workspaceSummary} />
        ) : (
          conversation.messages.map((msg) => (
            <MessageBubble
              key={msg.id}
              message={msg}
              isLastAssistant={msg.id === lastAssistantMsgId}
              onRegenerate={handleRegenerate}
            />
          ))
        )}
        <AgentTaskView />
        <div ref={messagesEndRef} />
      </div>

      {/* Input Area */}
      <div className="input-area">
        {showSlashMenu && (
          <SlashMenu
            input={inputValue}
            onSelect={(cmd) => {
              setInputValue(`/${cmd} `);
              setShowSlashMenu(false);
              inputRef.current?.focus();
            }}
          />
        )}

        <div className="input-wrapper gemini-style">
          <textarea
            ref={inputRef}
            className="chat-input gemini-textarea"
            value={inputValue}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            placeholder={
              tokenValid
                ? 'Ask Cortex AI...'
                : 'Set your GitHub PAT to start...'
            }
            disabled={!tokenValid}
            rows={2}
          />
          <div className="gemini-input-footer">
            <div className="gemini-left-actions">
              <button className="gemini-icon-btn" title="Upload">＋</button>
              <div className="gemini-model-selector-container">
                <button 
                  className="gemini-model-btn"
                  onClick={() => setShowModelMenu(!showModelMenu)}
                >
                  {selectedModelInfo?.name ?? selectedModel} ⌃
                </button>
                {showModelMenu && (
                  <div className="gemini-model-dropdown">
                    {models.map((model) => (
                      <button
                        key={model.id}
                        className={`model-dropdown-item ${model.id === selectedModel ? 'active' : ''}`}
                        onClick={() => handleSelectModel(model.id)}
                      >
                        <span className="model-dropdown-item-name">{model.name}</span>
                        <span className="model-dropdown-item-vendor">{model.vendor}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            
            <div className="gemini-right-actions">
              <button className="gemini-icon-btn" title="Voice Input">🎤</button>
              {isStreaming ? (
                <button className="gemini-send-btn gemini-stop" onClick={handleStop} title="Stop generation">
                  ⏹
                </button>
              ) : (
                <button
                  className="gemini-send-btn"
                  onClick={handleSend}
                  disabled={!inputValue.trim() || !tokenValid}
                  title="Send message (Enter)"
                >
                  →
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Message Bubble ───────────────────────────────────────────────────────────

interface MessageBubbleProps {
  message: Message;
  isLastAssistant: boolean;
  onRegenerate: () => void;
}

function MessageBubble({
  message,
  isLastAssistant,
  onRegenerate,
}: MessageBubbleProps): React.ReactElement {
  const [copied, setCopied] = useState(false);

  const copyAll = async (): Promise<void> => {
    await navigator.clipboard.writeText(message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (message.role === 'user') {
    return (
      <div className="message message--user animate-fade-in">
        <div className="message-content message-content--user">{message.content}</div>
      </div>
    );
  }

  return (
    <div className="message message--assistant animate-fade-in">
      <div className="message-avatar">⬡</div>
      <div className="message-body">
        {message.status === 'error' ? (
          <div className="message-error">
            <span>⚠️ {message.error}</span>
          </div>
        ) : (
          <MarkdownRenderer
            content={message.content || (message.status === 'streaming' ? '▋' : '')}
          />
        )}
        {message.status === 'complete' && message.content && (
          <div className="message-actions">
            <button className="action-btn" onClick={() => void copyAll()} title="Copy response">
              {copied ? '✓ Copied' : '⎘ Copy'}
            </button>
            {isLastAssistant && (
              <button className="action-btn" onClick={onRegenerate} title="Regenerate response">
                🔄 Regenerate
              </button>
            )}
          </div>
        )}
        {message.status === 'streaming' && (
          <div className="streaming-indicator">
            <span className="dot" />
            <span className="dot" />
            <span className="dot" />
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Slash Menu ───────────────────────────────────────────────────────────────

const SLASH_DEFS = [
  { type: 'explain', label: '/explain', description: 'Explain the selected code' },
  { type: 'fix', label: '/fix', description: 'Fix bugs in selected code' },
  { type: 'tests', label: '/tests', description: 'Generate unit tests' },
  { type: 'refactor', label: '/refactor', description: 'Refactor for clarity' },
  { type: 'doc', label: '/doc', description: 'Generate documentation' },
  { type: 'commit', label: '/commit', description: 'Generate commit message' },
];

function SlashMenu({
  input,
  onSelect,
}: {
  input: string;
  onSelect: (cmd: string) => void;
}): React.ReactElement {
  const partial = input.slice(1).toLowerCase();
  const matches = SLASH_DEFS.filter((d) => d.type.startsWith(partial));

  if (matches.length === 0) return <></>;

  return (
    <div className="slash-menu">
      {matches.map((def) => (
        <button
          key={def.type}
          className="slash-menu-item"
          onClick={() => onSelect(def.type)}
        >
          <span className="slash-menu-label">{def.label}</span>
          <span className="slash-menu-desc">{def.description}</span>
        </button>
      ))}
    </div>
  );
}

// ─── Welcome Screen ───────────────────────────────────────────────────────────

function WelcomeScreen({ workspaceSummary }: { workspaceSummary: WorkspaceSummaryData | null }): React.ReactElement {
  return (
    <div className="welcome-screen">
      <div className="welcome-icon">⬡</div>
      <h2 className="welcome-title">Cortex AI</h2>
      <p className="welcome-subtitle">GitHub Models–powered assistant for your workspace</p>

      {workspaceSummary && workspaceSummary.isIndexed && (
        <div className="welcome-summary">
          <div>📁 {workspaceSummary.rootPath.split(/[/\\]/).pop() || workspaceSummary.rootPath}</div>
          <div>📄 {workspaceSummary.fileCount} files indexed</div>
          {workspaceSummary.languages && workspaceSummary.languages.length > 0 && (
            <div>🔠 {workspaceSummary.languages.slice(0, 3).join(', ')}</div>
          )}
          {workspaceSummary.mainFramework && (
            <div>⚡ {workspaceSummary.mainFramework}</div>
          )}
        </div>
      )}

      <div className="welcome-hints">
        <div className="welcome-hint">
          <code>/explain</code> Explain code
        </div>
        <div className="welcome-hint">
          <code>/fix</code> Fix bugs
        </div>
        <div className="welcome-hint">
          <code>/tests</code> Generate tests
        </div>
        <div className="welcome-hint">
          <code>/refactor</code> Refactor code
        </div>
        <div className="welcome-hint">
          <code>#file</code> Reference a file
        </div>
        <div className="welcome-hint">
          <code>@workspace</code> Include workspace context
        </div>
      </div>
    </div>
  );
}
