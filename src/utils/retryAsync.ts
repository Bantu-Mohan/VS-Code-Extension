/**
 * retryAsync — generic retry utility with configurable delay strategy.
 *
 * Used by RateLimitHandler and anywhere else transient failures need handling.
 */

export interface RetryOptions {
  maxAttempts: number;
  /**
   * Called before each retry. Returns:
   * - number: wait this many ms before the next attempt
   * - false: do not retry (re-throw the error immediately)
   */
  shouldRetry: (error: unknown, attempt: number) => number | false;
}

export async function retryAsync<T>(fn: () => Promise<T>, options: RetryOptions): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= options.maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;

      if (attempt === options.maxAttempts) {
        break;
      }

      const decision = options.shouldRetry(error, attempt);
      if (decision === false) {
        break;
      }

      await sleep(decision);
    }
  }

  throw lastError;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
