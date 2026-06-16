import React from 'react';
import type { FileChangeSummary } from '../../lib/messageTypes';
import { useVSCodeAPI } from '../../hooks/useVSCodeAPI';
import { useAgentStore } from '../../store/agentStore';

interface FileApprovalCardProps {
  change: FileChangeSummary;
  taskId: string;
}

export const FileApprovalCard: React.FC<FileApprovalCardProps> = ({ change, taskId }) => {
  const vscode = useVSCodeAPI();
  const { removePendingChange } = useAgentStore();

  const handlePreview = () => {
    vscode.postMessage({ type: 'previewDiff', changeId: change.changeId });
  };

  const handleApprove = () => {
    vscode.postMessage({ type: 'approveChange', changeId: change.changeId, taskId });
    // Optimistically remove it from UI pending changes
    removePendingChange(taskId, change.changeId);
  };

  const handleReject = () => {
    vscode.postMessage({ type: 'rejectChange', changeId: change.changeId, taskId });
    removePendingChange(taskId, change.changeId);
  };

  // Determine file basename
  const parts = change.filePath.split(/[/\\]/);
  const basename = parts.length > 0 ? parts[parts.length - 1] : change.filePath;

  return (
    <div className="file-approval-card">
      <div className="card-header">
        <span className={`operation-badge op-${change.operation}`}>
          {change.operation.toUpperCase()}
        </span>
        <span className="file-name" title={change.filePath}>
          {basename}
        </span>
      </div>
      <div className="card-stats">
        {change.linesAdded > 0 && <span className="lines-added">+{change.linesAdded} lines</span>}
        {change.linesRemoved > 0 && <span className="lines-removed">-{change.linesRemoved} lines</span>}
      </div>
      <div className="card-actions">
        <button className="secondary" onClick={handlePreview}>
          Preview Diff
        </button>
        <button className="primary approve" onClick={handleApprove}>
          Approve
        </button>
        <button className="danger reject" onClick={handleReject}>
          Reject
        </button>
      </div>
    </div>
  );
};
