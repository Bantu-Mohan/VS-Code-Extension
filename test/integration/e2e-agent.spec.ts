import { describe, it, vi } from 'vitest';
import { AgentOrchestrator } from '../../src/agents/AgentOrchestrator';
import { GitHubModelsProvider } from '../../src/models/GitHubModelsProvider';
import { ToolRegistry } from '../../src/tools/ToolRegistry';
import { DiffService } from '../../src/services/DiffService';
import { CreateFileTool, EditFileTool, DeleteFileTool, ReadFileTool, RunCommandTool } from '../../src/tools/tools';
import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';

// Un-mock fetch so we can hit the actual API
vi.unstubAllGlobals();

describe('AgentOrchestrator End-to-End Test', () => {
  it('should create a simple login webpage using the extension', async () => {
    const TOKEN = 'ghp_YOUR_TOKEN_HERE';
    const MODEL = 'gpt-4o-mini';

    // 1. Setup Model Provider
    const mockSecretStore = {
      getPAT: vi.fn().mockResolvedValue(TOKEN)
    } as any;
    const modelProvider = new GitHubModelsProvider(mockSecretStore);

    // 2. Setup Tool Registry
    const toolRegistry = new ToolRegistry();
    toolRegistry.register(new CreateFileTool());
    toolRegistry.register(new EditFileTool());
    toolRegistry.register(new DeleteFileTool());
    toolRegistry.register(new ReadFileTool());
    toolRegistry.register(new RunCommandTool());

    // 3. Setup Diff Service with mock global storage
    const mockContext = {
      globalStorageUri: vscode.Uri.file('/tmp/cortex-test-storage')
    } as vscode.ExtensionContext;
    const diffService = new DiffService(mockContext);

    // Provide a real fs.writeFile for the test workspace so we can see the output
    const testWorkspaceDir = path.join(__dirname, '..', 'test-output-workspace');
    if (!fs.existsSync(testWorkspaceDir)) {
      fs.mkdirSync(testWorkspaceDir, { recursive: true });
    }
    
    // Override workspace.fs for our DiffService to actually write files to test-output-workspace
    (vscode.workspace as any).workspaceFolders = [{ uri: vscode.Uri.file(testWorkspaceDir), name: 'test', index: 0 }];

    (vscode.workspace.fs.writeFile as any).mockImplementation(async (uri: any, content: Uint8Array) => {
      // Map it into our test workspace
      const relative = path.basename(uri.fsPath);
      const realPath = path.join(testWorkspaceDir, relative);
      fs.writeFileSync(realPath, content);
      console.log(`[Mock FS] Wrote file to ${realPath}`);
    });

    (vscode.workspace.fs.readFile as any).mockImplementation(async (uri: any) => {
      const relative = path.basename(uri.fsPath);
      const realPath = path.join(testWorkspaceDir, relative);
      if (fs.existsSync(realPath)) {
        return fs.readFileSync(realPath);
      }
      throw new Error(`File not found: ${realPath}`);
    });

    let orchestrator: AgentOrchestrator;

    // 4. Setup Post Message Handler
    const postMessage = vi.fn((msg: any) => {
      if (msg.type === 'toolCallProgress') {
        if (msg.status === 'failed') {
          console.log(`[Agent] Tool ${msg.toolName} - failed: ${msg.result}`);
        } else {
          console.log(`[Agent] Tool ${msg.toolName} - ${msg.status}`);
        }
      }
      if (msg.type === 'planGenerated') {
        console.log(`[Agent] Plan Generated: ${msg.plan.goal}`);
        msg.plan.steps.forEach((s: any) => console.log(`  - ${s.description} (${s.toolName})`));
      }
      if (msg.type === 'approvalRequired') {
        console.log(`[Agent] Approval required for: ${msg.change.filePath}`);
        // Simulate UI clicking "Approve" after 100ms
        setTimeout(() => {
          console.log(`[Simulated UI] Approving change: ${msg.changeId}`);
          orchestrator.approveChange(msg.changeId);
        }, 100);
      }
      if (msg.type === 'changesApplied') {
        console.log(`[Agent] Applied ${msg.appliedCount} changes to disk!`);
      }
      if (msg.type === 'replanning') {
        console.log(`[Agent] Replanning. Reason: ${msg.reason}`);
      }
      if (msg.type === 'error') {
        console.error(`[Agent] Error: ${msg.message}`);
      }
    });

    // 5. Initialize Orchestrator
    const GOAL = 'Create a simple login webpage and save it as login.html. Use CreateFileTool to write the HTML code.';
    orchestrator = new AgentOrchestrator(
      'test-task-1',
      GOAL,
      modelProvider,
      toolRegistry,
      diffService,
      postMessage
    );

    console.log('[Test] Starting Agent Task...');

    // 6. Execute Task
    const contextRefs = [{ type: 'workspace', value: '' }];
    
    // We increase vitest timeout for this long-running test
    await orchestrator.start(MODEL);

    console.log('[Test] Agent Task Completed. Status:', (orchestrator as any).state.status);
    if ((orchestrator as any).state.error) {
      console.error('[Test] Agent Error:', (orchestrator as any).state.error);
    }
    
    // Validate file was created
    const expectedFile = path.join(testWorkspaceDir, 'login.html');
    const exists = fs.existsSync(expectedFile);
    if (exists) {
      console.log(`\n✅ Success! The Agent used the extension's tools to create the file at: ${expectedFile}`);
    } else {
      console.log(`\n❌ Failed! The file was not created.`);
    }
  }, 120000); // 2 minute timeout
});
