import type { IModelProvider } from '../models/IModelProvider';
import type { ToolSchema } from '../types/models';
import type { Plan } from '../types/agent';
import { Logger } from '../utils/logger';

const logger = Logger.getInstance();

export class Replanner {
  constructor(private readonly modelProvider: IModelProvider) {}

  async generateDeltaPlan(
    currentPlan: Plan,
    failedStepIndex: number,
    observationSummary: string,
    toolSchemas: ToolSchema[],
    modelId: string,
    signal: AbortSignal
  ): Promise<Plan> {
    const toolsStr = JSON.stringify(toolSchemas, null, 2);
    const planStr = JSON.stringify(currentPlan, null, 2);
    
    const prompt = `You are the Cortex AI Replanner.
The agent was executing a plan but encountered an unexpected failure or needs to adjust course.
You MUST output ONLY valid JSON matching this exact schema:

{
  "goal": "string (the original goal)",
  "estimatedFileChanges": "number",
  "steps": [
    // Provide the FULL updated list of steps.
    // You should keep completed steps, modify the failed step, or insert new steps to recover.
  ]
}

Available tools:
${toolsStr}

Current Plan:
${planStr}

Failed Step Index: ${failedStepIndex}

Recent Observations (Tool Results):
${observationSummary}

Analyze the failure and generate the updated JSON plan to recover and achieve the goal. Output ONLY JSON.`;

    let fullText = '';
    
    logger.info(`[Replanner] Generating delta plan for task: ${currentPlan.id}`);

    await this.modelProvider.streamCompletion(
      {
        model: modelId,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.3,
      },
      (chunk) => {
        fullText += chunk.delta;
      },
      signal
    );

    try {
      const cleanedText = fullText.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      const parsed = JSON.parse(cleanedText);
      
      const newPlan: Plan = {
        id: currentPlan.id,
        goal: parsed.goal || currentPlan.goal,
        steps: (parsed.steps || []).map((s: any) => ({
          ...s,
          // Reset status for newly inserted steps or retried steps
          status: s.status === 'completed' ? 'completed' : 'pending',
        })),
        estimatedFileChanges: parsed.estimatedFileChanges || currentPlan.estimatedFileChanges,
        createdAt: currentPlan.createdAt,
        version: currentPlan.version + 1,
      };

      logger.info(`[Replanner] Successfully generated updated plan v${newPlan.version} with ${newPlan.steps.length} steps`);
      return newPlan;
    } catch (e) {
      logger.error(`[Replanner] Failed to parse JSON plan: ${String(e)}\nRaw output: ${fullText}`);
      throw new Error('Replanner failed to generate a valid JSON plan.');
    }
  }
}
