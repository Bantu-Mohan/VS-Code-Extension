import * as vscode from 'vscode';
import type { ChatViewProvider } from '../providers/ChatViewProvider';
import type { SecretStore } from '../../storage/SecretStore';
import type { IModelProvider } from '../../models/IModelProvider';
import type { ToolRegistry } from '../../tools/ToolRegistry';
import { APPROVED_CHAT_MODELS } from '../../models/ModelRegistry';
import { Logger } from '../../utils/logger';

const logger = Logger.getInstance();

// ─── Chat Commands ────────────────────────────────────────────────────────────

export function registerChatCommands(
  chatProvider: ChatViewProvider,
  secretStore: SecretStore,
  modelProvider: IModelProvider
): vscode.Disposable[] {
  return [
    // Open the chat panel
    vscode.commands.registerCommand('cortex.openChat', () => {
      void vscode.commands.executeCommand('cortex.chatView.focus');
    }),

    // New conversation
    vscode.commands.registerCommand('cortex.newConversation', () => {
      chatProvider.dispatchWebviewMessage({ type: 'clearHistory' });
    }),

    // Set / update GitHub PAT
    vscode.commands.registerCommand('cortex.setToken', async () => {
      const token = await vscode.window.showInputBox({
        title: 'Set GitHub Personal Access Token',
        prompt:
          'Enter your GitHub PAT (ghp_... or github_pat_...). ' +
          'Stored securely in OS keychain. Never logged.',
        password: true,
        placeHolder: 'ghp_xxxxxxxxxxxxxxxxxxxx',
        ignoreFocusOut: true,
        validateInput: (val) => {
          if (!val || val.trim().length === 0) return 'PAT cannot be empty';
          if (!val.startsWith('ghp_') && !val.startsWith('github_pat_')) {
            return 'Invalid format. GitHub PATs start with "ghp_" or "github_pat_"';
          }
          return null;
        },
      });

      if (!token) return;

      try {
        await secretStore.setPAT(token);
        const result = await modelProvider.validateCredentials();
        if (result.valid) {
          void vscode.window.showInformationMessage(
            '✅ GitHub PAT saved and validated successfully!'
          );
        } else {
          void vscode.window.showWarningMessage(
            `⚠️ PAT saved but validation failed: ${result.error ?? 'Unknown error'}`
          );
        }
        chatProvider.notifyTokenChanged();
      } catch (error) {
        void vscode.window.showErrorMessage(
          `Failed to save PAT: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }),

    // Select model via QuickPick
    vscode.commands.registerCommand('cortex.selectModel', async () => {
      const items = APPROVED_CHAT_MODELS.map((m) => ({
        label: m.name,
        description: m.vendor,
        detail: `Context: ${(m.contextWindow / 1000).toFixed(0)}K tokens${m.supportsTools ? ' · Tool calls ✓' : ''}${m.supportsVision ? ' · Vision ✓' : ''}`,
        modelId: m.id,
      }));

      const selected = await vscode.window.showQuickPick(items, {
        title: 'Cortex AI — Select Model',
        placeHolder: 'Choose a GitHub Models model',
        matchOnDescription: true,
        matchOnDetail: true,
      });

      if (selected) {
        chatProvider.dispatchWebviewMessage({ type: 'selectModel', modelId: selected.modelId });
      }
    }),

    // Re-index workspace
    vscode.commands.registerCommand('cortex.indexWorkspace', () => {
      void vscode.window.showInformationMessage(
        'Workspace indexing will be available in Milestone 3.'
      );
    }),
  ];
}

// ─── Code Commands ────────────────────────────────────────────────────────────

export function registerCodeCommands(chatProvider: ChatViewProvider): vscode.Disposable[] {
  const makeCodeCommand = (commandId: string, slashCommand: string) =>
    vscode.commands.registerCommand(commandId, () => {
      const editor = vscode.window.activeTextEditor;
      const selection = editor?.selection;
      const selectedText = selection ? editor?.document.getText(selection) : '';
      const fileName = editor?.document.fileName
        ? vscode.workspace.asRelativePath(editor.document.fileName)
        : '';

      // Focus chat and pre-fill with slash command
      void vscode.commands.executeCommand('cortex.chatView.focus');

      // Small delay to ensure webview is focused before sending
      setTimeout(() => {
        chatProvider.dispatchWebviewMessage({
          type: 'sendMessage',
          text: `${slashCommand} ${selectedText ? `\n\`\`\`\n${selectedText}\n\`\`\`` : ''}`,
          contextRefs: fileName ? [{ type: 'file', value: fileName }] : [],
          slashCommand: slashCommand.replace('/', '') as never,
          conversationId: `cmd_${Date.now()}`,
        });
      }, 300);
    });

  return [
    makeCodeCommand('cortex.explainCode', '/explain'),
    makeCodeCommand('cortex.refactorCode', '/refactor'),
    makeCodeCommand('cortex.fixBug', '/fix'),
    makeCodeCommand('cortex.generateTests', '/tests'),
    makeCodeCommand('cortex.generateDocs', '/doc'),

    vscode.commands.registerCommand('cortex.generateCommit', () => {
      void vscode.commands.executeCommand('cortex.chatView.focus');
      setTimeout(() => {
        chatProvider.dispatchWebviewMessage({
          type: 'sendMessage',
          text: '/commit',
          contextRefs: [{ type: 'git', value: '' }],
          slashCommand: 'commit',
          conversationId: `cmd_${Date.now()}`,
        });
      }, 300);
    }),
  ];
}

// ─── Agent Commands ───────────────────────────────────────────────────────────

export function registerAgentCommands(
  chatProvider: ChatViewProvider,
  toolRegistry: ToolRegistry
): vscode.Disposable[] {
  return [
    vscode.commands.registerCommand('cortex.runAgent', async () => {
      const goal = await vscode.window.showInputBox({
        title: 'Cortex Agent',
        prompt: 'What should the agent do? Describe the task clearly.',
        placeHolder: 'e.g. Add input validation to the auth module and generate unit tests',
        ignoreFocusOut: true,
      });

      if (!goal) return;

      void vscode.commands.executeCommand('cortex.chatView.focus');
      logger.info(`[AgentCommands] Starting agent task: ${goal}`);

      chatProvider.runAgent(goal);
    }),

    vscode.commands.registerCommand('cortex.applyChanges', () => {
      chatProvider.dispatchWebviewMessage({ type: 'approveAllChanges', taskId: 'current' } as any);
    }),

    vscode.commands.registerCommand('cortex.undoChanges', () => {
      chatProvider.dispatchWebviewMessage({ type: 'undoChanges', taskId: 'current' } as any);
    }),

    vscode.commands.registerCommand('cortex.showDiff', async () => {
      // TODO Milestone 8: DiffService integration
      void vscode.window.showInformationMessage('Diff preview will be available in Milestone 8.');
    }),
  ];
}
