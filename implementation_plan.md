# GitHub Copilot-Style VS Code Extension: Production Architecture Plan

> **Extension Name:** `Cortex` — AI-Powered Developer Copilot for VS Code  
> **Provider:** GitHub Models API (PAT-based, no backend server)  
> **Stack:** TypeScript · React · Vite · Zustand · VS Code Extension API

---

## Overview

Cortex is a production-grade, open-source VS Code extension that delivers a GitHub Copilot Chat–like experience using GitHub Models and a user-supplied Personal Access Token (PAT). It requires no external backend, no Docker, and no browser OAuth flow. All intelligence lives inside the extension process and a sandboxed Webview.

---

## Open Questions

> [!IMPORTANT]
> **Extension Name**: The plan uses "Cortex" as the working name. Confirm or provide a preferred name.

> [!IMPORTANT]
> **Approved Model List**: GitHub Models currently exposes `gpt-4o`, `gpt-4o-mini`, `Meta-Llama-3.1-405B-Instruct`, `Mistral-large`, `Phi-3-medium`, `Cohere-command-r-plus`, and others. Should we hard-code a curated short list (e.g., GPT-4o, GPT-4o-mini, Llama 3.1) or pull the approved list from a version-controlled JSON manifest inside the extension?

> [!IMPORTANT]
> **Workspace Indexing Depth**: For large monorepos (>100k files), full symbol extraction will be slow. Should the initial release cap indexing at configurable file-count/size limits with a user-visible progress indicator, or implement a background worker with VS Code's `worker_threads`?

> [!NOTE]
> **Testing targets**: Plan includes Vitest for unit/integration and the VS Code Extension Test Runner for e2e. Do you want Playwright for Webview UI testing as well?

---

## Proposed Changes

### 1. Repository & Project Scaffolding

#### [NEW] Root project structure

```
cortex-vscode/                          ← GitHub repo root
├── .github/
│   ├── workflows/
│   │   ├── ci.yml                      ← Lint + Test + Build
│   │   ├── release.yml                 ← vsce publish on tag
│   │   └── codeql.yml                  ← Security scanning
│   ├── ISSUE_TEMPLATE/
│   └── PULL_REQUEST_TEMPLATE.md
├── src/                                ← Extension source
├── webview-ui/                         ← React/Vite Webview
├── test/                               ← All tests
├── scripts/                            ← Dev tooling
├── docs/                               ← Architecture docs
├── .vscode/                            ← Extension launch config
├── package.json                        ← Extension manifest
├── tsconfig.json
├── tsconfig.webview.json
├── vite.config.ts                      ← Webview build
├── esbuild.config.mjs                  ← Extension build
├── .eslintrc.cjs
├── .prettierrc
├── vitest.config.ts
├── CHANGELOG.md
├── LICENSE (MIT)
└── README.md
```

---

### 2. Extension Source (`src/`)

#### Module Responsibilities

