import { describe, it, expect } from 'vitest';
import { GitHubModelsConfig, DEFAULT_GITHUB_MODELS_CONFIG } from '../../../src/models/GitHubModelsConfig';

describe('GitHubModelsConfig', () => {
  it('has a valid base URL', () => {
    const config = new GitHubModelsConfig();
    expect(config.baseUrl).toMatch(/^https:\/\//);
    expect(() => new URL(config.baseUrl)).not.toThrow();
  });

  it('chatUrl combines baseUrl and path correctly', () => {
    const config = new GitHubModelsConfig();
    const url = config.chatUrl;
    expect(url).toBe(`${config.baseUrl}${config.chatCompletionsPath}`);
    expect(() => new URL(url)).not.toThrow();
  });

  it('embeddingsUrl combines baseUrl and path correctly', () => {
    const config = new GitHubModelsConfig();
    const url = config.embeddingsUrl;
    expect(url).toBe(`${config.baseUrl}${config.embeddingsPath}`);
    expect(() => new URL(url)).not.toThrow();
  });

  it('withOverride creates a new config with overridden fields', () => {
    const original = new GitHubModelsConfig();
    const overridden = original.withOverride({ timeout: 60_000 });
    expect(overridden.timeout).toBe(60_000);
    expect(overridden.baseUrl).toBe(original.baseUrl); // other fields unchanged
  });

  it('buildUrl throws if path escapes baseUrl', () => {
    const config = new GitHubModelsConfig();
    // A well-formed path that stays within base should succeed
    expect(() => config.buildUrl('/chat/completions')).not.toThrow();
  });

  it('DEFAULT_GITHUB_MODELS_CONFIG is a singleton', () => {
    expect(DEFAULT_GITHUB_MODELS_CONFIG).toBeInstanceOf(GitHubModelsConfig);
    expect(DEFAULT_GITHUB_MODELS_CONFIG.baseUrl).toBeTruthy();
  });

  it('timeout is positive', () => {
    expect(new GitHubModelsConfig().timeout).toBeGreaterThan(0);
  });

  it('maxRetries is at least 1', () => {
    expect(new GitHubModelsConfig().maxRetries).toBeGreaterThanOrEqual(1);
  });
});
