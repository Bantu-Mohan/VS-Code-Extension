import { useRef, useCallback } from 'react';
import type { WebviewToExtensionMessage } from '../lib/messageTypes';

// Declare VS Code API type
interface VSCodeAPI {
  postMessage(message: WebviewToExtensionMessage): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VSCodeAPI;

/**
 * useVSCodeAPI — acquires and caches the VS Code webview API singleton.
 *
 * acquireVsCodeApi() can only be called ONCE per webview lifetime.
 * This hook stores it in a ref and provides a stable postMessage function.
 */
export function useVSCodeAPI(): { postMessage: (msg: WebviewToExtensionMessage) => void } {
  const vscodeRef = useRef<VSCodeAPI | null>(null);

  if (!vscodeRef.current) {
    try {
      vscodeRef.current = acquireVsCodeApi();
    } catch {
      // Development mode fallback — log to console instead
      vscodeRef.current = {
        postMessage: (msg) => console.log('[dev] postMessage:', msg),
        getState: () => ({}),
        setState: () => {},
      };
    }
  }

  const postMessage = useCallback((msg: WebviewToExtensionMessage) => {
    vscodeRef.current?.postMessage(msg);
  }, []);

  return { postMessage };
}
