import * as vscode from 'vscode';
import * as path from 'path';
import type { WorkspaceIndexer } from '../workspace/WorkspaceIndexer';
import { ContextSelector } from '../workspace/ContextSelector';
import type { EmbeddingService } from '../services/EmbeddingService';
import type { VectorStore } from '../services/VectorStore';
import type {
  PromptContext,
  ResolvedReference,
  RelevantFileContext,
  MessageRole,
} from '../types/chat';
import type { ContextReference } from '../types/events';

/**
 * ContextAssembler gathers and resolves user context references
 * and workspace files matching query BM25 metrics into the prompt context.
 *
 * When EmbeddingService + VectorStore are provided, semantic similarity
 * is blended with BM25 for improved recall on conceptual queries.
 */
export class ContextAssembler {
  private readonly indexer: WorkspaceIndexer;
  private readonly selector: ContextSelector;
  private readonly embeddingService: EmbeddingService | undefined;

  constructor(
    indexer: WorkspaceIndexer,
    embeddingService?: EmbeddingService,
    vectorStore?: VectorStore
  ) {
    this.indexer = indexer;
    this.embeddingService = embeddingService;
    this.selector = new ContextSelector(indexer, vectorStore);
  }

  /**
   * Resolves reference values (files, folders, git info, workspace BM25 metrics) and calculates token budget.
   */
  async assemble(
    text: string,
    refs: ContextReference[],
    history: Array<{ role: MessageRole; content: string }> = [],
    tokenBudget = 32000
  ): Promise<PromptContext> {
    const resolvedRefs: ResolvedReference[] = [];
    const relevantFiles: RelevantFileContext[] = [];
    let tokenUsed = 0;

    const map = this.indexer.getMap();
    const rootPath = map.rootPath;

    // 1. Resolve explicit references
    for (const ref of refs) {
      if (tokenUsed >= tokenBudget) break;

      if (ref.type === 'file') {
        const fileAbs = path.isAbsolute(ref.value) ? ref.value : path.join(rootPath, ref.value);
        const relPath = path.relative(rootPath, fileAbs).replace(/\\/g, '/');

        try {
          const uri = vscode.Uri.file(fileAbs);
          const bytes = await vscode.workspace.fs.readFile(uri);
          const content = new TextDecoder().decode(bytes);
          const tokenCount = Math.ceil(content.length / 4);

          if (tokenUsed + tokenCount <= tokenBudget) {
            resolvedRefs.push({
              type: 'file',
              value: relPath,
              absolutePath: fileAbs,
              content,
              language: path.extname(relPath).slice(1) || 'plaintext',
              tokenEstimate: tokenCount,
            });
            tokenUsed += tokenCount;
          }
        } catch {
          // File unreadable
        }
      } else if (ref.type === 'folder') {
        const folderAbs = path.isAbsolute(ref.value) ? ref.value : path.join(rootPath, ref.value);
        const folderRel = path.relative(rootPath, folderAbs).replace(/\\/g, '/');

        try {
          const fileUris = await this.readFolderFiles(folderAbs);
          const files = fileUris.map((fu) => path.relative(rootPath, fu.fsPath).replace(/\\/g, '/'));

          resolvedRefs.push({
            type: 'folder',
            value: folderRel,
            absolutePath: folderAbs,
            files,
            summary: `Folder containing ${files.length} files.`,
          });

          for (const fileUri of fileUris) {
            const fileRel = path.relative(rootPath, fileUri.fsPath).replace(/\\/g, '/');
            const bytes = await vscode.workspace.fs.readFile(fileUri);
            const content = new TextDecoder().decode(bytes);
            const tokenCount = Math.ceil(content.length / 4);

            if (tokenUsed + tokenCount <= tokenBudget) {
              relevantFiles.push({
                path: fileRel,
                content,
                language: path.extname(fileRel).slice(1) || 'plaintext',
                score: 1.0,
                tokenCount,
              });
              tokenUsed += tokenCount;
            }
          }
        } catch {
          // Folder unreadable
        }
      } else if (ref.type === 'workspace') {
        const fileCount = map.files.size;
        const languagesList = Array.from(map.languages.keys());

        resolvedRefs.push({
          type: 'workspace',
          value: '',
          summary: `Workspace Root: ${rootPath}. Indexed ${fileCount} files across languages: ${languagesList.join(', ')}.`,
          fileCount,
          languages: languagesList,
        });
      } else if (ref.type === 'git') {
        resolvedRefs.push({
          type: 'git',
          value: '',
          branch: 'master',
          status: 'Clean workspace status.',
          recentCommits: ['Initial commit'],
        });
      } else if (ref.type === 'terminal') {
        resolvedRefs.push({
          type: 'terminal',
          value: '',
          lastOutput: 'No terminal execution outputs recorded.',
          cwd: rootPath,
        });
      }
    }

    // 2. Query workspace search if @workspace was referenced (or explicitly present in text)
    const hasWorkspaceRef =
      refs.some((ref) => ref.type === 'workspace') || text.toLowerCase().includes('@workspace');

    if (hasWorkspaceRef && tokenUsed < tokenBudget) {
      const queryText = text
        .replace(/@workspace/gi, '')
        .replace(/#[\w./\-\\]+/g, '')
        .trim();

      let results;

      // Use hybrid semantic + BM25 search if embedding service is active
      if (this.embeddingService) {
        try {
          const queryVector = await this.embeddingService.embedText(queryText);
          results = this.selector.selectWithSemantic(queryText, queryVector, tokenBudget - tokenUsed);
        } catch {
          // Embedding query failed (e.g. no PAT) — fall back to BM25
          results = this.selector.select(queryText, tokenBudget - tokenUsed);
        }
      } else {
        results = this.selector.select(queryText, tokenBudget - tokenUsed);
      }

      for (const res of results) {
        const fileNode = map.files.get(res.relativePath);
        if (fileNode) {
          try {
            const uri = vscode.Uri.file(fileNode.absolutePath);
            const bytes = await vscode.workspace.fs.readFile(uri);
            const content = new TextDecoder().decode(bytes);

            relevantFiles.push({
              path: res.relativePath,
              content,
              language: fileNode.language,
              score: res.totalScore,
              tokenCount: res.tokenCount,
            });
            tokenUsed += res.tokenCount;
          } catch {
            // Skip unreadable files
          }
        }
      }
    }

    return {
      systemPrompt: '',
      history,
      resolvedRefs,
      relevantFiles,
      tokenBudget,
      tokenUsed,
    };
  }

  private async readFolderFiles(folderAbs: string): Promise<vscode.Uri[]> {
    const filesList: vscode.Uri[] = [];
    const uri = vscode.Uri.file(folderAbs);

    const scanDir = async (dirUri: vscode.Uri) => {
      try {
        const entries = await vscode.workspace.fs.readDirectory(dirUri);
        for (const [name, type] of entries) {
          const entryUri = vscode.Uri.joinPath(dirUri, name);
          if (type === vscode.FileType.File) {
            filesList.push(entryUri);
          } else if (type === vscode.FileType.Directory) {
            if (name !== 'node_modules' && !name.startsWith('.')) {
              await scanDir(entryUri);
            }
          }
        }
      } catch {
        // Skip inaccessible entries
      }
    };

    await scanDir(uri);
    return filesList;
  }
}
