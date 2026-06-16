import type { FileNode, WorkspaceMap as IWorkspaceMap } from '../types/workspace';

/**
 * WorkspaceMap maintains the in-memory graph structure of files,
 * languages, and imports of the active workspace.
 */
export class WorkspaceMap implements IWorkspaceMap {
  rootPath: string;
  files: Map<string, FileNode> = new Map();
  importGraph: Map<string, Set<string>> = new Map();
  reverseImportGraph: Map<string, Set<string>> = new Map();
  languages: Map<string, number> = new Map();
  lastFullScan = 0;
  totalFiles = 0;
  indexedFiles = 0;
  embeddedFiles = 0;

  constructor(rootPath: string) {
    this.rootPath = rootPath;
  }

  /**
   * Resets the maps and metrics.
   */
  clear(): void {
    this.files.clear();
    this.importGraph.clear();
    this.reverseImportGraph.clear();
    this.languages.clear();
    this.lastFullScan = 0;
    this.totalFiles = 0;
    this.indexedFiles = 0;
    this.embeddedFiles = 0;
  }
}
