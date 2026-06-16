import type { ContextReference, ReferenceType } from '../types/events';

/**
 * ReferenceParser — detects and parses context references in user input.
 *
 * Supported reference types:
 *   #src/app.ts        → file reference
 *   #package.json      → file reference
 *   #services/         → folder reference (trailing slash optional)
 *   @workspace         → full workspace summary
 *   @terminal          → last terminal output + cwd
 *   @git               → git status + recent commits
 *
 * Examples:
 *   "How does #src/auth.ts work?" → [{ type:'file', value:'src/auth.ts' }]
 *   "Using @workspace context..." → [{ type:'workspace', value:'' }]
 */
export class ReferenceParser {
  // #path/to/file.ts or #path/to/folder
  private static readonly FILE_REF_REGEX = /#([\w./\-\\@]+)/g;
  // @workspace, @terminal, @git
  private static readonly AT_REF_REGEX = /@(workspace|terminal|git)\b/g;

  static parse(input: string): ContextReference[] {
    const refs: ContextReference[] = [];
    const seen = new Set<string>();

    // Parse #file and #folder references
    for (const match of input.matchAll(this.FILE_REF_REGEX)) {
      const raw = match[1];
      if (!raw || seen.has(`#${raw}`)) continue;
      seen.add(`#${raw}`);

      const type: ReferenceType = raw.endsWith('/') ? 'folder' : 'file';
      refs.push({
        type,
        value: raw.replace(/\/$/, ''), // strip trailing slash for folders
      });
    }

    // Parse @workspace, @terminal, @git references
    for (const match of input.matchAll(this.AT_REF_REGEX)) {
      const refType = match[1] as ReferenceType;
      if (seen.has(`@${refType}`)) continue;
      seen.add(`@${refType}`);

      refs.push({ type: refType, value: '' });
    }

    return refs;
  }

  /**
   * Strip all reference tokens from the input string.
   * Returns the clean user message without the #file or @workspace tokens.
   */
  static stripReferences(input: string): string {
    return input
      .replace(this.FILE_REF_REGEX, '')
      .replace(this.AT_REF_REGEX, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  /**
   * Check if the input contains any references (for UI hints).
   */
  static hasReferences(input: string): boolean {
    return this.FILE_REF_REGEX.test(input) || this.AT_REF_REGEX.test(input);
  }
}
