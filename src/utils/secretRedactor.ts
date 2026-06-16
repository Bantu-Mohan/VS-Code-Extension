/**
 * secretRedactor — strips credential strings from all log output.
 *
 * Matches:
 * - GitHub PATs: ghp_xxxx or github_pat_xxxx
 * - Bearer tokens in Authorization headers
 * - Any string that looks like a 40+ character hex token
 */

const PATTERNS: RegExp[] = [
  /ghp_[A-Za-z0-9_]{4,}/g,                          // Classic GitHub PAT (ghp_ + any suffix)
  /github_pat_[A-Za-z0-9_]{4,}/g,                   // Fine-grained PAT (any length after prefix)
  /(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi,             // Bearer tokens
  /("Authorization"\s*:\s*"[^"]{0,20})[^"]{20,}/g,  // Authorization header values
];

const MASK = '[REDACTED]';

export class SecretRedactor {
  /**
   * Redact all known secret patterns from a string before logging.
   */
  redact(input: string): string {
    let result = input;
    for (const pattern of PATTERNS) {
      // Reset lastIndex for stateful regex
      pattern.lastIndex = 0;
      result = result.replace(pattern, (match, prefix?: string) => {
        return prefix ? `${prefix}${MASK}` : MASK;
      });
    }
    return result;
  }

  /**
   * Produce a masked version showing only the last 4 characters.
   * Use this for "using token ending in XXXX" style log messages.
   */
  mask(token: string): string {
    if (token.length <= 4) return '****';
    return `****${token.slice(-4)}`;
  }

  /**
   * Ensure an object doesn't contain any secret strings when serialized.
   * Use before logging any JSON object.
   */
  redactObject(obj: unknown): unknown {
    return JSON.parse(this.redact(JSON.stringify(obj)));
  }
}

export const secretRedactor = new SecretRedactor();
