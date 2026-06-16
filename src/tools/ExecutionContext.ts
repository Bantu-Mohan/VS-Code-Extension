import type { TaskStatus } from '../types/agent';

/**
 * ExecutionContext — runtime environment for a single agent task execution.
 *
 * Passed to every tool call so tools have access to workspace path,
 * abort signal, and session metadata without global singletons.
 */
export class ExecutionContext {
  readonly taskId: string;
  readonly workspaceRoot: string | undefined;
  readonly signal: AbortSignal;
  readonly startedAt: number;

  private _status: TaskStatus = 'idle';
  private readonly _metadata: Map<string, unknown> = new Map();

  constructor(options: {
    taskId: string;
    workspaceRoot: string | undefined;
    signal: AbortSignal;
  }) {
    this.taskId = options.taskId;
    this.workspaceRoot = options.workspaceRoot;
    this.signal = options.signal;
    this.startedAt = Date.now();
  }

  get status(): TaskStatus {
    return this._status;
  }

  set status(value: TaskStatus) {
    this._status = value;
  }

  get isAborted(): boolean {
    return this.signal.aborted;
  }

  setMeta(key: string, value: unknown): void {
    this._metadata.set(key, value);
  }

  getMeta<T>(key: string): T | undefined {
    return this._metadata.get(key) as T | undefined;
  }

  elapsedMs(): number {
    return Date.now() - this.startedAt;
  }
}
