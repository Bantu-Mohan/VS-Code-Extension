import type * as vscode from 'vscode';

const PAT_SECRET_KEY = 'cortex.github.pat';

/**
 * SecretStore — secure PAT storage using VS Code SecretStorage (OS keychain).
 *
 * The PAT is NEVER:
 * - Written to disk by this module
 * - Logged to OutputChannel
 * - Sent to the Webview
 * - Stored in globalState or workspaceState
 *
 * It lives exclusively in the OS keychain and is retrieved at call time.
 */
export class SecretStore {
  private readonly secrets: vscode.SecretStorage;

  constructor(secrets: vscode.SecretStorage) {
    this.secrets = secrets;
  }

  /** Retrieve the stored GitHub PAT. Returns undefined if not set. */
  async getPAT(): Promise<string | undefined> {
    return this.secrets.get(PAT_SECRET_KEY);
  }

  /** Store a new GitHub PAT securely in the OS keychain. */
  async setPAT(token: string): Promise<void> {
    if (!token || token.trim().length === 0) {
      throw new Error('PAT cannot be empty');
    }
    // Basic format validation (GitHub PATs start with ghp_ or github_pat_)
    if (!this.isValidPATFormat(token.trim())) {
      throw new Error(
        'Invalid PAT format. GitHub PATs start with "ghp_" or "github_pat_". ' +
          'Please check your token.'
      );
    }
    await this.secrets.store(PAT_SECRET_KEY, token.trim());
  }

  /** Remove the stored PAT from the OS keychain. */
  async deletePAT(): Promise<void> {
    await this.secrets.delete(PAT_SECRET_KEY);
  }

  /** Check whether a PAT is currently stored (without retrieving it). */
  async hasPAT(): Promise<boolean> {
    const pat = await this.secrets.get(PAT_SECRET_KEY);
    return pat !== undefined && pat.length > 0;
  }

  /** Listen for external changes to the secret (e.g., cleared from settings). */
  onDidChange(listener: (e: vscode.SecretStorageChangeEvent) => void): vscode.Disposable {
    return this.secrets.onDidChange(listener);
  }

  private isValidPATFormat(token: string): boolean {
    // Classic PAT: ghp_xxxx (40 chars after prefix)
    // Fine-grained PAT: github_pat_xxxx
    return token.startsWith('ghp_') || token.startsWith('github_pat_');
  }
}
