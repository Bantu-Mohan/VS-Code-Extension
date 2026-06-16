// ─── Workspace Indexing Types ─────────────────────────────────────────────────

export interface FileNode {
  id: string;               // stable hash of relative path
  relativePath: string;
  absolutePath: string;
  language: string;
  sizeBytes: number;
  lastModified: number;     // unix ms
  isIndexed: boolean;
  isEmbedded: boolean;
  symbols: SymbolInfo[];
  imports: string[];        // relative paths of imported files
  exports: string[];        // exported symbol names
  tokenEstimate: number;
}

export interface SymbolInfo {
  name: string;
  kind: SymbolKind;
  range: { start: number; end: number }; // character offsets
  containerName?: string;
}

export type SymbolKind =
  | 'file'
  | 'module'
  | 'namespace'
  | 'package'
  | 'class'
  | 'method'
  | 'property'
  | 'field'
  | 'constructor'
  | 'enum'
  | 'interface'
  | 'function'
  | 'variable'
  | 'constant'
  | 'string'
  | 'number'
  | 'boolean'
  | 'array'
  | 'object'
  | 'key'
  | 'null'
  | 'enumMember'
  | 'struct'
  | 'event'
  | 'operator'
  | 'typeParameter';

export interface WorkspaceMap {
  rootPath: string;
  files: Map<string, FileNode>;            // relativePath → FileNode
  importGraph: Map<string, Set<string>>;   // relativePath → Set<relativePath> (outgoing)
  reverseImportGraph: Map<string, Set<string>>; // relativePath → Set<relativePath> (incoming)
  languages: Map<string, number>;          // language → file count
  lastFullScan: number;
  totalFiles: number;
  indexedFiles: number;
  embeddedFiles: number;
}

export interface WorkspaceSummary {
  rootPath: string;
  fileCount: number;
  languages: string[];
  mainLanguage: string;
  mainFramework?: string;
  hasTests: boolean;
  hasDocs: boolean;
  packageManager?: 'npm' | 'yarn' | 'pnpm' | 'bun';
  description: string;
}

// ─── Dependency Analysis ──────────────────────────────────────────────────────

export interface PackageJson {
  name?: string;
  version?: string;
  description?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  scripts?: Record<string, string>;
  main?: string;
  types?: string;
}

export interface DependencyInfo {
  production: string[];
  development: string[];
  frameworks: string[];
  testFrameworks: string[];
  buildTools: string[];
}

// ─── Indexing Status ──────────────────────────────────────────────────────────

export type IndexingPhase = 'idle' | 'scanning' | 'extracting' | 'embedding' | 'complete' | 'error';

export interface IndexingStatus {
  phase: IndexingPhase;
  processed: number;
  total: number;
  startedAt?: number;
  completedAt?: number;
  error?: string;
}

// ─── Vector / Embedding Types ─────────────────────────────────────────────────

export interface EmbeddingRecord {
  fileId: string;       // FileNode.id
  chunkIndex: number;   // for large files split into chunks
  content: string;      // text that was embedded
  vector: Float32Array;
  tokenCount: number;
  createdAt: number;
}

export interface SimilarityResult {
  fileId: string;
  relativePath: string;
  score: number;        // 0–1 cosine similarity
  chunkContent: string;
}

// ─── Context Selection Scoring ────────────────────────────────────────────────

export interface FileScore {
  fileId: string;
  relativePath: string;
  scores: {
    bm25: number;
    recency: number;
    path: number;
    imports: number;
    symbol: number;
    semantic: number;
  };
  totalScore: number;
  tokenCount: number;
}
