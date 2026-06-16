import { useEffect, useRef } from 'react';
import type { ExtensionToWebviewMessage } from '../lib/messageTypes';
import { useChatStore } from '../store/chatStore';
import { useSettingsStore } from '../store/settingsStore';
import { useAgentStore } from '../store/agentStore';

/**
 * useMessageBus — listens for messages from the VS Code extension host.
 * Routes each message type to the correct Zustand store action.
 *
 * Call this once at the App root level.
 */
export function useMessageBus(): void {
  const {
    startAssistantMessage,
    appendChunk,
    completeMessage,
    setMessageError,
    setConversations,
  } = useChatStore();
  const {
    setModels,
    setTokenValidation,
    setIndexingProgress,
    setWorkspaceSummary,
  } = useSettingsStore();

  const {
    startTask,
    setPlan,
    addToolCall,
    updateToolCallStatus,
    addPendingChange,
    incrementReplan,
  } = useAgentStore();

  // Track pending message IDs to avoid duplicate handlers
  const pendingRef = useRef<Map<string, boolean>>(new Map());

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      const msg = event.data as ExtensionToWebviewMessage;

      switch (msg.type) {
        case 'streamChunk': {
          if (!pendingRef.current.get(msg.messageId)) {
            pendingRef.current.set(msg.messageId, true);
            startAssistantMessage(msg.conversationId, msg.messageId);
          }
          appendChunk(msg.conversationId, msg.messageId, msg.delta);
          break;
        }

        case 'streamComplete': {
          completeMessage(msg.conversationId, msg.messageId, msg.usage);
          pendingRef.current.delete(msg.messageId);
          break;
        }

        case 'streamError': {
          if (pendingRef.current.get(msg.messageId ?? '')) {
            setMessageError(msg.conversationId, msg.messageId ?? '', msg.error);
          }
          break;
        }

        case 'modelList':
          setModels(msg.models, msg.selectedModel);
          break;

        case 'tokenValidation':
          setTokenValidation(msg.valid, msg.error);
          break;

        case 'conversationHistory':
          setConversations(msg.conversations);
          break;

        case 'indexingProgress':
          setIndexingProgress({
            phase: msg.phase,
            processed: msg.processed,
            total: msg.total,
          });
          break;

        case 'workspaceSummary':
          setWorkspaceSummary(msg.summary);
          break;

        case 'planGenerated':
          startTask(msg.taskId);
          setPlan(msg.taskId, msg.plan);
          break;

        case 'toolCallProgress':
          if (msg.status === 'started') {
            addToolCall(msg.taskId, { name: msg.toolName, args: msg.args, status: 'started' });
          } else {
            updateToolCallStatus(msg.taskId, msg.toolName, msg.status, msg.result);
          }
          break;

        case 'approvalRequired':
          addPendingChange(msg.taskId, msg.change);
          break;

        case 'changesApplied':
        case 'changesUndone':
          // We don't have the changeId from these events directly except for updating UI state.
          // The backend currently approves one by one. The UI would optimistically remove pending changes,
          // or we can just refetch/wait. For now, we can just clear awaiting changes or let UI do it on click.
          break;

        case 'replanning':
          incrementReplan(msg.taskId);
          break;

        default:
          break;
      }
    };

    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [
    startAssistantMessage,
    appendChunk,
    completeMessage,
    setMessageError,
    setModels,
    setTokenValidation,
    setIndexingProgress,
    setWorkspaceSummary,
  ]);
}
