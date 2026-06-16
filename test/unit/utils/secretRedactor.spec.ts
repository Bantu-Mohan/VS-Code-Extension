import { describe, it, expect } from 'vitest';
import { SecretRedactor, secretRedactor } from '../../../src/utils/secretRedactor';

describe('SecretRedactor', () => {
  it('redacts GitHub classic PAT (ghp_)', () => {
    const input = 'Using token ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghij1234 in request';
    const result = secretRedactor.redact(input);
    expect(result).not.toContain('ghp_ABCDE');
    expect(result).toContain('[REDACTED]');
  });

  it('redacts fine-grained PAT (github_pat_)', () => {
    const input = 'Token: github_pat_11ABCDE_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx';
    const result = secretRedactor.redact(input);
    expect(result).not.toContain('github_pat_11');
    expect(result).toContain('[REDACTED]');
  });

  it('redacts Bearer token in Authorization header', () => {
    const input = 'Authorization: Bearer ghp_supersecrettoken123456789012345678';
    const result = secretRedactor.redact(input);
    expect(result).not.toContain('supersecret');
  });

  it('does not redact normal log messages', () => {
    const input = 'User selected model gpt-4o with 128000 context window';
    const result = secretRedactor.redact(input);
    expect(result).toBe(input);
  });

  it('mask shows only last 4 chars', () => {
    const masked = secretRedactor.mask('ghp_abcdefghijklmnop');
    expect(masked).toBe('****mnop');
    expect(masked).not.toContain('ghp_');
  });

  it('mask handles short tokens', () => {
    expect(secretRedactor.mask('abc')).toBe('****');
  });

  it('redactObject works on nested objects', () => {
    const obj = { auth: 'ghp_SUPERSECRETTOKEN1234567890123456', model: 'gpt-4o' };
    const redacted = secretRedactor.redactObject(obj) as typeof obj;
    expect(redacted.auth).toContain('[REDACTED]');
    expect(redacted.model).toBe('gpt-4o');
  });

  it('handles empty string without error', () => {
    expect(() => secretRedactor.redact('')).not.toThrow();
    expect(secretRedactor.redact('')).toBe('');
  });
});
