import type { WorkspaceIndexer } from './WorkspaceIndexer';
import type { EmbeddingService } from '../services/EmbeddingService';
import type { VectorStore } from '../services/VectorStore';
import { Logger } from '../utils/logger';

const logger = Logger.getInstance();

/** Maximum number of files to embed in a single pipeline run.
 *  Acts as a safety cap for very large workspaces to avoid excessive API cost. */
const MAX_FILES_TO_EMBED = 500;

/**
 * EmbeddingPipeline — orchestrates the embedding of all indexed workspace files.
 *
 * Sits between WorkspaceIndexer (BM25, metadata) and VectorStore (semantic vectors).
 * Reads file contents via an injected fileReader so it stays testable outside VS Code.
 *
 * Workflow:
 * 1. Iterate WorkspaceIndexer.getMap().files
 * 2. Skip files already marked isEmbedded = true (incremental safety)
 * 3. Read file content via fileReader
 * 4. Call EmbeddingService.embedFile() to chunk + embed
 * 5. Store resulting EmbeddingRecords in VectorStore
 * 6. Mark FileNode.isEmbedded = true, increment workspaceMap.embeddedFiles
 */
export class EmbeddingPipeline {
  private readonly embeddingService: EmbeddingService;
  private readonly vectorStore: VectorStore;
  private readonly fileReader: (absPath: string) => Promise<string>;

  /**
   * @param embeddingService — generates Float32Array embeddings
   * @param vectorStore — stores embedding records for similarity search
   * @param fileReader — reads file content from disk (injectable for testing)
   */
  constructor(
    embeddingService: EmbeddingService,
    vectorStore: VectorStore,
    fileReader: (absPath: string) => Promise<string>
  ) {
    this.embeddingService = embeddingService;
    this.vectorStore = vectorStore;
    this.fileReader = fileReader;
  }

  // ─── Full Workspace Embedding ──────────────────────────────────────────────

  /**
   * Embed all indexed (but not yet embedded) files in the workspace.
   *
   * @param indexer — the WorkspaceIndexer to pull file list from
   * @param onProgress — optional callback after each file is processed (embedded or skipped)
   */
  async runForAll(
    indexer: WorkspaceIndexer,
    onProgress?: (processed: number, total: number) => void
  ): Promise<void> {
    const map = indexer.getMap();
    const allFiles = Array.from(map.files.entries());

    // Only embed files not yet embedded, prioritise smaller files first
    const toEmbed = allFiles
      .filter(([, node]) => !node.isEmbedded)
      .sort(([, a], [, b]) => a.sizeBytes - b.sizeBytes)
      .slice(0, MAX_FILES_TO_EMBED);

    const total = toEmbed.length;
    let processed = 0;

    logger.info(`[EmbeddingPipeline] Starting embedding of ${total} files (${allFiles.length} total indexed)`);

    for (const [relPath, fileNode] of toEmbed) {
      await this.runForFile(fileNode.id, relPath, fileNode.absolutePath, indexer);
      processed++;
      onProgress?.(processed, total);
    }

    logger.info(`[EmbeddingPipeline] Embedding complete. ${map.embeddedFiles} files embedded.`);
  }

  // ─── Single File Embedding ─────────────────────────────────────────────────

  /**
   * Embed a single file and upsert it into the VectorStore.
   * Marks the FileNode as isEmbedded = true on success.
   *
   * Safe to call multiple times — old chunks for this fileId are replaced.
   */
  async runForFile(
    fileId: string,
    relPath: string,
    absPath: string,
    indexer: WorkspaceIndexer
  ): Promise<void> {
    const map = indexer.getMap();
    const fileNode = map.files.get(relPath);

    try {
      const content = await this.fileReader(absPath);
      if (!content || content.trim().length === 0) {
        logger.debug(`[EmbeddingPipeline] Skipping empty file: ${relPath}`);
        return;
      }

      // Remove stale vectors before adding fresh ones
      this.vectorStore.deleteByFileId(fileId);

      const records = await this.embeddingService.embedFile(fileId, content);

      for (const record of records) {
        this.vectorStore.add(record, relPath);
      }

      // Mark as embedded in the workspace map
      if (fileNode) {
        fileNode.isEmbedded = true;
        map.embeddedFiles = (map.embeddedFiles ?? 0) + 1;
      }

      logger.debug(`[EmbeddingPipeline] Embedded "${relPath}" → ${records.length} chunk(s)`);
    } catch (error) {
      // Log and continue — semantic search degrades gracefully to BM25-only
      logger.warn(`[EmbeddingPipeline] Failed to embed "${relPath}": ${String(error)}`);
    }
  }
}
