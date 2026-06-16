import * as vscode from 'vscode';
import type { SymbolInfo, SymbolKind } from '../types/workspace';

/**
 * SymbolExtractor calls VS Code's native DocumentSymbolProvider command
 * and flattens the symbols hierarchy into relative offset Ranges.
 */
export class SymbolExtractor {
  /**
   * Triggers VS Code's document symbol extraction and maps ranges.
   */
  static async extract(uri: vscode.Uri, content: string): Promise<SymbolInfo[]> {
    try {
      const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
        'vscode.executeDocumentSymbolProvider',
        uri
      );

      if (!symbols || !Array.isArray(symbols)) {
        return [];
      }

      const flatSymbols: SymbolInfo[] = [];
      this.flattenSymbols(symbols, content, flatSymbols);
      return flatSymbols;
    } catch {
      // Provider may fail or not be registered for the specific file extension
      return [];
    }
  }

  private static flattenSymbols(
    symbols: vscode.DocumentSymbol[],
    content: string,
    result: SymbolInfo[],
    containerName?: string
  ): void {
    for (const sym of symbols) {
      const kindStr = this.mapSymbolKind(sym.kind);

      const startOffset = this.positionToOffset(content, sym.range.start);
      const endOffset = this.positionToOffset(content, sym.range.end);

      result.push({
        name: sym.name,
        kind: kindStr,
        range: { start: startOffset, end: endOffset },
        containerName,
      });

      if (sym.children && sym.children.length > 0) {
        this.flattenSymbols(sym.children, content, result, sym.name);
      }
    }
  }

  private static positionToOffset(text: string, position: vscode.Position): number {
    const lines = text.split(/\r?\n/);
    let offset = 0;
    const maxLine = Math.min(position.line, lines.length - 1);
    for (let i = 0; i < maxLine; i++) {
      offset += lines[i].length + 1; // +1 counts roughly for \n character
    }
    return offset + position.character;
  }

  private static mapSymbolKind(kind: vscode.SymbolKind): SymbolKind {
    switch (kind) {
      case vscode.SymbolKind.File:
        return 'file';
      case vscode.SymbolKind.Module:
        return 'module';
      case vscode.SymbolKind.Namespace:
        return 'namespace';
      case vscode.SymbolKind.Package:
        return 'package';
      case vscode.SymbolKind.Class:
        return 'class';
      case vscode.SymbolKind.Method:
        return 'method';
      case vscode.SymbolKind.Property:
        return 'property';
      case vscode.SymbolKind.Field:
        return 'field';
      case vscode.SymbolKind.Constructor:
        return 'constructor';
      case vscode.SymbolKind.Enum:
        return 'enum';
      case vscode.SymbolKind.Interface:
        return 'interface';
      case vscode.SymbolKind.Function:
        return 'function';
      case vscode.SymbolKind.Variable:
        return 'variable';
      case vscode.SymbolKind.Constant:
        return 'constant';
      case vscode.SymbolKind.String:
        return 'string';
      case vscode.SymbolKind.Number:
        return 'number';
      case vscode.SymbolKind.Boolean:
        return 'boolean';
      case vscode.SymbolKind.Array:
        return 'array';
      case vscode.SymbolKind.Object:
        return 'object';
      case vscode.SymbolKind.Key:
        return 'key';
      case vscode.SymbolKind.Null:
        return 'null';
      case vscode.SymbolKind.EnumMember:
        return 'enumMember';
      case vscode.SymbolKind.Struct:
        return 'struct';
      case vscode.SymbolKind.Event:
        return 'event';
      case vscode.SymbolKind.Operator:
        return 'operator';
      case vscode.SymbolKind.TypeParameter:
        return 'typeParameter';
      default:
        return 'variable';
    }
  }
}
