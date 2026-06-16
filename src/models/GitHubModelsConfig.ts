/**
 * GitHubModelsConfig — centralized endpoint management.
 *
 * IMPORTANT: This is the ONLY place in the entire codebase where API URLs live.
 * Never hardcode GitHub Models URLs anywhere else. Always use this config object.
 * When GitHub migrates endpoints, change this file only.
 */

export interface GitHubModelsEndpoints {
  readonly baseUrl: string;
  readonly chatCompletionsPath: string;
  readonly embeddingsPath: string;
  readonly timeout: number;
  readonly maxRetries: number;
}

export class GitHubModelsConfig implements GitHubModelsEndpoints {
  // ★ Single source of truth — do NOT reference these strings anywhere else
  readonly baseUrl = 'https://models.inference.ai.azure.com';
  readonly chatCompletionsPath = '/chat/completions';
  readonly embeddingsPath = '/embeddings';
  readonly timeout = 30_000;        // 30s default
  readonly maxRetries = 3;

  /** Fully-qualified URL for chat completions */
  get chatUrl(): string {
    return `${this.baseUrl}${this.chatCompletionsPath}`;
  }

  /** Fully-qualified URL for embeddings */
  get embeddingsUrl(): string {
    return `${this.baseUrl}${this.embeddingsPath}`;
  }

  /**
   * Create a derived config with overridden fields.
   * Used in tests or future provider variants — NEVER for user-configurable URLs.
   */
  withOverride(partial: Partial<GitHubModelsEndpoints>): GitHubModelsConfig {
    return Object.assign(Object.create(GitHubModelsConfig.prototype), this, partial) as GitHubModelsConfig;
  }

  /**
   * Build a validated request URL. Throws if the resolved URL escapes the base.
   */
  buildUrl(path: string): string {
    const url = new URL(path, this.baseUrl);
    if (!url.href.startsWith(this.baseUrl)) {
      throw new Error(`Security: URL ${url.href} escapes the approved base URL`);
    }
    return url.href;
  }
}

/** Singleton default config — import this everywhere instead of instantiating */
export const DEFAULT_GITHUB_MODELS_CONFIG = new GitHubModelsConfig();
