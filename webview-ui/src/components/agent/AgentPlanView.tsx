import React from 'react';
import type { AgentPlanSummary } from '../../lib/messageTypes';
import type { ToolCallState } from '../../store/agentStore';

interface AgentPlanViewProps {
  plan: AgentPlanSummary;
  toolCalls: ToolCallState[];
}

export const AgentPlanView: React.FC<AgentPlanViewProps> = ({ plan, toolCalls }) => {
  // A simplistic mapping: we assume tools are executed in order of the plan steps
  // This is a naive UI visualization but sufficient for Milestone 6
  return (
    <div className="agent-plan-view">
      <h4>Plan: {plan.goal}</h4>
      <ul className="plan-steps">
        {plan.steps.map((step, idx) => {
          // If we have more completed tool calls than this index, it's done
          const isDone = toolCalls.filter((c) => c.status === 'completed').length > idx;
          const isRunning = toolCalls.length === idx + 1 && toolCalls[idx].status === 'started';
          const isFailed = toolCalls.length === idx + 1 && toolCalls[idx].status === 'failed';

          let icon = '⏳';
          let statusClass = 'pending';
          if (isDone) {
            icon = '✅';
            statusClass = 'completed';
          } else if (isRunning) {
            icon = '🔄';
            statusClass = 'running';
          } else if (isFailed) {
            icon = '❌';
            statusClass = 'failed';
          }

          return (
            <li key={step.index} className={`plan-step ${statusClass}`}>
              <span className="step-icon">{icon}</span>
              <span className="step-desc">
                {step.description}
                <span className="step-meta"> ({step.toolName})</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
