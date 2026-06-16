import { VALID_SLASH_COMMANDS } from '../types/chat';
import type { SlashCommandType } from '../types/events';
import type { SlashCommand, SlashCommandDefinition } from '../types/chat';

/**
 * SlashCommandParser — detects and parses /command prefixes in user input.
 *
 * Supports: /explain /fix /tests /refactor /doc /commit
 *
 * Examples:
 *   "/explain this function" → { type: 'explain', args: 'this function' }
 *   "/fix" → { type: 'fix', args: '' }
 *   "just a regular message" → null
 */
export class SlashCommandParser {
  private static readonly COMMAND_REGEX = /^\/(\w+)(?:\s+([\s\S]*))?$/;

  static parse(
    input: string,
    selectedCode?: string,
    selectedFilePath?: string,
    selectedLanguage?: string
  ): SlashCommand | null {
    const match = input.trim().match(this.COMMAND_REGEX);
    if (!match) return null;

    const commandStr = match[1]?.toLowerCase() as SlashCommandType;
    if (!VALID_SLASH_COMMANDS.includes(commandStr)) return null;

    return {
      type: commandStr,
      args: match[2]?.trim() ?? '',
      selectedCode,
      selectedFilePath,
      selectedLanguage,
    };
  }

  /**
   * Check if input starts with a '/' — used to trigger autocomplete menu.
   */
  static isSlashInput(input: string): boolean {
    return input.startsWith('/');
  }

  /**
   * Get matching commands for partial input (for autocomplete).
   * e.g., "/ex" → ['/explain']
   */
  static getCompletions(partialInput: string): SlashCommandDefinition[] {
    if (!partialInput.startsWith('/')) return [];
    const partial = partialInput.slice(1).toLowerCase();
    return SLASH_COMMAND_DEFINITIONS.filter((def) =>
      def.type.startsWith(partial)
    );
  }
}

export const SLASH_COMMAND_DEFINITIONS: SlashCommandDefinition[] = [
  {
    type: 'explain',
    label: '/explain',
    description: 'Explain the selected code or file',
    icon: '$(lightbulb)',
    promptTemplate: (cmd) => {
      const codeBlock = cmd.selectedCode
        ? `\n\n\`\`\`${cmd.selectedLanguage ?? ''}\n${cmd.selectedCode}\n\`\`\``
        : '';
      return `Explain the following code clearly and concisely.${cmd.args ? ` Focus on: ${cmd.args}.` : ''}${codeBlock}`;
    },
  },
  {
    type: 'fix',
    label: '/fix',
    description: 'Fix bugs in the selected code',
    icon: '$(tools)',
    promptTemplate: (cmd) => {
      const codeBlock = cmd.selectedCode
        ? `\n\n\`\`\`${cmd.selectedLanguage ?? ''}\n${cmd.selectedCode}\n\`\`\``
        : '';
      return `Fix any bugs in the following code.${cmd.args ? ` Issue description: ${cmd.args}.` : ''} Explain what was wrong and provide the corrected version.${codeBlock}`;
    },
  },
  {
    type: 'tests',
    label: '/tests',
    description: 'Generate unit tests for the selected code',
    icon: '$(beaker)',
    promptTemplate: (cmd) => {
      const codeBlock = cmd.selectedCode
        ? `\n\n\`\`\`${cmd.selectedLanguage ?? ''}\n${cmd.selectedCode}\n\`\`\``
        : '';
      return `Generate comprehensive unit tests for the following code. Include edge cases, happy paths, and error scenarios.${cmd.args ? ` Additional requirements: ${cmd.args}.` : ''}${codeBlock}`;
    },
  },
  {
    type: 'refactor',
    label: '/refactor',
    description: 'Refactor the selected code for clarity and maintainability',
    icon: '$(symbol-class)',
    promptTemplate: (cmd) => {
      const codeBlock = cmd.selectedCode
        ? `\n\n\`\`\`${cmd.selectedLanguage ?? ''}\n${cmd.selectedCode}\n\`\`\``
        : '';
      return `Refactor the following code for improved readability, maintainability, and performance.${cmd.args ? ` Focus on: ${cmd.args}.` : ''} Explain your changes.${codeBlock}`;
    },
  },
  {
    type: 'doc',
    label: '/doc',
    description: 'Generate documentation for the selected code',
    icon: '$(book)',
    promptTemplate: (cmd) => {
      const codeBlock = cmd.selectedCode
        ? `\n\n\`\`\`${cmd.selectedLanguage ?? ''}\n${cmd.selectedCode}\n\`\`\``
        : '';
      return `Generate comprehensive documentation for the following code. Include JSDoc/docstrings, parameter descriptions, return values, and usage examples.${cmd.args ? ` Style: ${cmd.args}.` : ''}${codeBlock}`;
    },
  },
  {
    type: 'commit',
    label: '/commit',
    description: 'Generate a conventional commit message for staged changes',
    icon: '$(git-commit)',
    promptTemplate: (cmd) => {
      return `Generate a conventional commit message following the Conventional Commits specification (https://conventionalcommits.org).${cmd.args ? ` Context: ${cmd.args}.` : ''}\n\nFormat:\n<type>(<scope>): <description>\n\n[optional body]\n\n[optional footer]\n\nTypes: feat, fix, docs, style, refactor, test, chore, perf, ci`;
    },
  },
];
