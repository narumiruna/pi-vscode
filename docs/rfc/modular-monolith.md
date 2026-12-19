# RFC: Pi + Workflows — a Pi-first modular monolith for VS Code

**Status:** Implemented in the workspace Extension Host.
See the [architecture overview](../architecture.md#inside-the-extension-host) for module owners and communication paths.

**Decision:** Use **Pi + Workflows** within one VSIX.
Pi defines session behavior, workflows decide how to use Pi for a task, and VS Code supplies the controls and editor access.
Keep the existing process boundaries.

## Problem

The [current architecture](../architecture.md) separates the webview, the workspace Extension Host, and Pi processes.
The process boundaries alone did not separate task decisions from the view and runtime.

Before the pilot, one Git Review controller received both `PiRuntimeManager` and `PiConversationController`.
It checked session state, sent a read-only request, and could offer a fix for a finding.
The [conversation interface](../../src/vscode/views/conversationController.ts) combines `sendRequest` and `addEditProposal`.
[PiChatViewProvider](../../src/vscode/views/sidebar.ts) implements both, creates one Edit Proposals workflow per conversation, and supplies host operations to Sessions.

Before the change, a maintainer changing review behavior had to understand which checks belong to Git, which belong to a Pi session, and which run in the Sidebar.
Moving these files into separate directories would leave that dependency intact.

## Goals and non-goals

- Make each feature responsible for its decisions, state, and public operations.
- Let maintainers test rules such as finding validation and hunk selection without starting VS Code or Pi.
- Preserve session ownership, cancellation, permissions, storage, and user-visible behavior during migration.
- Keep local and remote execution on the workspace Extension Host.

The problem is coordination within a window, not horizontal scaling.
This RFC does not introduce a server, a message broker, an actor framework, separate packages, or an SDK runtime inside the Extension Host.
It preserves the [separate launch paths](../architecture.md#other-pi-processes) for `@pi` chat, inline completions, background tasks, and isolated helpers.

## Decision

### Use Pi terms first

Follow [Pi terminology](../pi-terminology.md) for sessions, branches, models, providers, tools, extensions, steering, and follow-up messages.
Use VS Code terms for the integration points that VS Code owns.

For example, a Pi **session** has a history and a current branch.
A **transcript** is the subset of messages displayed in a `WebviewView` or `WebviewPanel`.
Switching the displayed transcript does not transfer ownership of a running request.
Do not create separate Sessions and Conversations modules for the same Pi state.

Keep extension-specific names where Pi has no equivalent, such as **Primary**, **checkpoint**, and **edit proposal**.
Keep `PiRpcClient` distinct from Pi's SDK `RpcClient` because the extension owns its transport limits and process cleanup.

### Pi + Workflows

Organize each workflow as a vertical slice: keep the rules, operations, and state for one task together.
Group the host modules by what they own:

- `src/pi/` manages the extension's connection to Pi and the state of each interactive session.
- `src/workflows/` implements tasks such as reviewing staged changes and proposing fixes.
- `src/workspace/` protects shared files and coordinates access across sessions and workflows.
- `src/vscode/` connects VS Code commands, views, and editor services to these modules.

For example, Git Review decides whether a finding qualifies for a fix.
Edit Proposals decides whether the user previewed the selected hunks.
Workspace Operations controls exclusive access to the workspace, and the VS Code integration performs the document edit.

The diagram shows calls for interactive sessions and review fixes, not TypeScript imports.
**Send** targets the session bound to the view, while Git Review always targets Primary.

```mermaid
flowchart TB
    subgraph VS["src/vscode/"]
        Commands[Review commands]
        View[View adapter]
    end
    subgraph Workflows["src/workflows/"]
        Review[Git Review] -->|Proposed fix| Edits[Edit Proposals]
    end
    subgraph PiModules["src/pi/"]
        Sessions[Sessions] --> Runtime[Runtime]
        Runtime --> Client[RPC client]
        Runtime --> Bridge[Bridge server]
    end
    subgraph Workspace["src/workspace/"]
        Checkpoints[Checkpoints] -->|Exclusive restore| Access[Operations]
    end
    Commands --> Review
    View -->|Send| Sessions
    Review -->|Read-only prompt to Primary| Sessions
    Sessions -->|Checkpoint capture| Checkpoints
    Sessions -->|Shared access| Access
    Edits -->|Exclusive Apply| Access
    Client <-->|stdin and stdout| Pi[Pi process]
    Bridge <-->|Authenticated loopback TCP| Pi
    Pi <--> Provider[Model provider]
    Pi <--> History[(Session JSONL)]
```

### Module boundaries

All four groups run in the workspace Extension Host.
Keep one public entry point for each responsibility.

| Location | Responsibility | Must not own |
| --- | --- | --- |
| `src/pi/sessions/` | Bind requests, steering, follow-up, cancellation, and history refresh to the originating Pi session. | A second persistent session tree or the selected webview. |
| `src/pi/runtime/` | Manage Pi startup, shutdown, and cleanup for each interactive runtime. | Git Review rules or view selection. |
| `src/pi/rpc/` | Encode commands, decode replies and events, and enforce transport limits. | Session selection or workflow policy. |
| `src/pi/bridge/` | Authenticate loopback connections and route Pi tool requests to host operations. | Direct VS Code API calls or arbitrary command execution. |
| `src/workflows/gitReview/` | Capture and revalidate Git snapshots, interpret findings, and decide whether a finding qualifies for a fix. | Pi process startup or document writes. |
| `src/workflows/editProposals/` | Manage hunks, preview validity, and the conditions for applying a proposal. | Git scope rules or unrestricted Pi tools. |
| `src/workflows/testRepair/` | Validate test commands, track repair attempts, and interpret failure evidence. | Terminal UI or a separate proposal store. |
| `src/workflows/diagnostics/` | Capture diagnostic snapshots and validate proposed replacements. | VS Code diagnostic collection APIs or document writes. |
| `src/workspace/checkpoints/` | Coordinate capture, attribution, and restore eligibility for ordinary requests. | Session history or a separate workspace lock. |
| `src/workspace/operations/` | Coordinate access to each canonical workspace root and track uncertain process cleanup. | A second registry per workflow or session. |
| `src/vscode/commands/` | Register commands and connect prompts, dialogs, and editor operations to module APIs. | Workflow rules or Pi transport. |
| `src/vscode/views/` | Bind Sidebar and editor views to sessions and present their state. | The authoritative state of a Pi session. |
| `src/vscode/chat/` | Connect the `@pi` Chat Participant to its separate launch path. | Interactive session ownership. |
| `src/vscode/settings/` | Connect settings UI and VS Code storage to the relevant modules. | A second source of truth for Pi settings. |

Keep browser code in `src/webview/` and packaged Pi extensions in `resources/`.
Keep [src/extension.ts](../../src/extension.ts) responsible for connecting implementations and managing their lifetimes.
Do not create a module for every Pi noun: selecting a model belongs to Sessions until it needs an independent owner.

### Make boundaries enforceable

1. Give each migrated module one public entry point, `index.ts`.
   For example, `src/workflows/gitReview/index.ts` exposes the review workflow, not its internal state.
   Other modules may import only that entry point, including for types.
   Do not expose internal stores, raw clients, or the entire runtime through it.
2. Give workflows access to session and workspace operations, not to runtime, RPC, or bridge implementations.
   Sessions may use workspace operations and checkpoints, but workspace modules must not depend on sessions or workflows.
   Modules under `src/pi/` must not import workflows.
   Modules under `src/pi/`, `src/workflows/`, and `src/workspace/` must not import `src/vscode/` or the `vscode` API.
   Inject the required VS Code operations in `src/extension.ts`.
3. Keep a functional core: write rules that depend only on their inputs as pure functions.
   For example, [parseGitReview](../../src/workflows/gitReview/findings.ts) evaluates a response against a snapshot, and [selectedReplacement](../../src/workflows/editProposals/hunks.ts) computes text from selected hunks.
   Keep Git commands, RPC, dialogs, and document edits outside these functions.
4. Check the migrated boundaries in `src/test/` using TypeScript module resolution.
   Reject imports of another module's private files, cycles between migrated modules, and imports that violate the rules above.
   For example, a workflow may import the public Sessions contract but not Runtime, even through a public entry point.
   Apply these checks to type-only imports as well as runtime imports.
   Test both a permitted import and a rejected import so the check cannot pass by scanning no files.

### Preserve ownership and permissions

**Pi owns the session tree, tool execution, and provider interaction.**
The extension keeps a view of Pi state and the information it needs to route work safely.
A session ID alone does not prove that an old callback still belongs to the current client.

- **Per interactive runtime:** Keep the client, bridge credentials, pending requests, and proposal state separate.
  Reject stale view messages and recheck the client generation, session, workspace, and cancellation before dispatch.
  A late response must not update a replacement session.
- **Per window:** Keep one Primary runtime and the existing [eight additional slots](../security.md#shared-runtime-limit-and-admission) shared by auxiliary Sidebar and editor sessions.
  Retain one [writer registry](../../src/pi/sessions/sessionWriters.ts) for canonical session file paths and one [operation registry](../../src/workspace/operations/index.ts) for canonical workspace roots.
  If cleanup is uncertain, retain the writer and slot reservations and block exclusive work on the affected root until reload.
- **Per request:** Keep [ordinary tool permissions](../security.md#tool-and-shell-permissions) distinct from [read-only proposal generation](../security.md#focused-edits).
  Ordinary requests retain checkpoint capture before dispatch and shared workspace access through settlement.
  **Apply** requires exclusive access, a current document, and a preview of the current hunk selection.

The [security contract](../security.md) applies throughout the migration.
Keep Workspace Trust separate from project resource approval, send prompts and context through stdin, and authenticate bridge traffic on loopback.
Do not change the webview content security policy or move authorization into the browser.

### Pilot: Git Review

Start with **Pi: Review Staged Changes** and follow a finding through **Fix Review Finding (Preview)**.
This exercises both session access and proposal creation without first moving the entire request lifecycle out of the Sidebar.

The [pilot workflow](../../src/workflows/gitReview/index.ts) uses three operations for session and proposal access instead of receiving the full runtime and conversation controller.
These are internal contracts, not Pi SDK methods or new commands.

| Operation | Contract |
| --- | --- |
| `bindPrimarySession` | Check the selected workspace and return a binding to Primary that can be revalidated after asynchronous work. |
| `promptReadOnly` | Use the bound session's existing request path, enforce read-only generation, and run the response handler under the existing request guard. |
| `proposeFix` | Register a replacement with the captured document identity, version, and a review-specific validation callback, without applying it. |

The VS Code integration handles snapshot inspection, confirmation, finding presentation, and access to open documents.
It gives Git Review the captured text, a version, and operations bound to the document, not a mutable editor document.
The host delegates requests to the conversation controller and registers fixes with the originating conversation’s Edit Proposals workflow.
Only the integration code needs access to those implementations.

```mermaid
sequenceDiagram
    participant UI as VS Code
    participant Review as Git Review
    participant Session as Primary session
    UI->>Review: Review staged changes
    Review->>Session: Bind the workspace and session
    Session-->>Review: Bound target
    Review-->>UI: Show the staged snapshot for inspection
    UI->>Review: Confirm submission
    Note over Review: Recheck Git snapshot and target
    Review->>Session: Submit a read-only prompt
    Note over Session: Wait for settlement and refresh history
    Session-->>Review: Deliver the response to the handler
    Note over Review: Validate findings and recheck the snapshot
    Review-->>UI: Publish current findings
```

If the user declines confirmation or the preflight check detects a changed index, send **no prompt**.
If revalidation detects a stale snapshot after Pi responds, discard the result instead of publishing findings.
If history refresh fails after completion, do not replay the prompt.

A finding is not permission to edit a file.
A fix requires a writable document in the selected workspace that still matches the captured after-image.
For example, if a file has both staged and unstaged edits, the user can review the staged version but cannot apply a fix to a different working copy.
The proposal must repeat [review-specific checks](../security.md#findings-and-fixes) on both **Preview** and **Apply**.
Changing the selected hunks requires a new preview.

### Migration and verification

Keep command IDs, configuration and storage keys, Pi session files, RPC records, and webview messages compatible.
The change requires no data migration, new process, or user setting.
Keep one active implementation of each operation so a rollback never requires reconciling two writers.

1. **Establish the baseline.**
   Cover the current review, cancellation, stale-result, and fix behavior before changing the call path.
   Keep [manifest and trust checks](../../src/test/manifest.test.ts) separate from [command registration](../../src/test/loggingActivation.test.ts) and [behavior tests](../../src/test/workflowControllers.test.ts).
2. **Move Git Review behind its public API.**
   Keep [finding validation](../../src/workflows/gitReview/findings.ts) and review decisions in `src/workflows/gitReview/`.
   Keep [command registration](../../src/vscode/commands/index.ts) in `src/vscode/commands/` and [finding presentation](../../src/vscode/views/index.ts) in `src/vscode/views/`.
   Wire the workflow to Primary in `src/extension.ts`.
   Keep the workflow independent of the runtime and VS Code.
3. **Isolate Edit Proposals.**
   The [workflow](../../src/workflows/editProposals/index.ts) owns proposal state, hunk selection, and preview validity.
   The [host adapter](../../src/vscode/commands/editProposalController.ts) opens diffs, validates targets, and submits workspace edits.
   Test [partial previews](../../src/test/editPlan.test.ts) without VS Code and [cleared proposals](../../src/test/editProposalLifecycle.test.ts) during asynchronous validation.
4. **Apply the pilot checks to the other modules.**
   The [Sessions tests](../../src/test/sessionRequest.test.ts) distinguish submission from settlement and history refresh.
   [Writer admission](../../src/test/sessionSwitchRuntime.test.ts) must reject a replaced destination before switch RPC.
   [Queue tests](../../src/test/sessionQueueShell.test.ts) replace the active client during resource validation.
   The [Test Repair](../../src/test/testRepairWorkflow.test.ts) and [Diagnostics](../../src/test/diagnosticsWorkflow.test.ts) tests use injected operations without starting VS Code.
   The [packaged smoke test](../../scripts/fixtures/bundled-runtime/smoke.mjs) checks capture and settlement with the archived worker.
   Revert a failed migration with its consumer wiring, not by changing stored session data.

| Acceptance check | Required evidence |
| --- | --- |
| Module boundary | Run the review workflow with fake inputs and operations, without loading `vscode`, creating a webview, or starting Pi. |
| Finding validation | Accept a valid finding and reject an invented path or range against the same [captured snapshot](../../src/test/gitReviewScopes.test.ts). |
| Review ownership | With an auxiliary session selected, review still targets Primary and excludes unstaged text from the staged snapshot. |
| Before submission | Extend the [workflow tests](../../src/test/workflowControllers.test.ts) to verify zero submissions on cancellation, a stale index, or a replaced target. |
| After submission | Simulate a late response and a failed history refresh separately; neither may publish invalid findings or replay the prompt. |
| Safe edits | Verify [buffer identity and aliases](../../src/test/reviewActions.test.ts), [hunk preview invalidation](../../src/test/editHunks.test.ts), and [rejection of unpreviewed edits](../../src/test/editProposals.test.ts). |
| Concurrent work | Preserve [independent Stop and cleanup reservations](../../src/test/sidebarSessions.test.ts) and [single-writer admission](../../src/test/sessionWriters.test.ts). |

Run `npm test` for each implementation change, including the new boundary and behavior tests.
Use the [native Extension Host checks](../development.md#native-vs-code-checks) for registration and trust changes and the [browser checks](../development.md#browser-checks) for any affected webview paths.
Use the [module boundary tests](../../src/test/moduleBoundaries.test.ts) to check direct and indirect imports, including type-only imports.

## Alternatives and trade-offs

- **Keep the current controllers and split large files.**
  This minimizes disruption but still gives Git Review access to the full runtime and ties its request path to a view.
- **Use global technical layers.**
  A common service layer can centralize integration code, but a change to a review rule would still span several layers.
  Feature modules keep that rule near the snapshot and findings it governs.
- **Create a package for each feature.**
  Package exports can enforce stronger isolation, but separate builds and dependency management add cost to a single VSIX.
  Reconsider packages if a second consumer needs to release a module independently.

This decision adds explicit contracts and tests that maintainers must keep current.
Its value depends on removing concrete dependencies, not on the number of new directories.

## Review criteria

1. Does each operation check its original session, client and workspace after asynchronous work?
2. Does each proposed change still use the conversation's preview plan and the shared workspace lock?
   Keep Git Review's validation callback on Preview and Apply instead of adding a second registry.
3. Can the new rule run with plain data and injected operations, or does it require a VS Code adapter?
   Keep platform dependencies out of Pi, workflows and workspace modules.