```
src/
├── extension.ts                  ← Entry point: activate/deactivate
│
├── extension/
│   ├── commands/                 ← VS Code command registrations
│   │   ├── chatCommands.ts       ← Open chat, new conversation
│   │   ├── codeCommands.ts       ← Explain, refactor, fix, tests, docs
│   │   ├── agentCommands.ts      ← Run agent, apply changes
│   │   └── terminalCommands.ts   ← Insert command, run command
│   │
│   ├── providers/                ← VS Code API providers
│   │   ├── ChatViewProvider.ts   ← WebviewViewProvider for sidebar
│   │   ├── DiffEditorProvider.ts ← Custom diff preview editor
│   │   ├── StatusBarProvider.ts  ← Model name + token usage
│   │   └── HoverProvider.ts      ← Inline AI hover hints
│   │
│   └── views/
│       ├── ChatPanel.ts          ← Manages webview lifecycle
│       ├── DiffPanel.ts          ← Batch diff review panel
│       └── WelcomePanel.ts       ← Onboarding + PAT setup
│
├── chat/
│   ├── ChatSession.ts            ← Conversation state machine
│   ├── ChatHistory.ts            ← Persist/restore history
│   ├── MessageFormatter.ts       ← Normalize model I/O
│   ├── ContextAssembler.ts       ← Assemble prompt context
│   └── StreamingHandler.ts       ← SSE stream → webview events
│
├── agents/
│   ├── AgentOrchestrator.ts      ← Plans → Steps → Actions
│   ├── PlanGenerator.ts          ← LLM → structured plan JSON
│   ├── FileChangeAgent.ts        ← Creates file change proposals
│   ├── RefactorAgent.ts          ← Multi-file refactor proposals
│   ├── TestGeneratorAgent.ts     ← Unit test generation
│   ├── DocAgent.ts               ← JSDoc/docstring generation
│   ├── CommitAgent.ts            ← Commit message generation
│   └── actions/
│       ├── CreateFileAction.ts
│       ├── EditFileAction.ts
│       ├── RenameFileAction.ts
│       └── DeleteFileAction.ts
│
├── workspace/
│   ├── WorkspaceIndexer.ts       ← Orchestrates indexing pipeline
│   ├── FileScanner.ts            ← Glob-based file discovery
│   ├── SymbolExtractor.ts        ← TS/JS/Python symbol extraction
│   ├── DependencyAnalyzer.ts     ← package.json, imports analysis
│   ├── WorkspaceMap.ts           ← In-memory workspace graph
│   ├── ContextSelector.ts        ← Relevance scoring → top-K files
│   └── IncrementalIndexer.ts     ← File watcher → delta updates
│
├── terminal/
│   ├── TerminalManager.ts        ← VS Code Terminal API wrapper
│   ├── CommandSuggester.ts       ← LLM → terminal command
│   └── CommandExplainer.ts       ← Explain what a command does
│
├── storage/
│   ├── SecretStore.ts            ← VS Code SecretStorage wrapper
│   ├── StateStore.ts             ← ExtensionContext.globalState
│   └── WorkspaceState.ts         ← ExtensionContext.workspaceState
│
├── models/
│   ├── IModelProvider.ts         ← Abstract provider interface
│   ├── GitHubModelsProvider.ts   ← GitHub Models implementation
│   ├── ModelRegistry.ts          ← Approved model manifest
│   ├── ModelSelector.ts          ← User-facing model picker
│   └── RateLimitHandler.ts       ← Retry + back-off logic
│
├── services/
│   ├── DiffService.ts            ← Git diff computation
│   ├── FileService.ts            ← Safe file read/write/delete
│   ├── GitService.ts             ← Git metadata (branch, log)
│   └── TelemetryService.ts       ← Anonymous usage telemetry (opt-in)
│
├── utils/
│   ├── logger.ts                 ← VS Code OutputChannel logger
│   ├── pathUtils.ts              ← Workspace-relative path helpers
│   ├── tokenCounter.ts           ← Approx. token budget estimation
│   ├── secretRedactor.ts         ← Strip secrets from log output
│   └── retryAsync.ts             ← Generic retry utility
│
└── types/
    ├── chat.ts                   ← Message, Conversation, Role
    ├── agent.ts                  ← Plan, Step, Action, FileChange
    ├── workspace.ts              ← WorkspaceMap, FileNode, Symbol
    ├── models.ts                 ← ModelInfo, ModelCapabilities
    └── events.ts                 ← Webview ↔ Extension message types
```

---

### 3. Webview UI (`webview-ui/`)

#### [NEW] React + Vite Webview structure

