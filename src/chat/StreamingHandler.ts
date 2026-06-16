import * as vscode from 'vscode';
import type { StreamChunk } from '../types/models';

/**
 * StreamingHandler batches individual SSE tokens into larger chunks at a configurable
 * interval (e.g. 50ms) to ensure smooth rendering and avoid postMessage bottlenecks.
 */
export class StreamingHandler {
  private buffer = '';
  private timer: NodeJS.Timeout | null = null;
  private readonly batchMs: number;
  private readonly onChunk: (delta: string) => void;
  private readonly onComplete: (usage?: { promptTokens: number; completionTokens: number }) => void;
  private readonly onError: (err: Error) => void;

  constructor(
    onChunk: (delta: string) => void,
    onComplete: (usage?: { promptTokens: number; completionTokens: number }) => void,
    onError: (err: Error) => void
  ) {
    this.onChunk = onChunk;
    this.onComplete = onComplete;
    this.onError = onError;

    const config = vscode.workspace.getConfiguration('cortex');
    this.batchMs = config.get<number>('streamingBatchMs') ?? 50;
  }

  /**
   * Appends a chunk to the buffer and sets/resets the batch timeout.
   */
  handleChunk(chunk: StreamChunk): void {
    if (chunk.done) {
      this.flushAndComplete(chunk.usage);
      return;
    }

    this.buffer += chunk.delta;

    if (!this.timer) {
      this.timer = setTimeout(() => this.flush(), this.batchMs);
    }
  }

  /**
   * Direct handling of model execution errors.
   */
  handleError(err: Error): void {
    this.clearTimer();
    this.onError(err);
  }

  private flush(): void {
    this.timer = null;
    if (this.buffer.length > 0) {
      const delta = this.buffer;
      this.buffer = '';
      this.onChunk(delta);
    }
  }

  private flushAndComplete(usage?: { promptTokens: number; completionTokens: number }): void {
    this.clearTimer();
    if (this.buffer.length > 0) {
      this.onChunk(this.buffer);
      this.buffer = '';
    }
    this.onComplete(usage);
  }

  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /**
   * Cleanup any active timers.
   */
  dispose(): void {
    this.clearTimer();
    this.buffer = '';
  }
}
