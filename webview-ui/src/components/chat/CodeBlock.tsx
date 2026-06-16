import React, { useState } from 'react';
import { useVSCodeAPI } from '../../hooks/useVSCodeAPI';

interface CodeBlockProps {
  language: string;
  value: string;
}

export function CodeBlock({ language, value }: CodeBlockProps): React.ReactElement {
  const [copied, setCopied] = useState(false);
  const { postMessage } = useVSCodeAPI();

  const handleCopy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy text', err);
    }
  };

  const handleInsert = (): void => {
    postMessage({ type: 'insertCodeAtCursor', code: value });
  };

  return (
    <div className="code-block-container">
      <div className="code-block-header">
        <span className="code-block-language">{language || 'plaintext'}</span>
        <div className="code-block-actions">
          <button
            className="code-block-action-btn"
            onClick={handleInsert}
            aria-label="Insert code at cursor"
          >
            <span className="copy-icon">↵</span>
            <span>Insert</span>
          </button>
          <button
            className={`code-block-action-btn ${copied ? 'copied' : ''}`}
            onClick={() => void handleCopy()}
            aria-label="Copy code block"
          >
            {copied ? (
              <>
                <span className="copy-icon">✓</span>
                <span>Copied</span>
              </>
            ) : (
              <>
                <span className="copy-icon">⎘</span>
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>
      <div className="code-block-body">
        <pre>
          <code className={`language-${language}`}>{value}</code>
        </pre>
      </div>
    </div>
  );
}