```
webview-ui/
├── src/
│   ├── main.tsx                  ← Vite entry
│   ├── App.tsx                   ← Root router (Chat / Diff / Welcome)
│   │
│   ├── components/
│   │   ├── chat/
│   │   │   ├── ChatContainer.tsx      ← Main chat shell
│   │   │   ├── MessageList.tsx        ← Virtualized message feed
│   │   │   ├── MessageBubble.tsx      ← User / assistant bubble
│   │   │   ├── MarkdownRenderer.tsx   ← react-markdown + syntax highlight
│   │   │   ├── CodeBlock.tsx          ← Copy button, language badge
│   │   │   ├── ChatInput.tsx          ← Textarea + context pills
│   │   │   ├── ContextPill.tsx        ← #file / #folder tag chip
│   │   │   ├── StreamingIndicator.tsx ← Animated typing dots
│   │   │   └── ActionBar.tsx          ← Regenerate / Stop / Copy
│   │   │
│   │   ├── diff/
│   │   │   ├── DiffReviewPanel.tsx    ← Batch change review
│   │   │   ├── FileDiffCard.tsx       ← Single-file diff card
│   │   │   ├── DiffViewer.tsx         ← Monaco-based inline diff
│   │   │   └── ApprovalBar.tsx        ← Approve / Reject / Undo
│   │   │
│   │   ├── agent/
│   │   │   ├── PlanViewer.tsx         ← Execution plan accordion
│   │   │   ├── StepCard.tsx           ← Individual step status
│   │   │   └── ProgressTimeline.tsx   ← Agent run timeline
│   │   │
│   │   ├── settings/
│   │   │   ├── TokenSetup.tsx         ← PAT input + validation
│   │   │   └── ModelPicker.tsx        ← Dropdown of approved models
│   │   │
│   │   └── shared/
│   │       ├── VSCodeButton.tsx       ← VS Code design system button
│   │       ├── VSCodeBadge.tsx
│   │       ├── Spinner.tsx
│   │       └── ErrorBanner.tsx
│   │
│   ├── store/
│   │   ├── chatStore.ts          ← Zustand: messages, streaming state
│   │   ├── agentStore.ts         ← Zustand: plan, steps, diffs
│   │   ├── settingsStore.ts      ← Zustand: model, config
│   │   └── workspaceStore.ts     ← Zustand: workspace map summary
│   │
│   ├── hooks/
│   │   ├── useVSCodeAPI.ts       ← acquireVsCodeApi() singleton
│   │   ├── useMessageBus.ts      ← window.addEventListener bridge
│   │   ├── useStreaming.ts       ← SSE chunk accumulator
│   │   └── useContextPicker.ts   ← #mention tokenizer
│   │
│   ├── lib/
│   │   ├── markdownConfig.ts     ← react-markdown plugins setup
│   │   ├── syntaxTheme.ts        ← VS Code dark/light token theme
│   │   └── messageTypes.ts       ← Shared webview ↔ host types
│   │
│   └── styles/
│       ├── globals.css           ← VS Code CSS variables
│       ├── chat.css
│       ├── diff.css
│       └── animations.css
│
├── index.html
├── vite.config.ts
└── tsconfig.json
```

---

### 4. Extension Manifest (`package.json`) — Key Contribution Points

```json
{
  "name": "cortex-ai",
  "displayName": "Cortex AI",
  "description": "GitHub Copilot-style AI assistant powered by GitHub Models",
  "version": "0.1.0",
  "engines": { "vscode": "^1.90.0" },
  "categories": ["AI", "Chat", "Other"],
  "activationEvents": ["onStartupFinished"],
  "main": "./dist/extension.js",
  "contributes": {
    "viewsContainers": {
      "activitybar": [{
        "id": "cortex-ai",
        "title": "Cortex AI",
        "icon": "resources/icons/cortex.svg"
      }]
    },
    "views": {
      "cortex-ai": [
        { "type": "webview", "id": "cortex.chatView", "name": "Chat" },
        { "type": "webview", "id": "cortex.diffView", "name": "Changes" }
      ]
    },
    "commands": [
      { "command": "cortex.openChat", "title": "Cortex: Open Chat" },
      { "command": "cortex.explainCode", "title": "Cortex: Explain Code" },
      { "command": "cortex.refactorCode", "title": "Cortex: Refactor Code" },
      { "command": "cortex.fixBug", "title": "Cortex: Fix Bug" },
      { "command": "cortex.generateTests", "title": "Cortex: Generate Tests" },
      { "command": "cortex.generateDocs", "title": "Cortex: Generate Docs" },
      { "command": "cortex.generateCommit", "title": "Cortex: Generate Commit Message" },
      { "command": "cortex.runAgent", "title": "Cortex: Run Agent" },
      { "command": "cortex.applyChanges", "title": "Cortex: Apply Approved Changes" },
      { "command": "cortex.undoChanges", "title": "Cortex: Undo Last Changes" },
      { "command": "cortex.setToken", "title": "Cortex: Set GitHub PAT" },
      { "command": "cortex.selectModel", "title": "Cortex: Select Model" },
      { "command": "cortex.indexWorkspace", "title": "Cortex: Re-index Workspace" }
    ],
    "menus": {
      "editor/context": [
        { "command": "cortex.explainCode", "group": "cortex@1", "when": "editorHasSelection" },
        { "command": "cortex.refactorCode", "group": "cortex@2", "when": "editorHasSelection" },
        { "command": "cortex.fixBug", "group": "cortex@3", "when": "editorHasSelection" },
        { "command": "cortex.generateTests", "group": "cortex@4", "when": "editorHasSelection" }
      ]
    },
    "keybindings": [
      { "command": "cortex.openChat", "key": "ctrl+shift+i", "mac": "cmd+shift+i" }
    ],
    "configuration": {
      "title": "Cortex AI",
      "properties": {
        "cortex.selectedModel": {
          "type": "string",
          "default": "gpt-4o",
          "description": "The GitHub Model to use for completions"
        },
        "cortex.maxContextFiles": {
          "type": "number",
          "default": 10,
          "description": "Max files included in context per request"
        },
        "cortex.indexingEnabled": {
          "type": "boolean",
          "default": true,
          "description": "Enable automatic workspace indexing"
        },
        "cortex.telemetryEnabled": {
          "type": "boolean",
          "default": false,
          "description": "Send anonymous usage telemetry (opt-in)"
        }
      }
    }
  }
}
```

