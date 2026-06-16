// Mock VS Code API for Vitest unit tests
// This file is aliased as 'vscode' in vitest.config.ts

import { vi } from 'vitest';

export const window = {
  createOutputChannel: vi.fn(() => ({
    appendLine: vi.fn(),
    show: vi.fn(),
    dispose: vi.fn(),
  })),
  showInformationMessage: vi.fn(),
  showWarningMessage: vi.fn(),
  showErrorMessage: vi.fn(),
  showInputBox: vi.fn(),
  showQuickPick: vi.fn(),
  activeTextEditor: undefined,
  createStatusBarItem: vi.fn(() => ({
    show: vi.fn(),
    dispose: vi.fn(),
    text: '',
    tooltip: '',
    command: '',
    backgroundColor: undefined,
  })),
};

export const workspace = {
  workspaceFolders: [{ uri: { fsPath: '/test/workspace' }, name: 'test', index: 0 }],
  getConfiguration: vi.fn(() => ({
    get: vi.fn((key: string, defaultVal: unknown) => defaultVal),
  })),
  findFiles: vi.fn(() => Promise.resolve([])),
  fs: {
    readFile: vi.fn(),
    writeFile: vi.fn(),
    stat: vi.fn(() => Promise.reject(new Error('File not found'))),
    readDirectory: vi.fn(() => Promise.resolve([])),
    delete: vi.fn(),
    rename: vi.fn(),
    createDirectory: vi.fn(() => Promise.resolve()),
  },
  asRelativePath: vi.fn((p: string) => p),
  onDidChangeTextDocument: vi.fn(() => ({ dispose: vi.fn() })),
};

export const commands = {
  registerCommand: vi.fn(() => ({ dispose: vi.fn() })),
  executeCommand: vi.fn(),
};

export const Uri = {
  file: vi.fn((path: string) => ({ fsPath: path, path, scheme: 'file' })),
  joinPath: vi.fn((base: { fsPath: string }, ...parts: string[]) => ({
    fsPath: [base.fsPath, ...parts].join('/'),
    path: [base.fsPath, ...parts].join('/'),
    scheme: 'file',
  })),
};

export const StatusBarAlignment = { Left: 1, Right: 2 };
export const FileType = { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 };
export const ThemeColor = vi.fn((id: string) => ({ id }));

export const EventEmitter = vi.fn(() => ({
  event: vi.fn(),
  fire: vi.fn(),
  dispose: vi.fn(),
}));

export const Disposable = {
  from: vi.fn(() => ({ dispose: vi.fn() })),
};
