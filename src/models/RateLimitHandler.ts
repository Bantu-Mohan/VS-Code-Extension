import type { RetryConfig, RateLimitInfo } from '../types/models';
import { Logger } from '../utils/logger';
import { retryAsync } from '../utils/retryAsync';

const logger = Logger.getInstance();

/**
 * Handles GitHub Models API rate limits and retry logic.
 * Implements exponential back-off with jitter.
 */
export class RateLimitHandler {
  private currentRateLimit: RateLimitInfo | null = null;

  private readonly config: RetryConfig = {
    maxAttempts: 3,
    baseDelayMs: 1_000,
    maxDelayMs: 30_000,
    jitterFactor: 0.3,
  };

  constructor(config?: Partial<RetryConfig>) {
    if (config) {
      this.config = { ...this.config, ...config };
    }
  }

  /**
   * Parse rate limit headers from a GitHub Models API response.
   * Call this after every API response to keep state current.
   */
  parseHeaders(headers: Headers): void {
    const remaining = headers.get('x-ratelimit-remaining');
    const reset = headers.get('x-ratelimit-reset');
    const limit = headers.get('x-ratelimit-limit');

    if (remaining !== null && reset !== null && limit !== null) {
      this.currentRateLimit = {
        remaining: parseInt(remaining, 10),
        reset: new Date(parseInt(reset, 10) * 1000),
        limit: parseInt(limit, 10),
      };

      if (this.currentRateLimit.remaining <= 5) {
        logger.warn(
          `[RateLimitHandler] Only ${this.currentRateLimit.remaining} requests remaining. ` +
            `Resets at ${this.currentRateLimit.reset.toISOString()}`
        );
      }
    }
  }

  /**
   * Execute fn with automatic retry on rate limit (429) and transient errors (5xx).
   * Does NOT retry on 400/401/403/404 — those are caller errors.
   */
  async withRetry<T>(fn: () => Promise<T>, context: string): Promise<T> {
    return retryAsync(fn, {
      maxAttempts: this.config.maxAttempts,
      shouldRetry: (error: unknown, attempt: number) => {
        const status = this.extractStatus(error);

        if (status === 429) {
          const waitMs = this.calculateRateLimitWait();
          logger.warn(`[RateLimitHandler] Rate limited. Waiting ${waitMs}ms before retry ${attempt}`);
          return waitMs;
        }

        if (status !== undefined && status >= 500) {
          const waitMs = this.calculateBackoff(attempt);
          logger.warn(`[RateLimitHandler] Server error ${status}. Retry ${attempt} in ${waitMs}ms`);
          return waitMs;
        }

        // Network errors (no status)
        if (status === undefined && error instanceof Error) {
          const waitMs = this.calculateBackoff(attempt);
          logger.warn(`[RateLimitHandler] Network error: ${error.message}. Retry ${attempt} in ${waitMs}ms`);
          return waitMs;
        }

        logger.error(`[RateLimitHandler] Non-retryable error in ${context}: ${String(error)}`);
        return false; // do not retry
      },
    });
  }

  get rateLimitInfo(): RateLimitInfo | null {
    return this.currentRateLimit;
  }

  isRateLimited(): boolean {
    if (!this.currentRateLimit) return false;
    return this.currentRateLimit.remaining === 0 && this.currentRateLimit.reset > new Date();
  }

  private calculateRateLimitWait(): number {
    if (this.currentRateLimit && this.currentRateLimit.reset > new Date()) {
      return this.currentRateLimit.reset.getTime() - Date.now() + 500; // 500ms buffer
    }
    return this.config.baseDelayMs;
  }

  private calculateBackoff(attempt: number): number {
    const base = Math.min(
      this.config.baseDelayMs * Math.pow(2, attempt - 1),
      this.config.maxDelayMs
    );
    const jitter = base * this.config.jitterFactor * (Math.random() * 2 - 1);
    return Math.max(0, Math.round(base + jitter));
  }

  private extractStatus(error: unknown): number | undefined {
    if (error instanceof Error && 'status' in error) {
      return (error as Error & { status: number }).status;
    }
    return undefined;
  }
}
