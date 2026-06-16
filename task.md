# Cortex AI — Build Task Tracker

## Milestone 1 — Foundation & Config
- [/] Project scaffolding: folder structure, tooling, CI
- [ ] `GitHubModelsConfig` — centralized URL management
- [ ] `SecretStore` + PAT setup flow
- [ ] `ModelRegistry` (JSON-driven approved list)
- [ ] `IModelProvider` interface
- [ ] `GitHubModelsProvider` (non-streaming, uses Config)
- [ ] `RateLimitHandler`
- [ ] React Webview skeleton + postMessage typed bridge
- [ ] `StatusBarProvider`

## Milestone 2 — Chat MVP + Streaming
- [ ] `ChatSession` + `StreamingHandler`
- [ ] `MarkdownRenderer` + `CodeBlock` + copy action
- [ ] `ChatHistory`
- [ ] Stop generation + regenerate
- [ ] `ModelSelector`
- [ ] `SlashCommandParser` + `SlashMenu`
- [ ] `ReferenceParser` + `ContextPill`

## Milestone 3 — Workspace Indexing (BM25)
- [ ] `FileScanner`
- [ ] `WorkspaceMap`
- [ ] `SymbolExtractor`
- [ ] `DependencyAnalyzer`
- [ ] `IncrementalIndexer`
- [ ] `ContextSelector` v1 (BM25 + path + symbol)

## Milestone 4 — Semantic RAG Layer
- [ ] `EmbeddingService`
- [ ] `VectorStore` (SQLite)
- [ ] `SemanticRetriever`
- [ ] `ContextSelector` v2 (5-signal ranking)
- [ ] Background embedding worker

## Milestone 5 — Code Assistance Commands
- [ ] Slash command implementations
- [ ] Editor context menu
- [ ] `@terminal` / `@git` reference resolution
- [ ] `CommitAgent`

## Milestone 6 — Tool Registry + Agent Core
- [ ] `IAgentTool` + `ToolRegistry`
- [ ] Read/List/Search tools (no approval)
- [ ] Create/Edit/Run tools (approval required)
- [ ] `streamToolCompletion` in provider
- [ ] `ToolCallBubble` Webview component

## Milestone 7 — Agent Loop (PEOR)
- [ ] `AgentMemory` + `TaskState` + `ExecutionContext`
- [ ] `AgentOrchestrator` PEOR state machine
- [ ] `PlanGenerator` + `Replanner`
- [ ] Agent UI components

## Milestone 8 — Diff Review + File Apply
- [ ] `DiffService` (native vscode.diff)
- [ ] `DiffReviewPanel` + `FileDiffCard`
- [ ] `ApprovalBar`
- [ ] `FileService` (backup + apply + undo)

## Milestone 9 — Terminal Integration
- [ ] `TerminalManager`
- [ ] `CommandSuggester` + `CommandExplainer`
- [ ] Command suggestion card (Run button only)

## Milestone 10 — Polish, Tests & Release
- [ ] Full Vitest unit tests
- [ ] Integration tests
- [ ] Playwright E2E tests
- [ ] README + Marketplace assets
- [ ] CI matrix (Win/Mac/Linux)
- [ ] VSIX validation + publish
