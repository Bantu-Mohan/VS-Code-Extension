import type { IModelProvider } from '../models/IModelProvider';
import type { ToolSchema } from '../types/models';
import type { Plan } from '../types/agent';
import { Logger } from '../utils/logger';

const logger = Logger.getInstance();

export class Planner {
  constructor(private readonly modelProvider: IModelProvider) {}

  async generatePlan(
    goal: string,
    toolSchemas: ToolSchema[],
    modelId: string,
    signal: AbortSignal
  ): Promise<Plan> {
    const toolsStr = JSON.stringify(toolSchemas, null, 2);
    
    const prompt = `You are the Cortex AI Planner.
Your job is to generate a structured execution plan to achieve the user's goal.
You MUST output ONLY valid JSON. No markdown formatting, no code blocks, no conversational text.
Your JSON must strictly match this schema:

{
  "goal": "string",
  "estimatedFileChanges": "number",
  "steps": [
    {
      "index": "number (starting from 1)",
      "description": "string (what this step does)",
      "toolName": "string (must match a provided tool name)",
      "toolArgs": "object (arguments for the tool)",
      "estimatedFiles": ["string array of files this step might touch"]
    }
  ]
}

Available tools:
${toolsStr}

User Goal:
${goal}

Generate the JSON plan now.`;

    let fullText = '';
    
    logger.info(`[Planner] Generating initial plan for goal: "${goal}"`);

    await this.modelProvider.streamCompletion(
      {
        model: modelId,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.2, // Low temp for more deterministic planning
      },
      (chunk) => {
        fullText += chunk.delta;
      },
      signal
    );

    try {
      // Clean up markdown code blocks if the model ignored the instruction
      const cleanedText = fullText.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      const parsed = JSON.parse(cleanedText);
      
      const plan: Plan = {
        id: `plan_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        goal: parsed.goal || goal,
        steps: (parsed.steps || []).map((s: any) => ({
          ...s,
          status: 'pending',
        })),
        estimatedFileChanges: parsed.estimatedFileChanges || 0,
        createdAt: Date.now(),
        version: 1,
      };

      logger.info(`[Planner] Successfully generated plan with ${plan.steps.length} steps`);
      return plan;
    } catch (e) {
      logger.error(`[Planner] Failed to parse JSON plan: ${String(e)}\nRaw output: ${fullText}`);
      throw new Error('Planner failed to generate a valid JSON plan.');
    }
  }
}
