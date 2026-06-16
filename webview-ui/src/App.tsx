import React from 'react';
import { ChatContainer } from './components/chat/ChatContainer';
import { useMessageBus } from './hooks/useMessageBus';

/**
 * App — root component. Sets up the message bus and renders ChatContainer.
 * Future milestones will add routing for Diff and Agent views.
 */
export default function App(): React.ReactElement {
  // Wire up extension host message bus at root
  useMessageBus();

  return (
    <div className="app-root">
      <ChatContainer />
    </div>
  );
}
