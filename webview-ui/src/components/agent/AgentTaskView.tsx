import React from 'react';
import { useAgentStore } from '../../store/agentStore';
import { AgentPlanView } from './AgentPlanView';
import { FileApprovalCard } from './FileApprovalCard';

export const AgentTaskView: React.FC = () => {
  const { activeTask } = useAgentStore();

  if (!activeTask) return null;

  const { status, plan, toolCalls, pendingChanges, replanCount } = activeTask;

  // Determine an overall friendly status message
  let statusMsg = 'Initializing...';
  if (status === 'planning') statusMsg = 'Formulating execution plan...';
  if (status === 'executing') statusMsg = 'Executing plan steps...';
  if (status === 'awaiting_approval') statusMsg = 'Awaiting your approval for file changes';
  if (status === 'replanning') statusMsg = 'Handling failure, replanning...';
  if (status === 'done') statusMsg = 'Task completed successfully.';
  if (status === 'failed') statusMsg = 'Task failed to complete.';

  return (
    <div className="agent-task-view">
      <div className="agent-task-header">
        <div className="agent-task-title">
          <span className="icon">🤖</span>
          <strong>Agent Task Active</strong>
        </div>
        <div className="agent-task-status">{statusMsg}</div>
        {replanCount > 0 && <div className="replan-badge">Replanned {replanCount}x</div>}
      </div>

      {plan && (
        <div className="agent-task-plan">
          <AgentPlanView plan={plan} toolCalls={toolCalls} />
        </div>
      )}

      {pendingChanges.length > 0 && (
        <div className="agent-task-approvals">
          <h4>Pending Changes ({pendingChanges.length})</h4>
          <p className="approval-desc">The agent wants to modify these files. Please review and approve.</p>
          <div className="approval-list">
            {pendingChanges.map((change) => (
              <FileApprovalCard key={change.changeId} change={change} taskId={activeTask.taskId} />
            ))}
          </div>
        </div>
      )}

      {/* Tool Execution Log (Latest) */}
      {toolCalls.length > 0 && status === 'executing' && (
        <div className="agent-tool-log">
          <span className="loading-spinner"></span>
          Running: {toolCalls[toolCalls.length - 1].name}...
        </div>
      )}
    </div>
  );
};
