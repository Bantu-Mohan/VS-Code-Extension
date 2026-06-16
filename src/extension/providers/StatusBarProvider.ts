import * as vscode from 'vscode';
import type { SecretStore } from '../../storage/SecretStore';
import type { RateLimitHandler } from '../../models/RateLimitHandler';
import { Logger } from '../../utils/logger';

const logger = Logger.getInstance();

/**
 * StatusBarProvider — shows current model and PAT status in the VS Code status bar.
 */
export class StatusBarProvider implements vscode.Disposable {
  private readonly statusItem: vscode.StatusBarItem;
  private readonly context: vscode.ExtensionContext;
  private readonly secretStore: SecretStore;
  private readonly rateLimitHandler: RateLimitHandler;

  constructor(
    context: vscode.ExtensionContext,
    secretStore: SecretStore,
    rateLimitHandler: RateLimitHandler
  ) {
    this.context = context;
    this.secretStore = secretStore;
    this.rateLimitHandler = rateLimitHandler;

    this.statusItem = vscode.window.createStatusBarItem(
      'cortex.status',
      vscode.StatusBarAlignment.Right,
      100
    );
    this.statusItem.command = 'cortex.selectModel';
    this.statusItem.show();

    void this.refresh();
  }

  async refresh(): Promise<void> {
    const hasPAT = await this.secretStore.hasPAT();
    const selectedModel = this.context.globalState.get<string>('cortex.selectedModel') ?? 'gpt-4o';
    const shortModel = selectedModel.split('-').slice(0, 2).join('-');

    if (!hasPAT) {
      this.statusItem.text = '$(key) Cortex: Set PAT';
      this.statusItem.tooltip = 'Click to set your GitHub PAT';
      this.statusItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
      this.statusItem.command = 'cortex.setToken';
    } else {
      const rateInfo = this.rateLimitHandler.rateLimitInfo;
      const rateStr = rateInfo ? ` (${rateInfo.remaining} req left)` : '';
      this.statusItem.text = `$(robot) Cortex: ${shortModel}${rateStr}`;
      this.statusItem.tooltip = `Active model: ${selectedModel}\nClick to change model`;
      this.statusItem.backgroundColor = undefined;
      this.statusItem.command = 'cortex.selectModel';
    }
  }

  dispose(): void {
    this.statusItem.dispose();
  }
}
