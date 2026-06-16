import type { Observation, Plan } from '../types/agent';
import { truncateToTokenBudget } from '../utils/tokenCounter';
import { Logger } from '../utils/logger';

const logger = Logger.getInstance();

/**
 * AgentMemory — stores all observations, tool results, and plan history
 * for a single agent task session.
 *
 * The memory is used by Replanner to generate delta plans when tool results
 * are unexpected, and by AgentOrchestrator to check goal completion.
 */
export class AgentMemory {
  private readonly observations: Observation[] = [];
  private readonly planHistory: Plan[] = [];
  private readonly taskId: string;

  constructor(taskId: string) {
    this.taskId = taskId;
  }

  /** Record a new observation from a completed tool call */
  record(observation: Omit<Observation, 'timestamp'>): void {
    const obs: Observation = {
      ...observation,
      timestamp: Date.now(),
    };
    this.observations.push(obs);
    logger.debug(
      `[AgentMemory:${this.taskId}] Recorded observation: ` +
        `step=${obs.stepIndex} tool=${obs.toolName} success=${obs.result.success}`
    );
  }

  /** Record a new plan version in history */
  recordPlan(plan: Plan): void {
    this.planHistory.push(plan);
  }

  /** Get all observations so far */
  getAll(): Observation[] {
    return [...this.observations];
  }

  /**
   * Get a compact summary of recent observations formatted for the Replanner prompt.
   * Truncates to maxTokens to avoid inflating the replan prompt.
   */
  getSummary(maxTokens = 1500): string {
    if (this.observations.length === 0) return 'No observations yet.';

    const lines = this.observations.map((obs) => {
      const status = obs.result.success ? '✓' : '✗';
      let resultPreview = '';
      if (obs.result.data !== undefined) {
        resultPreview = typeof obs.result.data === 'string'
          ? obs.result.data.slice(0, 200)
          : JSON.stringify(obs.result.data).slice(0, 200);
      } else if (obs.result.requiresApproval) {
        resultPreview = `[Proposed File Change: ${obs.result.requiresApproval.filePath}]`;
      }
      const error = obs.result.error ? ` ERROR: ${obs.result.error}` : '';
      return `Step ${obs.stepIndex} [${status}] ${obs.toolName}: ${resultPreview}${error}${obs.replanReason ? ` | REPLAN REASON: ${obs.replanReason}` : ''}`;
    });

    return truncateToTokenBudget(lines.join('\n'), maxTokens);
  }

  /**
   * Get observations relevant to a specific query (simple keyword matching).
   * Used by ContextAssembler to inject targeted history into re-prompts.
   */
  getRelevant(query: string, k = 5): Observation[] {
    const queryLower = query.toLowerCase();
    return [...this.observations]
      .filter((obs) => {
        const content = `${obs.toolName} ${JSON.stringify(obs.args)} ${JSON.stringify(obs.result.data)}`.toLowerCase();
        return content.includes(queryLower);
      })
      .slice(-k); // most recent relevant
  }

  /** Check whether any observations indicate unexpected failures */
  hasUnexpectedFailures(): boolean {
    return this.observations.some((obs) => obs.isUnexpected && !obs.result.success);
  }

  /** Number of replans that have occurred */
  get replanCount(): number {
    return Math.max(0, this.planHistory.length - 1);
  }

  /** Current plan version */
  get currentPlan(): Plan | null {
    return this.planHistory[this.planHistory.length - 1] ?? null;
  }

  /** Reset memory for a new task */
  reset(): void {
    this.observations.length = 0;
    this.planHistory.length = 0;
    logger.debug(`[AgentMemory:${this.taskId}] Memory reset`);
  }

  get observationCount(): number {
    return this.observations.length;
  }

  /** Serialize for debugging / state persistence */
  toJSON(): object {
    return {
      taskId: this.taskId,
      observations: this.observations.length,
      plans: this.planHistory.length,
      hasFailures: this.hasUnexpectedFailures(),
    };
  }
}
