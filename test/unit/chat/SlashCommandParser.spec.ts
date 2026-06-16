import { describe, it, expect } from 'vitest';
import { SlashCommandParser } from '../../../src/chat/SlashCommandParser';

describe('SlashCommandParser', () => {
  it('parses /explain command', () => {
    const result = SlashCommandParser.parse('/explain this function');
    expect(result).not.toBeNull();
    expect(result?.type).toBe('explain');
    expect(result?.args).toBe('this function');
  });

  it('parses /fix with no args', () => {
    const result = SlashCommandParser.parse('/fix');
    expect(result).not.toBeNull();
    expect(result?.type).toBe('fix');
    expect(result?.args).toBe('');
  });

  it('parses /tests', () => {
    const result = SlashCommandParser.parse('/tests for the auth module');
    expect(result?.type).toBe('tests');
    expect(result?.args).toBe('for the auth module');
  });

  it('parses /refactor', () => {
    const result = SlashCommandParser.parse('/refactor');
    expect(result?.type).toBe('refactor');
  });

  it('parses /doc', () => {
    const result = SlashCommandParser.parse('/doc');
    expect(result?.type).toBe('doc');
  });

  it('parses /commit', () => {
    const result = SlashCommandParser.parse('/commit feat: add login');
    expect(result?.type).toBe('commit');
    expect(result?.args).toBe('feat: add login');
  });

  it('returns null for non-slash input', () => {
    expect(SlashCommandParser.parse('explain this')).toBeNull();
    expect(SlashCommandParser.parse('')).toBeNull();
    expect(SlashCommandParser.parse('hello world')).toBeNull();
  });

  it('returns null for unknown slash commands', () => {
    expect(SlashCommandParser.parse('/deploy')).toBeNull();
    expect(SlashCommandParser.parse('/unknown')).toBeNull();
    expect(SlashCommandParser.parse('/run')).toBeNull();
  });

  it('injects selected code and file path', () => {
    const result = SlashCommandParser.parse(
      '/explain',
      'const x = 1;',
      'src/app.ts',
      'typescript'
    );
    expect(result?.selectedCode).toBe('const x = 1;');
    expect(result?.selectedFilePath).toBe('src/app.ts');
    expect(result?.selectedLanguage).toBe('typescript');
  });

  it('isSlashInput detects slash prefix', () => {
    expect(SlashCommandParser.isSlashInput('/explain')).toBe(true);
    expect(SlashCommandParser.isSlashInput('/f')).toBe(true);
    expect(SlashCommandParser.isSlashInput('hello')).toBe(false);
    expect(SlashCommandParser.isSlashInput('')).toBe(false);
  });

  it('getCompletions returns matching commands', () => {
    const completions = SlashCommandParser.getCompletions('/ex');
    expect(completions.some((c) => c.type === 'explain')).toBe(true);
  });

  it('getCompletions returns all commands for bare slash', () => {
    const completions = SlashCommandParser.getCompletions('/');
    expect(completions.length).toBeGreaterThanOrEqual(6);
  });

  it('getCompletions returns empty for non-slash input', () => {
    expect(SlashCommandParser.getCompletions('explain')).toHaveLength(0);
  });
});
