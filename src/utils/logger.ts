import * as vscode from 'vscode';
import { secretRedactor } from './secretRedactor';


type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/**
 * Logger — VS Code OutputChannel wrapper with PAT-safe output.
 * All strings are passed through secretRedactor before being written to the channel.
 * Use this instead of console.log anywhere in the extension host.
 */
export class Logger {
  private static instance: Logger;
  private channel: vscode.OutputChannel;
  private level: LogLevel = 'info';

  private constructor() {
    this.channel = vscode.window.createOutputChannel('Cortex AI', { log: true });
  }

  static getInstance(): Logger {
    if (!Logger.instance) {
      Logger.instance = new Logger();
    }
    return Logger.instance;
  }

  setLevel(level: LogLevel): void {
    this.level = level;
  }

  debug(message: string): void {
    if (this.shouldLog('debug')) {
      this.write('DEBUG', message);
    }
  }

  info(message: string): void {
    if (this.shouldLog('info')) {
      this.write('INFO', message);
    }
  }

  warn(message: string): void {
    if (this.shouldLog('warn')) {
      this.write('WARN', message);
    }
  }

  error(message: string, error?: unknown): void {
    const detail = error instanceof Error ? ` | ${error.stack ?? error.message}` : '';
    this.write('ERROR', `${message}${detail}`);
  }

  show(): void {
    this.channel.show(true);
  }

  dispose(): void {
    this.channel.dispose();
  }

  private write(level: string, message: string): void {
    const safe = secretRedactor.redact(message);
    const timestamp = new Date().toISOString();
    this.channel.appendLine(`[${timestamp}] [${level}] ${safe}`);
  }

  private shouldLog(level: LogLevel): boolean {
    const levels: LogLevel[] = ['debug', 'info', 'warn', 'error'];
    return levels.indexOf(level) >= levels.indexOf(this.level);
  }
}
