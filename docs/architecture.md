# Pi for VS Code architecture

## System context

The Sidebar and editor tabs use long-lived Pi processes for interactive conversations.
Native `@pi` chat and inline completions start a new process for each request.

The VS Code workspace Extension Host collects context, manages Pi processes, and sends results to the UI.
Pi maintains the session, calls the configured model provider, and runs tools.

**An ordinary agent request can change files without confirmation.**
Pi and its installed extensions control tool and shell permissions.
For a [focused edit](#focused-edit), the extension restricts tools during generation and requires **Preview** and **Apply** before it changes the document.

## Components and boundaries

[The manifest](../package.json) declares the views, commands, settings, and `@pi` chat participant.
On activation, [src/extension.ts](../src/extension.ts) creates the Primary runtime for the window, checks terminal ownership, and starts the bridge.
The runtime starts the Pi child process on demand.

### Inside the Extension Host

The host is a modular monolith: one extension with 14 modules, not 14 services.
Each module exposes one `index.ts`.
The [boundary tests](../src/test/moduleBoundaries.test.ts) check TypeScript imports and load the compiled extension with a mock VS Code API.
The [design decision](rfc/modular-monolith.md) explains why the modules follow Pi concepts and user tasks.

The arrows show calls, including callbacks, rather than import permissions.
For example, Sessions calls an injected submit operation without importing Runtime.

```mermaid
flowchart TB
    subgraph VS["VS Code adapters"]
        Commands[Commands]
        Views[Views]
        Chat[Chat]
        Settings[Settings]
    end
    subgraph Tasks[Workflows]
        Review[Git Review]
        Repair[Test Repair]
        Diagnostics[Diagnostics]
        Edits[Edit Proposals]
    end
    subgraph Core["Pi"]
        Sessions[Sessions] -->|Submit and cancel| Runtime[Runtime]
        Runtime --> RPC[RPC]
        Runtime --> Bridge[Bridge]
    end
    subgraph Files[Workspace]
        Checkpoints[Checkpoints] -->|Restore| Operations[Operations]
    end
    Commands --> Review & Repair & Diagnostics
    Review & Repair & Diagnostics -->|Read-only request| Sessions
    Review & Repair & Diagnostics -->|Offer a change| Edits
    Views -->|Bound request| Sessions
    Views -->|Preview and Apply| Edits
    Edits -->|Exclusive access| Operations
    Sessions -->|Shared access| Operations
    Sessions -->|Capture and settle| Checkpoints
    Runtime -->|Read launch options| Settings
    Chat --> Settings
    Chat --> Print[One-shot Pi process]
```

- **Pi:** [Sessions](../src/pi/sessions/index.ts) owns request routing, queue delivery, recovery and session transitions.
  [Runtime](../src/pi/runtime/index.ts) owns the generation of the active client, process startup, control ownership and shutdown.
  [RPC](../src/pi/rpc/index.ts) and [Bridge](../src/pi/bridge/index.ts) implement separate communication channels.
- **Workflows:** [Git Review](../src/workflows/gitReview/index.ts), [Test Repair](../src/workflows/testRepair/index.ts) and [Diagnostics](../src/workflows/diagnostics/index.ts) make decisions from snapshots.
  Their host callbacks offer changes to the conversation's [Edit Proposals](../src/workflows/editProposals/index.ts) instance.
- **Workspace:** [Operations](../src/workspace/operations/index.ts) coordinates access to each canonical workspace root.
  [Checkpoints](../src/workspace/checkpoints/index.ts) tracks eligible changes and decides which files can be restored.
- **VS Code:** [Commands](../src/vscode/commands/index.ts) connects editor actions to workflows.
  [Views](../src/vscode/views/index.ts) binds each surface to a conversation and sends transcript updates.
  [Chat](../src/vscode/chat/index.ts) controls one-shot invocations.
  [Settings](../src/vscode/settings/index.ts) reads launch configuration and manages scoped settings.
  The [runtime adapter](../src/runtimeHost.ts) supplies workspace, storage, terminal and editor operations to Runtime.

### Interactive process boundaries

The diagram follows one interactive session.
The host sends commands to Pi through remote procedure calls (RPC).
Pi tools use a separate bridge to request VS Code services.
The checkpoint worker reads workspace files independently of both channels.

```mermaid
flowchart TB
    View[Sidebar or editor webview]
    subgraph Host[Workspace Extension Host]
        Chat[PiChatViewProvider] <--> Sessions[Sessions]
        Sessions <--> Runtime[Runtime]
        Chat <--> Tracker[WorkspaceChangeTracker]
        Runtime <--> RPC[PiRpcClient]
        Runtime --- Server[Bridge server]
        Tracker <--> Worker[Checkpoint worker]
    end
    subgraph Child[Foreground Pi process]
        Agent[Pi agent] <--> Bridge[pi-bridge.ts]
        Agent <--> Tools[File and shell tools]
    end
    View <-->|VS Code messages| Chat
    RPC <-->|JSON over stdin and stdout| Agent
    Server <-->|Authenticated loopback TCP| Bridge
    Tools -->|Read or change| Files[Workspace files]
    Worker -.->|Read only| Files
    Agent <--> Provider[Model provider]
    Agent <--> History[(Session JSONL)]
```

- **View messages:** [PiChatViewProvider](../src/vscode/views/sidebar.ts) handles actions from the [webview](../src/vscode/views/sidebarHtml.ts) and sends transcript snapshots and updates.
  The [host Markdown renderer](../src/markdown.ts) escapes raw HTML.
  The [browser renderer](../src/webview/richContent.mts) sanitizes the result before displaying it.
  The [webview security policy](security.md#webview-safety) blocks network connections.
- **Host to Pi:** [SessionDispatch](../src/pi/sessions/dispatch.ts) binds the request to a client generation, session and workspace.
  [Runtime](../src/pi/runtime/manager.ts) supplies the active client.
  [PiRpcClient](../src/pi/rpc/client.ts) starts Pi in RPC mode, writes newline-delimited JSON commands to stdin, and reads replies and events from stdout.
  The [packaged control command](../resources/pi-control.ts) reloads resources or navigates the session tree without a model request.
- **Pi to host:** [Pi bridge tools](../resources/pi-bridge.ts) request editor context, file opening, and notifications from the runtime's [bridge server](../src/pi/bridge/server.ts).
  The server passes permitted operations to the [VS Code adapter](../src/vscodeBridge.ts).
  Each server listens on `127.0.0.1` and requires its own token for requests and event subscriptions.
  The bridge exposes neither arbitrary VS Code commands nor a file write method.

### Other Pi processes

| Entry point | Execution path |
| --- | --- |
| [Native `@pi` chat](../src/vscode/chat/chat.ts) and [inline completions](../src/inlineCompletion.ts) | The [one-shot client](../src/piClient.ts) runs Pi with `--print --no-session --no-tools`. |
| [Background tasks](../src/vscode/views/backgroundAgents.ts) | Each task runs in the workspace or a Git worktree with its own RPC client and no editor bridge credentials. |
| [Provider authentication](../src/vscode/commands/providerAuth.ts) and [session transfer](../src/vscode/commands/sessionTransferController.ts) | The [host launcher](../src/isolatedPi.ts) starts an [isolated helper](../resources/pi-isolated-helper.ts) in a temporary directory with a restricted environment for Pi SDK operations. |

## Key flows

### Ordinary Sidebar request

[SidebarSessions](../src/vscode/views/sidebarSessions.ts) checks the conversation ID and view generation on **Send** so that a late message cannot target a newly selected conversation.
`PiChatViewProvider.runRequest` starts or reuses that conversation's client and acquires shared access to the workspace.

```mermaid
sequenceDiagram
    participant View as Sidebar webview
    participant Host as Extension Host
    participant Pi as Pi process
    View->>Host: send with entryId and bindingGeneration
    Note over Host: Check the view and capture eligible files
    Note over Host: Recheck trust, session and workspace
    Host->>Pi: prompt with context and images
    Pi-->>Host: message_update and tool events
    Host-->>View: state or transcriptTailPatch
    Pi-->>Host: message_end
    Pi-->>Host: agent_settled
    Note over Host: Compare files with expected changes
    Host->>Pi: get_messages
    Pi-->>Host: Session messages
    Host-->>View: Refreshed transcript
```

- **Before submission:** [WorkspaceChangeTracker](../src/vscode/views/changeTracker.ts) uses a [worker thread](../src/workspace/checkpoints/checkpointWorker.ts) to capture the original contents of eligible files.
  If capture fails, the host discards partial results and does not send the prompt.
  The host rechecks trust, workspace identity, client, session, and cancellation.
  It sends the [prompt and text context](../src/prompts.ts) and any images through stdin, not process arguments.
- **During streaming:** The host tracks tool activity and sends either a full view snapshot or a [patch for the last assistant message](../src/vscode/views/sidebarTranscript.ts).
  `message_end` ends one message, not necessarily the entire request.
- **After `agent_settled`:** The host compares the final file contents with the changes reported by tools and refreshes history from Pi.
  If history refresh fails, the host offers recovery without repeating the completed request.

### Stop, Steering and Follow-up

**Stop** cancels pending capture and validation without sending a prompt or aborting an idle client.
After submission it targets the client that owns the request.
[Sessions](../src/pi/sessions/queue.ts) checks the request again after asynchronous resource validation before it sends Steering or Follow-up text.
If delivery is uncertain, the host retains recovery information instead of replaying the instruction.

### Git Review

[Review commands](../src/vscode/commands/index.ts) bind a review to the selected workspace and the Primary Pi client.
The [Git Review workflow](../src/workflows/gitReview/index.ts) selects the scope, checks findings against the captured text, and decides whether a finding can lead to an edit.
It receives operations for Git, Pi, and editor access instead of importing VS Code or the runtime.

The user inspects and confirms the snapshot before the command sends it.
The workflow checks the snapshot after confirmation and again while the Sidebar prepares the read-only request.
The final synchronous checks reject a cancelled request or a replaced client, session, or workspace.
After settlement and history refresh, the workflow checks the target and snapshot again before [publishing findings](../src/vscode/views/index.ts).

A fix uses the same read-only request path.
The host keeps the original document and version and passes a review-specific validation callback to the [edit controller](../src/vscode/commands/editProposalController.ts).
Both **Preview** and **Apply** run that callback.
The workflow cannot write the document.

### Focused edit

**Pi: Modify Selection (Preview)** captures the selection and document version in [editorActions.ts](../src/vscode/commands/editorActions.ts).
It prepares a request in the Primary Sidebar and waits for **Send**.
The host checks that the document is still current and marks the prompt as read-only.
Inside Pi, the [read-only gate](../resources/pi-read-only-gate.ts) restricts tools to an allowlist and blocks direct shell commands during generation.

Each conversation has its own [Edit Proposals workflow](../src/workflows/editProposals/index.ts).
The workflow splits a replacement into changes called hunks and tracks which ones the user selects.
The [edit plan](../src/workflows/editProposals/plan.ts) keeps the selected text for Apply only after VS Code opens every requested diff.

```mermaid
flowchart TB
    Ready[Proposal ready] -->|Preview| Diff[Open selected diffs in VS Code]
    Diff -->|All opened| Previewed[Selection previewed]
    Diff -->|Diff failed| Retry[Retry Preview]
    Retry --> Diff
    Previewed -->|Change hunks| Ready
    Previewed -->|Apply| Check{Proposal and targets still valid?}
    Check -->|Yes| Apply[workspace.applyEdit]
    Check -->|No| Blocked[Block the edit]
    Ready -->|Reject| Rejected[Discard proposal]
    Previewed -->|Reject| Rejected
```

Changing the hunk selection requires another **Preview**.
Clearing the proposal invalidates its plan, including while the [host adapter](../src/vscode/commands/editProposalController.ts) checks the targets.
The adapter checks trust and the captured document version before it submits an edit.
A changed or closed document requires a new proposal.

**Apply** uses the [shared workspace lock](../src/workspace/operations/index.ts).
For multi-file edits, the adapter locks the captured canonical root instead of taking a second lock on the current directory.
It rechecks every changed target, including files without selected hunks, and submits only the previewed changes in one `WorkspaceEdit`.

### Test Repair and Diagnostics

[Test Repair](../src/workflows/testRepair/index.ts) validates the test command and limits a repair to two attempts.
The [command adapter](../src/vscode/commands/testRepairController.ts) checks the workspace and source before it changes the document.
A rerun requires approval and a successful save.

[Diagnostics](../src/workflows/diagnostics/index.ts) matches replacements to captured paths and rejects unknown or duplicate targets.
The [adapter](../src/vscode/commands/workspaceDiagnosticsController.ts) observes diagnostics after Apply.
An unavailable observation does not mean the errors are fixed.

## Data ownership

- **Conversation history:** Pi owns the live session and saves its tree in a JSONL file.
  The Primary Sidebar keeps a restore reference and a bounded [transcript cache](../src/vscode/views/sidebarState.ts) in VS Code `workspaceState`.
  Other interactive sessions keep these copies in memory.
- **Composer drafts:** The [draft store](../src/vscode/views/sessionDraftStore.ts) saves text in `workspaceState` only after the user opts in for that workspace.
  It excludes attachments and is separate from Pi history.
- **Request checkpoints:** The extension keeps [checkpoint history](../src/workspace/checkpoints/checkpointHistory.ts) in memory.
  Restore covers only verified file changes, not shell effects, Git history, or the conversation.
- **Configuration:** VS Code owns `pi.*` settings.
  [Pi Configuration](../src/vscode/settings/settingsPanel.ts) edits [native Pi files](../src/vscode/settings/nativePiFiles.ts) in the global or project scope.
  Saving does not restart a running session.

### Concurrent sessions

The **Primary** Sidebar session handles editor actions, review, repair, and [terminal handoff](../src/pi/runtime/control.ts) for the window.
Selecting another Sidebar conversation or focusing an [editor session](../src/vscode/views/concurrentSessions.ts) does not redirect those actions.
Auxiliary Sidebar and editor sessions share a [pool of eight slots](../src/pi/sessions/interactiveSessionSlots.ts), but each has its own runtime and bridge.
They share workspace files, Pi configuration, and credentials.

For example, **Send** in an auxiliary Sidebar conversation goes to its own runtime.
**Pi: Modify Selection (Preview)** still goes to Primary.

```mermaid
flowchart TB
    Commands[Editor actions, review and repair] -->|Always| Primary[Primary runtime]
    Sidebar[SidebarSessions] -->|If selected| Primary
    Sidebar -->|If selected| Aux[Auxiliary Sidebar runtime]
    Panels[ConcurrentSessions] -->|One per panel| Editor[Editor runtime]
    subgraph Pool[Eight shared slots]
        Aux
        Editor
    end
    Primary --> Writers[SessionWriters]
    Aux --> Writers
    Editor --> Writers
    Writers -->|Path available| Reserve[Reserve file path]
    Writers -->|Different owner| Deny[Block second writer]
```

[Session switching](../src/pi/sessions/transitions.ts) reserves the destination while the source still has a writer.
It rechecks the destination after admission and verifies the active session after the RPC.
An uncertain switch disconnects the client instead of repeating the operation.
[Session transfer](../src/vscode/commands/sessionTransferController.ts) uses operations that expire when the foreground callback ends.

Two checks protect different resources within one window:

- [SessionWriters](../src/pi/sessions/sessionWriters.ts) allows only one interactive RPC writer per canonical session file path.
  Terminal handoff records ownership and stops the Primary RPC writer before starting Pi in the terminal.
  Closing the terminal does not return ownership automatically.
- [Workspace operation locks](../src/workspace/operations/index.ts) allow ordinary requests to overlap but require exclusive access for actions such as **Apply** and checkpoint restore.
  Overlap prevents the host from reliably attributing changes to one request.
  If process cleanup cannot be verified, the host blocks exclusive operations on that workspace until reload.

Neither check locks other windows or external processes.
See [change safety](security.md#change-safety) for checkpoint and restore limits.

## Deployment

The extension requires the Node.js workspace Extension Host.
In a remote window, Pi runs alongside that host and uses its paths, environment, and provider configuration.
The webview uses [locally bundled assets](../scripts/build-rich-content.mjs) on the UI side.

[Runtime selection](../src/pi/runtime/selection.ts) uses [bundled Pi](../resources/pi-runtime-bootstrap.cjs) when `pi.executablePath` is blank and an external command or path otherwise.
Invalid bundled assets stop startup without a `PATH` fallback.

Interactive sessions require a [trusted, file-backed workspace](security.md#project-trust).
Workspace Trust does not grant approval to project-local Pi resources.
RPC launches pass `--no-approve` unless `pi.approveProjectResources` is enabled.