---

### 5. Architecture Diagrams

#### 5.1 — High-Level System Architecture

```mermaid
graph TB
    subgraph VS_Code["VS Code Host Process"]
        EXT["extension.ts\n(activate)"]
        CMD["Commands\nRegistry"]
        PRV["Providers\n(Chat/Diff/Hover)"]
        
        subgraph Core_Modules
            CHAT["Chat\nSession"]
            AGENT["Agent\nOrchestrator"]
            WS["Workspace\nIndexer"]
            TERM["Terminal\nManager"]
        end
        
        subgraph Services
            MDL["GitHub Models\nProvider"]
            DIFF["Diff\nService"]
            FILE["File\nService"]
            SEC["Secret\nStore"]
        end
    end

    subgraph Webview["Webview (sandboxed iframe)"]
        REACT["React App\n(Vite build)"]
        ZUS["Zustand\nStores"]
        UI_CHAT["Chat UI"]
        UI_DIFF["Diff Review UI"]
        UI_AGENT["Agent Plan UI"]
    end

    GH["GitHub Models API\nhttps://models.inference.ai.azure.com"]

    EXT --> CMD
    EXT --> PRV
    PRV --> REACT
    REACT <--> |"postMessage\n(type-safe events)"| PRV
    ZUS --> UI_CHAT
    ZUS --> UI_DIFF
    ZUS --> UI_AGENT
    CHAT --> MDL
    AGENT --> MDL
    MDL -->|"PAT Bearer Token\nSSE Streaming"| GH
    CHAT --> WS
    AGENT --> FILE
    AGENT --> DIFF
    SEC --> MDL
```

#### 5.2 — Chat Message Data Flow

```mermaid
sequenceDiagram
    participant U as User (Webview)
    participant WV as ChatPanel (Extension)
    participant CA as ContextAssembler
    participant WI as WorkspaceIndexer
    participant MP as GitHubModelsProvider
    participant GH as GitHub Models API

    U->>WV: sendMessage({text, contextRefs})
    WV->>CA: assemble(message, contextRefs)
    CA->>WI: getRelevantFiles(message)
    WI-->>CA: [FileNode[], SymbolMap]
    CA-->>WV: PromptContext{systemPrompt, history, context}
    WV->>MP: streamCompletion(context)
    MP->>GH: POST /chat/completions (SSE)
    loop Streaming Chunks
        GH-->>MP: data: {delta: ...}
        MP-->>WV: onChunk(delta)
        WV-->>U: postMessage({type:'chunk', delta})
    end
    GH-->>MP: data: [DONE]
    MP-->>WV: onComplete()
    WV-->>U: postMessage({type:'complete'})
```

