import type { IModelProvider } from '../models/IModelProvider';
import type { ToolRegistry } from '../tools/ToolRegistry';
import type { DiffService } from '../services/DiffService';
import type { ExtensionToWebviewMessage } from '../types/events';
import type { TaskState } from '../types/agent';
import { AgentMemory } from './AgentMemory';
import { Planner } from './Planner';
import { Replanner } from './Replanner';
import { Logger } from '../utils/logger';
import * as vscode from 'vscode';

const logger = Logger.getInstance();

export class AgentOrchestrator {
  private readonly taskId: string;
  private readonly goal: string;
  private readonly toolRegistry: ToolRegistry;
  private readonly diffService: DiffService;
  private readonly onEvent: (msg: ExtensionToWebviewMessage) => void;
  
  private readonly memory: AgentMemory;
  private readonly planner: Planner;
  private readonly replanner: Replanner;
  private readonly abortController = new AbortController();
  
  private state: TaskState;
  
  // A promise resolver to unblock the execution loop when waiting for UI approval
  private pendingApprovalResolve: ((approved: boolean) => void) | null = null;

  constructor(
    taskId: string,
    goal: string,
    modelProvider: IModelProvider,
    toolRegistry: ToolRegistry,
    diffService: DiffService,
    onEvent: (msg: ExtensionToWebviewMessage) => void
  ) {
    this.taskId = taskId;
    this.goal = goal;
    this.toolRegistry = toolRegistry;
    this.diffService = diffService;
    this.onEvent = onEvent;

    this.memory = new AgentMemory(taskId);
    this.planner = new Planner(modelProvider);
    this.replanner = new Replanner(modelProvider);

    this.state = {
      id: taskId,
      goal,
      status: 'idle',
      currentPlan: null,
      completedSteps: [],
      pendingSteps: [],
      observations: [],
      fileChanges: [],
      replanCount: 0,
      maxReplans: 5,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  public async start(modelId: string): Promise<void> {
    try {
      this.updateStatus('planning');
      const toolSchemas = this.toolRegistry.getSchemas(true);
      
      const plan = await this.planner.generatePlan(
        this.goal,
        toolSchemas,
        modelId,
        this.abortController.signal
      );

      this.memory.recordPlan(plan);
      this.state.currentPlan = plan;
      this.state.pendingSteps = [...plan.steps];

      this.onEvent({
        type: 'planGenerated',
        taskId: this.taskId,
        plan: {
          goal: plan.goal,
          steps: plan.steps.map(s => ({
            index: s.index,
            description: s.description,
            toolName: s.toolName,
            estimatedFiles: s.estimatedFiles,
          }))
        }
      });

      await this.executionLoop(modelId);
    } catch (error) {
      logger.error(`[AgentOrchestrator] Task ${this.taskId} failed: ${String(error)}`);
      this.updateStatus('failed', String(error));
    }
  }

  public stop(): void {
    this.abortController.abort();
    this.updateStatus('cancelled');
  }

  public approveChange(_changeId: string): void {
    // If waiting on a specific approval, we could check changeId,
    // but for simplicity, we resolve the blocked loop.
    if (this.pendingApprovalResolve) {
      this.pendingApprovalResolve(true);
      this.pendingApprovalResolve = null;
    }
  }

  public rejectChange(_changeId: string): void {
    if (this.pendingApprovalResolve) {
      this.pendingApprovalResolve(false);
      this.pendingApprovalResolve = null;
    }
  }

  private async executionLoop(modelId: string): Promise<void> {
    this.updateStatus('executing');

    while (this.state.pendingSteps.length > 0) {
      if (this.abortController.signal.aborted) return;

      const step = this.state.pendingSteps.shift()!;
      step.status = 'running';
      step.startedAt = Date.now();

      this.onEvent({
        type: 'toolCallProgress',
        taskId: this.taskId,
        toolName: step.toolName,
        args: step.toolArgs,
        status: 'started'
      });

      try {
        const context = {
          workspaceRoot: vscode.workspace.workspaceFolders?.[0]?.uri.fsPath,
        };

        const result = await this.toolRegistry.dispatch(
          { id: `call_${Date.now()}`, name: step.toolName, arguments: step.toolArgs },
          context as any
        );

        if (result.requiresApproval) {
          this.updateStatus('awaiting_change_approval');
          
          this.diffService.proposeChange(result.requiresApproval);
          
          this.onEvent({
            type: 'approvalRequired',
            taskId: this.taskId,
            changeId: result.requiresApproval.id,
            change: {
              changeId: result.requiresApproval.id,
              filePath: result.requiresApproval.filePath,
              operation: result.requiresApproval.operation,
              linesAdded: result.requiresApproval.linesAdded,
              linesRemoved: result.requiresApproval.linesRemoved,
              originalPath: result.requiresApproval.originalPath
            }
          });

          // Block execution until UI resolves
          const approved = await new Promise<boolean>((resolve) => {
            this.pendingApprovalResolve = resolve;
          });

          if (!approved) {
            throw new Error(`User rejected change for ${result.requiresApproval.filePath}`);
          }

          this.updateStatus('applying');
          const applied = await this.diffService.applyChange(result.requiresApproval.id);
          if (!applied) throw new Error(`Failed to apply change to disk.`);
          
          this.onEvent({
            type: 'changesApplied',
            taskId: this.taskId,
            appliedCount: 1
          });
          
          this.updateStatus('executing');
        }

        step.status = result.success ? 'completed' : 'failed';
        step.completedAt = Date.now();
        step.result = result;
        
        this.memory.record({
          stepIndex: step.index,
          toolName: step.toolName,
          args: step.toolArgs,
          result: result,
          isUnexpected: !result.success,
        });

        this.onEvent({
          type: 'toolCallProgress',
          taskId: this.taskId,
          toolName: step.toolName,
          args: step.toolArgs,
          status: result.success ? 'completed' : 'failed',
          result: result.data
        });

        if (!result.success) {
          await this.handleFailure(step.index, modelId);
        } else {
          this.state.completedSteps.push(step);
        }

      } catch (error) {
        step.status = 'failed';
        step.error = String(error);
        
        this.onEvent({
          type: 'toolCallProgress',
          taskId: this.taskId,
          toolName: step.toolName,
          args: step.toolArgs,
          status: 'failed',
          result: String(error)
        });

        await this.handleFailure(step.index, modelId);
      }
    }

    this.updateStatus('done');
  }

  private async handleFailure(failedStepIndex: number, modelId: string): Promise<void> {
    if (this.state.replanCount >= this.state.maxReplans) {
      throw new Error('Max replans reached. Aborting task.');
    }

    this.updateStatus('replanning');
    this.state.replanCount++;

    this.onEvent({
      type: 'replanning',
      taskId: this.taskId,
      reason: 'Step failed',
      replanCount: this.state.replanCount
    });

    const toolSchemas = this.toolRegistry.getSchemas(true);
    const currentPlan = this.state.currentPlan!;
    
    const newPlan = await this.replanner.generateDeltaPlan(
      currentPlan,
      failedStepIndex,
      this.memory.getSummary(),
      toolSchemas,
      modelId,
      this.abortController.signal
    );

    this.memory.recordPlan(newPlan);
    this.state.currentPlan = newPlan;
    
    // Replace pending queue with the new plan's pending steps
    this.state.pendingSteps = newPlan.steps.filter(s => s.status === 'pending');
    
    this.updateStatus('executing');
  }

  private updateStatus(status: TaskState['status'], error?: string) {
    this.state.status = status;
    this.state.updatedAt = Date.now();
    if (error) this.state.error = error;
    logger.info(`[AgentOrchestrator:${this.taskId}] Status -> ${status}`);
  }
}
