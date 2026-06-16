/**
 * tokenCounter — approximate token budget estimator using cl100k_base rules.
 *
 * This is an approximation (not a true BPE tokenizer) but accurate enough
 * to ensure prompts stay within model context windows without making
 * expensive tokenizer calls.
 *
 * Rule of thumb: ~4 chars per token for English code (GPT models).
 */

const CHARS_PER_TOKEN = 3.5; // Conservative estimate (code has more tokens than prose)

export function estimateTokens(text: string): number {
  if (!text || text.length === 0) return 0;
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

export function estimateTokensForMessages(
  messages: Array<{ role: string; content: string }>
): number {
  // Each message has 4 overhead tokens (role, separators)
  const overhead = messages.length * 4 + 2; // +2 for priming
  const content = messages.reduce((sum, m) => sum + estimateTokens(m.content), 0);
  return overhead + content;
}

export function fitsInBudget(text: string, budgetTokens: number): boolean {
  return estimateTokens(text) <= budgetTokens;
}

/**
 * Truncate text to fit within a token budget.
 * Truncates from the middle (preserves start and end context).
 */
export function truncateToTokenBudget(text: string, maxTokens: number): string {
  const maxChars = Math.floor(maxTokens * CHARS_PER_TOKEN);
  if (text.length <= maxChars) return text;

  const half = Math.floor(maxChars / 2);
  return (
    text.slice(0, half) +
    '\n\n... [truncated for context window] ...\n\n' +
    text.slice(text.length - half)
  );
}

/**
 * Compute the remaining token budget for context files given a base prompt.
 * Reserves 20% of context window for the model's response.
 */
export function computeContextBudget(
  modelContextWindow: number,
  basePromptTokens: number
): number {
  const responseReserve = Math.floor(modelContextWindow * 0.2);
  const available = modelContextWindow - responseReserve - basePromptTokens;
  return Math.max(0, available);
}