#### 5.3 — Agent Workflow

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Planning: User triggers agent
    Planning --> PlanReview: Plan generated (JSON)
    PlanReview --> Generating: User approves plan
    PlanReview --> Idle: User rejects
    Generating --> DiffPreview: File changes proposed
    DiffPreview --> Applying: User approves all diffs
    DiffPreview --> DiffPreview: User rejects individual files
    DiffPreview --> Idle: User cancels
    Applying --> Done: Changes applied
    Done --> Idle: Session complete
    Done --> Applying: Undo triggered
```

#### 5.4 — Workspace Indexing Pipeline

```mermaid
flowchart LR
    A["Workspace Open\n(onStartupFinished)"] --> B["FileScanner\nglob patterns"]
    B --> C{File Count\n> Limit?}
    C -->|Yes| D["Apply Heuristics\n(src/ priority, .gitignore)"]
    C -->|No| E["Full Scan"]
    D --> F["SymbolExtractor\n(TS Language Server)"]
    E --> F
    F --> G["DependencyAnalyzer\n(package.json, imports)"]
    G --> H["WorkspaceMap\n(In-memory graph)"]
    H --> I["IncrementalIndexer\n(FileSystemWatcher)"]
    I -->|File changed| F
    H --> J["ContextSelector\n(BM25 + cosine sim)"]
    J --> K["Top-K files\nfor prompt"]
```

#### 5.5 — Security Data Flow

```mermaid
flowchart TD
    U["User types PAT"] --> SS["SecretStore.set()\nVS Code SecretStorage\n(OS keychain)"]
    SS --> MP["GitHubModelsProvider"]
    MP --> SR["secretRedactor\n(strip from logs)"]
    SR --> LOG["OutputChannel\n(safe logs)"]
    MP --> HDR["Authorization: Bearer &lt;PAT&gt;\nHTTPS only"]
    HDR --> GH["GitHub Models API"]
    
    subgraph "NEVER exposed to"
        WV["Webview"]
        EXT_OUT["Extension output"]
        FS["File system"]
    end
```

#### 5.6 — Webview ↔ Extension Message Bus

```mermaid
flowchart LR
    subgraph Webview
        UI["React Components"]
        HOOK["useMessageBus hook"]
        UI --> HOOK
    end
    subgraph Extension
        PRV["ChatViewProvider"]
        HANDLER["Message Dispatcher"]
        PRV --> HANDLER
    end
    HOOK -->|"panel.postMessage(msg)"| PRV
    HANDLER -->|"webview.postMessage(msg)"| HOOK
    
    note1["All messages are typed:\ntype WebviewMessage =\n  | SendMessage\n  | StopGeneration\n  | ApplyChanges\n  | ..."]
```

---

### 6. GitHub Models Provider Interface

```typescript
// src/models/IModelProvider.ts
export interface StreamChunk {
  delta: string;
  done: boolean;
  usage?: { promptTokens: number; completionTokens: number };
}

export interface CompletionRequest {
  model: string;
  messages: ChatMessage[];
  maxTokens?: number;
  temperature?: number;
  systemPrompt?: string;
}

