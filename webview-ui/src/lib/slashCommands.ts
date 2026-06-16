// Re-export slash command definitions for Webview use
// Mirrors the logic in src/chat/SlashCommandParser.ts

export const SLASH_DEFS = [
  { type: 'explain', label: '/explain', description: 'Explain the selected code' },
  { type: 'fix', label: '/fix', description: 'Fix bugs in selected code' },
  { type: 'tests', label: '/tests', description: 'Generate unit tests' },
  { type: 'refactor', label: '/refactor', description: 'Refactor for clarity' },
  { type: 'doc', label: '/doc', description: 'Generate documentation' },
  { type: 'commit', label: '/commit', description: 'Generate commit message' },
] as const;

export type SlashCommandType = (typeof SLASH_DEFS)[number]['type'];

export function isSlashInput(input: string): boolean {
  return input.startsWith('/');
}

export function getCompletions(input: string): typeof SLASH_DEFS[number][] {
  if (!input.startsWith('/')) return [];
  const partial = input.slice(1).toLowerCase();
  return SLASH_DEFS.filter((d) => d.type.startsWith(partial)) as typeof SLASH_DEFS[number][];
}

// Re-export as namespace for ChatContainer import compatibility
export const SlashCommandParser = { isSlashInput, getCompletions };