export interface IModelProvider {
  readonly providerId: string;
  validateCredentials(): Promise<{ valid: boolean; error?: string }>;
  listModels(): Promise<ModelInfo[]>;
  streamCompletion(
    request: CompletionRequest,
    onChunk: (chunk: StreamChunk) => void,
    signal: AbortSignal
  ): Promise<void>;
}
```

```typescript
// src/models/ModelRegistry.ts — Approved model manifest
export const APPROVED_MODELS: ModelInfo[] = [
  { id: 'gpt-4o',                    name: 'GPT-4o',                    contextWindow: 128000, vendor: 'OpenAI'    },
  { id: 'gpt-4o-mini',               name: 'GPT-4o Mini',               contextWindow: 128000, vendor: 'OpenAI'    },
  { id: 'Meta-Llama-3.1-405B-Instruct', name: 'Llama 3.1 405B',         contextWindow: 128000, vendor: 'Meta'      },
  { id: 'Meta-Llama-3.1-70B-Instruct',  name: 'Llama 3.1 70B',          contextWindow: 128000, vendor: 'Meta'      },
  { id: 'Mistral-large-2407',         name: 'Mistral Large',             contextWindow: 128000, vendor: 'Mistral'   },
  { id: 'Phi-3.5-MoE-instruct',       name: 'Phi 3.5 MoE',              contextWindow: 128000, vendor: 'Microsoft' },
  { id: 'Cohere-command-r-plus-08-2024', name: 'Cohere Command R+',      contextWindow: 128000, vendor: 'Cohere'   },
];
```

---

### 7. Security Design

| Concern | Mitigation |
|---|---|
| PAT storage | `vscode.SecretStorage` (OS keychain — never written to disk) |
| PAT in logs | `secretRedactor` strips Bearer token from all log strings |
| PAT in Webview | PAT is **never** sent to the Webview; only extension host calls the API |
| File operations | All paths validated against `vscode.workspace.workspaceFolders` boundary |
| Webview CSP | `Content-Security-Policy` set on every webview panel; no inline scripts |
| Input validation | All `#file`/`#folder` references validated to be inside workspace |
| Arbitrary endpoints | Model endpoint hardcoded to `https://models.inference.ai.azure.com`; no custom URL setting |
| Auto-execution | Terminal commands are **inserted only**, never auto-executed |
| File changes | Applied only after explicit user approval in diff UI |
| Secret in history | Chat history serialized without any credential strings |

---

### 8. Implementation Roadmap

#### Milestone 1 — Foundation (Weeks 1–2)
- [ ] Project scaffolding (monorepo structure, tooling, CI)
- [ ] Extension manifest + activation
- [ ] SecretStore + PAT setup flow (WelcomePanel)
- [ ] ModelRegistry + IModelProvider interface
- [ ] GitHubModelsProvider (non-streaming first)
- [ ] Basic ChatSession (no history, no streaming)
- [ ] React Webview skeleton (Vite build, postMessage bridge)
- [ ] Basic ChatContainer + MessageBubble UI
- [ ] StatusBar integration

#### Milestone 2 — Chat MVP (Weeks 3–4)
- [ ] Streaming completions (SSE) + StreamingHandler
- [ ] MarkdownRenderer + CodeBlock with copy
- [ ] Conversation history (in-memory + globalState persistence)
- [ ] Stop generation (AbortController)
- [ ] Regenerate response
- [ ] Model selector UI (QuickPick + Webview dropdown)
- [ ] Rate-limit handling + retry logic (exponential backoff)
- [ ] PAT validation on save

#### Milestone 3 — Workspace Intelligence (Weeks 5–6)
- [ ] FileScanner (glob, .gitignore-aware)
- [ ] WorkspaceMap (in-memory file graph)
- [ ] SymbolExtractor (using VS Code Language Server Protocol)
- [ ] DependencyAnalyzer (package.json, tsconfig, pyproject)
- [ ] ContextSelector (BM25 relevance scoring)
- [ ] IncrementalIndexer (FileSystemWatcher)
- [ ] `#file` and `#folder` context reference parsing
- [ ] ContextPill UI in ChatInput
- [ ] Workspace summary injection in system prompt

#### Milestone 4 — Code Assistance Commands (Week 7)
- [ ] Explain code (editor context menu)
- [ ] Refactor code
- [ ] Fix bug
- [ ] Generate tests
- [ ] Generate documentation
- [ ] Generate commit message
- [ ] All commands open chat with pre-filled context

#### Milestone 5 — Agent Mode (Weeks 8–9)
- [ ] AgentOrchestrator (Plan → Steps → Actions state machine)
- [ ] PlanGenerator (structured JSON plan from LLM)
- [ ] FileChangeAgent + action types (create/edit/rename/delete)
- [ ] DiffService (compute before/after diffs)
- [ ] DiffReviewPanel + FileDiffCard Webview UI
- [ ] ApprovalBar (approve/reject individual files, approve all, cancel)
- [ ] FileService (safe apply / undo with backup)
- [ ] PlanViewer + ProgressTimeline UI

#### Milestone 6 — Terminal Integration (Week 10)
- [ ] CommandSuggester (LLM → terminal command)
- [ ] CommandExplainer
- [ ] TerminalManager (VS Code Terminal API)
- [ ] Terminal UI in chat (command suggestion card with Run button)
- [ ] One-click insert into active terminal

#### Milestone 7 — Polish & Production (Weeks 11–12)
- [ ] Full test coverage (Vitest + VS Code Extension Test Runner)
- [ ] Performance profiling + lazy loading
- [ ] Error boundary components in Webview
- [ ] Telemetry (opt-in, anonymous)
- [ ] CHANGELOG + README + docs site
- [ ] Marketplace assets (icon, banner, demo GIF)
- [ ] VSIX package validation
- [ ] GitHub Release workflow (automated via `release.yml`)
- [ ] VS Code Marketplace publish

---

### 9. Testing Strategy

#### Unit Tests (Vitest)
- `ModelRegistry` — model list validation
- `SecretStore` — mock SecretStorage, get/set/delete
- `ContextAssembler` — prompt construction with various context inputs
- `ContextSelector` — relevance scoring correctness
- `RateLimitHandler` — retry timing, max-attempt enforcement
- `secretRedactor` — PAT masking
- `tokenCounter` — budget estimation accuracy

#### Integration Tests (VS Code Extension Test Runner)
- Extension activates without error
- PAT storage round-trip (set → retrieve → delete)
- Workspace indexing on fixture repo
- Command registration and execution
- ChatSession with mocked provider

#### E2E / Webview Tests (Playwright — optional)
- Full chat flow: type message → streaming response → copy code
- Agent flow: trigger → plan display → approve → changes applied
- Diff review: reject single file, approve rest

#### CI Pipeline (GitHub Actions)
```yaml
# .github/workflows/ci.yml
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
      - run: npm ci
      - run: npm run lint
      - run: npm run typecheck
      - run: npm run test
      - run: npm run build
```

---

### 10. Release Strategy

#### Version Strategy
- `0.x.y` — Pre-release (development iterations)
- `1.0.0` — First stable Marketplace release (post Milestone 6)
- Semver with Conventional Commits for automatic versioning

#### Automated Release Pipeline
```yaml
# .github/workflows/release.yml
# Triggers on git tag: v*.*.*
jobs:
  publish:
    steps:
      - npm run build
      - npx @vscode/vsce package
      - npx @vscode/vsce publish --pat ${{ secrets.VSCE_PAT }}
      - github/release with VSIX as asset
```

#### Marketplace Listing
- **Publisher**: Create publisher at `marketplace.visualstudio.com/manage`
- **Categories**: AI, Chat, Other
- **Tags**: ai, copilot, github, llm, chat, agent, code-generation
- **Demo GIF**: Showing chat, streaming, agent diff review
- **Badges**: Build status, Marketplace installs, License

#### GitHub Repository Setup
- Branch protection on `main` (require PR + CI pass)
- Dependabot for npm dependency updates
- CodeQL for security scanning
- MIT license
- Community health files: `CODE_OF_CONDUCT.md`, `CONTRIBUTING.md`, `SECURITY.md`

---

### 11. Performance Decisions

| Concern | Decision |
|---|---|
| Large repos | Cap initial scan at 50k files; prioritize `src/`, skip `node_modules`, `dist`, `.git` via `.gitignore` rules |
| Indexing blocking UI | Background worker thread via Node.js `worker_threads` |
| Context size | Token counter ensures prompt stays under 80% of model context window |
| Webview rendering | Virtual list (`react-window`) for long message histories |
| Streaming lag | Batch DOM updates every 50ms instead of per-character |
| Memory | WorkspaceMap stores metadata only; file contents loaded on demand |

---

## Verification Plan

### Automated Tests
```bash
npm run test          # Vitest unit + integration
npm run test:e2e      # Playwright webview tests
npm run typecheck     # tsc --noEmit
npm run lint          # ESLint + Prettier check
npm run build         # esbuild + Vite production build
npx @vscode/vsce package  # VSIX package validation
```

### Manual Verification
- Install VSIX locally (`code --install-extension cortex-ai-0.1.0.vsix`)
- Set PAT, select model, send chat message, verify streaming
- Trigger agent on a small feature request, approve diffs, verify file was written correctly
- Test `#file` and `#folder` reference parsing
- Verify PAT is never visible in Output Channel logs
- Test on Windows, macOS, Linux (GitHub Actions matrix)
