# Security and Privacy

**Without a permission policy, ordinary Pi sessions can run tools and change files without confirmation.**
[Focused edits](#focused-edits) require read-only proposal generation and Preview before Apply.

- **Launch and access:** [Runtime selection](#runtime-selection-and-update-ownership) · [Processes and bridges](#process-boundaries) · [Project trust](#project-trust)
- **Permissions:** [Pi tools](#pi-tools) · [Tool and shell permissions](#tool-and-shell-permissions) · [Extension dialogs](#extension-dialogs) · [Direct shell](#direct-shell)
- **Session ownership:** [Sidebar](#concurrent-sidebar-sessions) · [Editor panels](#concurrent-editor-sessions) · [Session controls and terminal handoff](#foreground-resource-and-session-controls)
- **Settings and credentials:** [Settings page](#settings-page) · [Native Pi and MCP](#native-pi-configuration) · [Provider authentication](#isolated-provider-authentication)
- **Composer:** [File completion](#composer-file-completion) · [Slash commands](#sidebar-slash-commands) · [In-flight instructions](#in-flight-instructions) · [Drafts and history](#composer-draft-recovery-and-history-navigation)
- **Editor workflows:** [Annotations](#temporary-editor-annotations) · [Changes and checkpoints](#change-safety) · [Git review and import](#workflow-snapshots) · [Semantic context and diagnostics](#semantic-context-and-diagnostic-repair) · [Attachments and tests](#context-and-test-evidence) · [Debugger](#debugger-inspection)
- **Display and storage:** [Webview](#webview-safety) · [Logs](#operational-logging) · [Data limits](#data-bounds) · [Transcript and status](#transcript-and-status-behavior) · [Extension widgets](#pi-extension-status-and-text-widgets)
- **Data sharing:** [Session transfer and sharing](#session-transfer-and-external-sharing) · [External services](#external-services)

## Runtime Selection and Update Ownership

- An unset, empty, or whitespace-only `pi.executablePath` selects bundled Pi.
- A nonempty command or path selects external Pi, including an explicitly saved `pi` command.
  Reset removes only the selected target's override, so another override can still select external Pi.
  The extension preserves saved executable overrides, including legacy `pi`, because it cannot infer intent.

Changes apply to new processes or an explicitly confirmed restart, not to an active client.

### Bundled startup checks

Bundled paths resolve from the active extension installation on the workspace Extension Host, not the workspace or local UI machine.
Launch requires a verified package identity, entry point and runtime files, not a system `pi` or `node`.
The extension uses `dist/cli.js` to load patched `minimatch` and `semver` dependencies.
The VSIX excludes `dist/bundle` because Pi's prebuilt CLI bypasses npm overrides.
Missing or invalid assets and unsupported host runtimes fail without PATH fallback, replacement-session creation, or automatic operation replay.
These checks are not a sandbox against code that can modify the extension installation.

### Session recovery on reload

A bounded header read must verify an existing session and matching workspace before the extension saves a restore reference.
An assigned but unsaved path clears the previous reference and stays in memory.

If the legacy restore file is confirmed missing, the extension clears only the reference and starts a fresh session with the same runtime.
Startup or the current request continues without confirmation, with a short Sidebar recovery notice.
Recovery never deletes or recreates existing session files.

- Before clearing the reference and again before replacement startup, the extension rechecks trust, ownership, launch policy, canonical workspace, runtime assets and the expected reference.
- An invalid header, missing header workspace, dangling symlink, permission error or invalid bundled runtime does not authorize missing-file recovery.
- Only external Pi retains the automatic fresh-session fallback for other restore errors.
- History synchronization failures authorize neither fallback.

### Updates and environment

Extension releases update bundled Pi.
Bundled startup must not pass Electron's Node-mode flag to tools or nested Electron programs.
It ignores inherited package and managed-install locations and suppresses automatic Pi version checks.
Version-check suppression stays in Pi's environment and can reach descendants.
It is not offline mode or a general network restriction.

The bootstrap rejects an initial CLI `update` before importing upstream code, even with a custom `npmCommand` in Pi settings.
This prevents updates to the packaged runtime or unrelated global installations through that route.
Pinned Pi 1.10.0 has no built-in TUI `/update` route.

External Pi retains its environment, Node/shim lookup, package-directory behavior and update ownership.
The extension does not change ordinary user-created terminals, install Pi globally or add a PATH entry.

### Shared user data

Ordinary bundled and external launches on the same host share Pi's user store, provider environment, resources and session storage.
`PI_CODING_AGENT_DIR` remains effective.
Runtime selection adds no credential isolation, migration or independent user store.
Only isolated helpers use disposable directories and the existing environment allowlist with the selected runtime's required launch fields.
User-installed Pi extensions remain trusted executable code and must support the selected version.

See [Bundled runtime validation](bundled-runtime-validation.md) for evidence and unverified targets.
Asset presence does not establish cross-platform or remote execution support.

## Process Boundaries

The extension starts Pi with `shell: false`.
On Windows, external Pi launches follow these rules:

- Native `.exe` files run directly.
- Only the complete standard npm Node shim template without extra shebang arguments or environment assignments is recognized.
  Its Node executable and script run directly without evaluating batch text.
- Other batch wrappers fail closed.

External executable and Node lookup use the final normalized child environment and working directory, not an inherited parent PATH fallback.
Windows environment keys are merged and removed case-insensitively.
A missing or empty PATH disables bare-name search.
Empty PATH entries do not implicitly search the workspace.
Explicit relative executable paths and relative PATH entries use the child working directory.

### Cleanup and residual processes

Both clients use bounded cleanup, even with open pipes or failed termination.

- POSIX clients own a detached process group.
- Windows clients own the direct runtime rather than `cmd.exe`.
  Windows descendant cleanup is unverified even after a confirmed root exit.
  RPC termination reports an explicit warning.
- Cleanup warnings must reach the session owner even after a failed start or session deletion.
  Never forward late session state to a replacement.
- One-shot failures must report any cleanup uncertainty.

A disconnected client does not prove that escaped or Windows descendants stopped.
Unverified RPC cleanup leaves an unverified-agent reservation that blocks exclusive operations on the canonical root until window reload.
Ordinary shared agent requests remain allowed, but checkpoint attribution is unverified.
The reservation cannot isolate external writers.
Treat recovered queue drafts as uncertain and verify remaining work before any conflicting operation.

### Process input and credentials

The extension sends prompts, source code, terminal text and image payloads to Pi over stdin, not as process arguments.
Pi provider authentication stays in Pi's credential store or provider environment variables.

### Bridge access

Each Sidebar runtime, each editor runtime and the integrated terminal environment have separate bridges on random loopback TCP ports in the same Extension Host environment.
Every request and event subscription requires that bridge's random token.

- The window publishes the terminal bridge variables through the terminal environment collection.
  Processes in an authenticated terminal can inherit the token.
  Terminal handoff uses this same bridge even if its original editor panel closes.
- Each interactive runtime passes private bridge credentials only to its own RPC launches.
  Selecting or closing a conversation cannot replace or clear the terminal environment.
- Independent background and worktree agents receive neither bridge credentials nor the bridge extension.

The non-secret `PI_VSCODE_BRIDGE_EXTENSION` variable identifies the bridge bundled with the active VSIX.
In an ordinary integrated shell, pass it explicitly with `pi --extension`.

The bridge allowlist covers bounded editor context, language-provider navigation metadata, file opening, notifications and JSON-safe events from same-host VS Code extensions.
It exposes no arbitrary command execution or file mutation method.
Oversized or malformed frames fail closed and terminate their socket.
Never replay bridge requests or deliver late replies to a replacement session.

## Concurrent Sidebar Sessions

Selecting a conversation changes the target of new commands, not work already in progress.
The original runtime keeps its request, queue, workspace lease, drafts, attachments and pending input.
Session lists show bounded metadata, not inactive transcripts or images.

New sessions and unloaded saved sessions open in separate runtimes.
If an editor owns a saved session, Pi reveals its panel instead of starting a second writer.

The host rejects actions from stale views.
Accepted actions, including **Stop**, input, approvals and proposal callbacks, stay bound to their original conversation, client, request and workspace.
After asynchronous validation, the host checks the original request again before it queues an instruction.
A session switch reserves the destination file and checks its identity before sending the switch command.
If the host cannot verify a switch after admission, it disconnects the client instead of repeating the command.
These checks do not lock files against external changes.

### Drafts after session replacement

Replacing a known session file blocks a nonempty draft, including text reported late from the previous session.
First assignment and reconnection to the same file are not replacements.
Verify the session and clear the text in that conversation before sending, queueing or starting background work.

- The block survives disconnects, selection changes and reopening the view.
  Neither a stale empty report nor late acceptance removes it.
- Check draft context before and after background approval.
  It identifies stale input and is not a secret or an extra permission.
- Even after startup or view recreation, acceptance may clear only the submitted conversation's unchanged text and revision.

### Activity and unread results

Host activity labels reflect this window only: **Idle**, **Running**, **Waiting for input**, **Completed**, **Failed** and **Stopped**.

- **Completed** requires settlement of the owned request, including queue reconciliation.
  Neither an assistant message ending nor a non-busy snapshot is sufficient.
  Completion does not certify semantic success or file correctness.
- A handled tool error or automatic retry alone does not mean **Failed**.
- **Waiting for input** differs from an idle composer.
  Delivery or cleanup uncertainty remains a separate warning.

**Unread** marks a settled result or actionable failure in this window.
Only viewing the exact result in the visible conversation while following the latest loaded output acknowledges it.
Selecting a row, viewing earlier history or receiving progress does not count.
The marker is not durable history, a permission signal or proof that work is safe to repeat.

### Shared runtime limit and admission

Sidebar conversations and editor panels share **nine slots** per window, including retained idle sessions and sessions in cleanup quarantine.
No conversation has a reserved slot.
The Sessions composer needs a slot before it can launch Pi.
At capacity, the host rejects creation without evicting active work, losing a draft or changing selection.

Admission requires trust, a matching file-backed canonical workspace and a writer reservation.
Sidebar sessions share workspace files without a separate opening confirmation.
They add no worktree or credential isolation.
Concurrent checkpoint safeguards apply on admission, before a competing prompt, not when opening the Sessions launcher.
Failed admission must not start work.

### Closing a Sidebar session

**Close Session** confirms stopping work and discarding unsent memory-only state without deleting saved Pi history.
Cancellation leaves the session unchanged.
You cannot discard protected failed-restore data to free capacity.

Writer and slot release require bounded, verified cleanup.
Unverified cleanup quarantines the writer and slot and blocks exclusive workflows on the original canonical launch root until reload.
Changing the display selection cannot clear that block or transfer it to a different root.
Inspect and stop residual processes before reload.
Ordinary agent admission does not certify cleanup or checkpoint attribution.

### Command ownership

New commands capture the last selected Sidebar conversation or Pi editor tab.
Switching to a source file does not change the target.

- Capture the controller and runtime together before asynchronous work.
  Never transfer approved context, pending callbacks or proposals to a replacement.
  Reject an editor action if the same tab replaced its session or client while waiting for input.
  If a request quotes a full section boundary and includes context or instructions, Pi for VS Code records the request length in UTF-16 code units before those sections.
  This field separates the request from attachments for display and does not grant permissions.
  If the last session's folder was removed, closing it creates an empty composer in a remaining trusted folder.
  If you remove the folder of a Sessions composer, clear its unsent text and attachments before the composer can move.
  Starting a session from the composer checks its own folder, not the folder of a different live conversation.
- A settings restart token must match the original runtime, even if two clients report the same session ID and generation.
- Only the current client can authorize editor annotations.
  A selection change invalidates the previous client's annotation authority.
- Terminal recovery follows the handed-off runtime, not the selection.
  Return ownership before closing that Sidebar conversation.
  If its editor tab has closed, explicit recovery uses a fresh Sidebar runtime and the persisted ownership record.

### Retention and shutdown

Only the selected Sidebar conversation updates the existing workspace restore reference and bounded transcript cache.
Other conversations, activity and unread state stay in memory only.
Reload does not replay queued work.
Opted-in text uses the [shared draft store](#composer-draft-recovery-and-history-navigation).
Hiding or disposing of the webview alone does not stop retained runtimes.
Extension deactivation shuts down owned runtimes.

See [earlier evidence and unverified targets](feature-matrix.md#concurrent-sidebar-sessions).

## Concurrent Editor Sessions

**Pi: New Concurrent Session** and the Pi view-title **+** require a trusted, file-backed workspace and explicit shared-file confirmation.
Editor sessions share [nine slots](#shared-runtime-limit-and-admission) with Sidebar conversations.
Each panel has its own conversation, pending work and **Stop** control.
Workspace files, Pi credentials, configuration, resources and session storage remain shared.
These runtimes are not a sandbox.

Hiding a panel or switching tabs does not stop its work.
Closing a panel shuts down only its runtime and retains saved Pi session files, subject to [cleanup limits](#unverified-cleanup).

Editor sessions do not restore or restart automatically across window reload.
Their transcript caches and restore references stay in memory.
Opted-in composer text uses the same consent and storage limits as Sidebar drafts.
After the editor panel closes and writer cleanup is verified, you can resume a saved session through the Sidebar.

### Session-file writers

Only one RPC writer in this window may own a canonical session-file path, even before the file exists.
If Pi has not created the session directory, the extension resolves the nearest existing ancestor and appends the missing path components without writing to disk.
A dangling link does not count as a missing component.
After asynchronous checks, startup, reconnect and prompt dispatch must still match both the original workspace-folder URI and the canonical launch root.
The first workspace folder is not a fallback.

- A switch reserves the destination before dispatch and holds both reservations until verification or confirmed cleanup.
  A late refresh cannot release the destination or restore a retired writer's claim.
- Session deletion holds a separate reservation through filesystem deletion after the old writer stops.
- A normal panel close releases its session slot only after all pending bounded stops settle.

### Unverified cleanup

Unverified cleanup quarantines the writer's reservations and slot until window reload, even after panel closure.
Cleanup uncertainty, including Windows descendant warnings, blocks exclusive operations even after an idle close or failed startup.
The block applies to the original launch root, not a later workspace or the session-file directory.
Ordinary agents can still run, but overlapping work invalidates checkpoint attribution.

Inspect and stop residual processes before reloading the window.
No request is retried automatically.
Writer reservations cannot lock other windows or external Pi processes or prove detached descendants stopped.

### Editor actions

[Command ownership](#command-ownership) follows the selected Pi conversation.
Sidebar navigation still uses the Sidebar list.
Trust, project-resource approval, read-only enforcement, Preview/Apply, stale-content checks, and exclusive workflow gates remain required.

### Validation limits

Earlier [editor-session validation](feature-matrix.md#concurrent-interactive-editor-sessions) recorded passing offline host regressions and two-document Chromium checks.
These results predate shared Sidebar admission and do not verify it.

A focused macOS VS Code 1.146.0 native check verified two editor panels and independent Stop with a deterministic RPC fixture and disposable profile.
It did not use a live provider or install the extension.
Complete native UI, remote, other-platform, reload and live-provider behavior remain unverified for this change.

## Pi Tools

Foreground, background and worktree sessions do not pass a fixed `--tools` list.
Pi exposes its default `read`, `write`, `bash` and `edit` tools alongside tools from installed Pi extensions.
Background and worktree buttons require explicit confirmation before launch.
Focused preview workflows use a packaged read-only gate while generating proposals.

## Tool and Shell Permissions

Pi and installed Pi extensions own tool and shell permissions.
Without a permission policy, tools and shell commands can run without confirmation.
Installed extensions run with the user's permissions and are not a sandbox.

- pi-vscode does not package a tool-confirmation gate, set a permission mode or add approval for built-in `bash`, `edit` and `write` calls.
- For `!` and `!!` in the Sidebar and controlled Pi terminal, pi-vscode adds no execution approval or host authorization handshake.
  The extension displays Pi-requested dialogs unchanged.

Workspace trust, project-resource approval, read-only proposal enforcement, Preview/Apply, stale-content checks, and other workflow confirmations remain required.
Historical validation records describe the behavior checked at that time, not the current tool/shell permission contract.

## Extension Dialogs

Each reply is bound to the exact inbound event, originating RPC client and session generation.
Native requests identify their source conversation.
Changing selection does not transfer or cancel them.
Closing one runtime cannot cancel another's requests.

- Each request can complete only once.
  Duplicate IDs are rejected and failed response writes are never retried.
- Stop, disconnect, disposal, session replacement and observed session-identity changes invalidate pending handles before a replacement process can receive a reply.
- Each runtime admits at most 16 pending dialogs and remembers at most 4,096 IDs per generation.
  Further requests fail closed until that generation ends.
- Validate each select list as a whole: at most 100 string options and 100,000 total characters.
  Invalid or oversized lists never become partial permission menus.

### Multiline editor

The multiline editor requires per-use acceptance of the non-secret text contract before creating an untitled document.
Do not use it for credentials.
VS Code can retain text in hot-exit backups, and the extension cannot guarantee removal.
Only one owned multiline editor request can be active across all runtimes.
Prefill and submitted text are limited to 100,000 characters.

- **Submit** captures the full current document text and version once.
  An empty string is a value, not cancellation.
  Native document line endings can normalize mixed line endings.
- **Save** is not submission and can create a user-selected file.
- **Cancel** and close return no partial text.

The host checks the exact active owned document for Submit/Cancel commands.
Context keys alone do not authorize a response.

Cleanup disables request actions and closes only owned tabs.
Dirty untitled text can prompt **Save** / **Don't Save** / **Cancel**.
Choose **Don't Save** to discard it.
If you cancel the close, explicitly close or discard any remaining inactive document.

The controller does not write dialog text to workspace paths, transcript state, configuration or extension storage.
Returned text reaches the requesting Pi extension and can enter ordinary provider or history flows under that extension's behavior.

### Deadlines and confirmations

Pi-provided deadlines cancel input, select, editor confirmation pickers and timed confirmation reviews locally without sending a competing timeout default.
Deadline checks reject late results even if timer callbacks were delayed.
A truncated permission message can never directly authorize an action.

- **Untimed:** Pi-requested confirmations keep the complete native permission modal.
  Stable VS Code APIs cannot dismiss it on client replacement, but a late result cannot authorize the replacement client.
- **Timed:** A cancellable picker lists **Block** first and requires a full read-only review before **Allow**.
  Only the active review (up to 100,000 characters) and its live request can authorize **Allow** or **Block**.
  Timeout, close or invalidation expires the review.

## Direct Shell

Direct-shell RPC requires explicit `!command` or `!!command` in column one of an idle session composer.
Leading whitespace, code fences and prose produce model prompts.
A leading backslash escapes one exclamation mark.
Model output, tool output, history and retry never dispatch shell syntax.

The host rejects empty commands, hidden or control characters and commands over 8,000 characters.
It also rejects attachments, queued and background submissions and the Sessions-level composer.

### Execution requirements

The Sidebar, not the terminal, must own Pi.
Direct shell also requires:

- Exclusive ownership of a trusted, file-backed workspace.
- Matching canonical workspace and session identity and unchanged launch policy.
- No pending queue or extension dialog.

Before submission, the host revalidates the originating client, session, workspace, command, context mode, trust and policy.
These checks do not request execution approval.

Direct shell requires a verified packaged read-only policy for exactly Pi 1.3.0, 1.5.2 or 1.10.0.
Discovery runs no probe command and does not authorize execution.
The read-only policy still throws while preview-only work is active.

A `user_bash` handler returns `undefined` to continue.
Only a valid `{ operations }` or `{ result }` replaces execution.
Tool-call `{ block }` objects are invalid here.
The earlier Pi 1.3.0 reference check observed handler failures reported and rethrown before local execution.
The [extracted-runtime smoke check](bundled-runtime-validation.md#pi-1100-regression-checks) verifies that handler failure blocks shell dispatch without adding a message.

The controlled TUI adds no pi-vscode confirmation for `user_bash`.
Pi and installed extensions can still request their own dialogs or enforce their own permission policies.

### Output and history

Shell command text stays on Pi stdin.
The launcher uses `shell: false` and Pi performs the explicit shell execution.
The extension retains up to 64,000 output characters and displays them as inert text without terminal or hidden formatting controls.

- `!` enters model context on the next prompt under Pi's normal history and compaction rules.
- `!!` stays out of model context but remains in Pi session history, exports and later sharing.
  It is not private execution or deletion.

Exclusive ownership covers history refresh.
If post-submission verification fails, the host disconnects the originating client before releasing ownership so later prompts cannot use stale history.
Rejection before submission keeps the composer draft.
Accepted submissions clear only the captured composer revision.

### Cancellation and recovery

The 60-second execution deadline is separate from normal RPC request timeouts.
On Stop or deadline expiry, the host requests `abort_bash`.
It requires acknowledgement and the final execution result, with five-second bounded waits.
Missing or failed evidence disconnects Pi and reports cleanup uncertainty without replaying the command.

Even acknowledged cancellation cannot establish that escaped or Windows descendants stopped.
Inspect processes, Source Control and external effects before conflicting work.
Direct-shell checkpoints have no restorable files and cannot roll back arbitrary shell or service effects.

## Project Trust

The host rejects new workflow processes and mutations in untrusted or virtual workspaces, independently of the UI.
Foreground actions and resumed session headers must match Pi's canonical working directory.
Open cross-worktree sessions in the matching workspace window.

Project-local Pi settings, extensions, skills and prompts are not approved by default.
Enable `pi.approveProjectResources` only for a trusted workspace.
When disabled, RPC launches explicitly pass `--no-approve` instead of relying on inherited global Pi approval.

### Worktree creation

**Pi: New Worktree in New Window** checks trust, local desktop placement and the selected file-backed repository in the host.
It then creates a worktree through VS Code's built-in Git extension.
It does not start a Pi request, grant trust to the new window, change task permissions or remove the worktree on failure or close.
Normal Git checkout and VS Code worktree setup can run configured hooks or tasks, or copy and link files according to existing settings.
Do not treat the worktree as a security sandbox.

### Bridge installation and migration

The VSIX bundles the Pi bridge extension.
Foreground RPC and **Open in Terminal** Pi sessions load it only in their own processes.
Release and source installers and extension activation remove only this project's historical global bridge paths: `picode.ts` and `pi-vscode.ts`.
They do not create a Pi extension directory on clean installation.

Activation performs this migration before starting Pi and fails closed if cleanup cannot complete.
This prevents a legacy global copy from loading beside the bundled bridge after a direct VSIX or Marketplace upgrade.
Review Pi extensions before installation or explicit loading because they run with the user's permissions.

## Foreground Resource and Session Controls

The following operations require exclusive access to the canonical workspace:

- RPC reload, fork, clone, tree navigation, session replacement and restart.
- Terminal ownership, direct shell, Apply, import, restore and background tasks.

Ordinary interactive requests can run together, but not during an exclusive operation.
Sidebar display selection needs no exclusive access.
These gates serialize conflicting extension-owned workflows in this window, not other windows or external processes.

### Discovering and switching sessions

Discovery reads bounded metadata for up to 100 saved sessions in the same workspace from the selected Sidebar session's directory or another known session directory in that workspace.
Live entries remain selectable outside that subset.
A stale picker or failed discovery cannot authorize a destination.

- Opening a saved session requires header, identity, canonical path, writer reservation, workspace, trust and launch-policy checks before startup.
- Before dispatch, an RPC switch requires a matching saved ID and unchanged file and header.
  The switch holds exclusive access through verification of the active session.
- Verified cancellation keeps that runtime's current session.
  A thrown RPC result or failed authoritative refresh disconnects the originating client because the destination may already be active.
  Neither outcome automatically repeats the switch or sends a model request.

### Control checks and failures

Controls reject busy sessions, queued instructions, active extension dialogs and untrusted or virtual workspaces.
They also reject stale client generations, changed session or leaf identity and canonical workspace mismatches.
Cold configuration operations can hold the same guard without starting Pi.

1. After asynchronous UI, approval callbacks revalidate the origin.
   After asynchronous preparation, recheck trust, disposal, launch policy and canonical working directory before startup.
2. Dispatch requires exactly one expected extension command with canonical packaged-path metadata, plus bridge and policy markers.
   The packaged control command is not a model tool or a bridge mutation endpoint.
   If dispatch cannot find it, a separate read-only policy handles reserved control input so a discovery/dispatch race cannot turn control JSON into a model prompt.
3. Verify that Pi handled the control without extension errors and that the expected commands and runtime state are still active.
   Navigation requires a matching cancellation result and verification of the expected leaf.

Missing policy ownership, partial reload, unexpected model activity, timeout, disconnect or failed strict refresh causes disconnection without automatic retry, rollback or replay.
A failed UI refresh does not prove that a branch mutation failed.
Keep source sessions and inspect actual history before recovery.

### Reload, restart and tree navigation

Reload retains the launch-time executable, options and project-approval decision.
Do not reuse the old extension context after reload.
Changing the launch decision requires separate explicit restart confirmation.
Restart opens the captured persistent session directly, without falling back to a fresh session.
Before the first connection, restart uses the workspace and launch policy of the approved operation, not a newly focused editor.
Failure can leave Pi disconnected and does not restore old configuration bytes.

Tree retrieval is limited to 2,000 entries and 100 levels.
Drafts are limited to 50,000 characters.
Tree items do not retain image payloads.
The host does not edit JSONL parent IDs.
Navigation does not undo filesystem, Git, shell, service or external effects.
Unsummarized navigation alone is not durable across restart in the checked Pi version.

### Terminal handoff and ownership return

Handoff stops the foreground RPC writer before constructing the terminal.
It transfers the canonical gate without an unlock/relock gap and holds it until explicit ownership return.
Closing the originating editor tab leaves the gate with the window until recovery completes.
Recovery matches the saved canonical root to an open, trusted folder and uses that folder's settings.
If the folder is missing, reopen it before you retry recovery.

- **Before stopping Pi or launching the terminal**, the extension saves a bounded ownership record with the canonical root and session identity, without credentials.
  The block survives reload.
  Invalid records fail closed and explicit clearing does not resume an unverifiable session.
- **At launch**, the terminal receives the same packaged bridge, read-only policy, launch overrides and explicit project-resource approval flag.
  The extension passes them as argument arrays and environment, never shell text.
  Handoff does not transmit drafts or ordinary attachments.
  Foreground terminal credentials do not become background-agent credentials.
- **On return**, terminal closure does not establish descendant termination.
  Returning ownership requires explicit confirmation, revalidation of trust, root and current policy, and confirmed same-session startup.
  Normal ownership also requires successful record removal.

Pi assigns an unsaved session path before writing a header.
Its temporary ID is not durable.
Empty sessions use the captured launch cwd and assigned path.
Saved sessions must also match the persisted ID and header cwd.

Storage failures prevent launch or stop a new writer and retain recovery ownership.
Stop cleanup warnings require inspection confirmation before launching another writer.
Cancellation after uncertain cleanup or terminal-construction failure leaves ownership held for recovery.

## Temporary Editor Annotations

`vscode_annotate` adds temporary whole-line highlights, hovers and read-only comments.
Treat them as explanations, not verified diagnostics.
`pi.annotations.initialState` affects only new or replaced annotations.

VS Code can open the Comments panel or change the layout or scroll position when annotations expand, change or disappear.
VS Code settings can hide comments even in a visible editor.
The extension does not write files, open tabs, change focus or selection, scroll the editor itself or override VS Code comments settings.

### Eligible documents and replacements

`vscode_annotate` accepts inclusive one-based whole-line ranges in one already-open regular text document.
The document must be inside the trusted workspace matching the foreground Pi working directory.

- Dirty buffers and inactive tabs are supported.
  Admission and final validation both require a current text or diff tab, not a cached document left after tab closure.
- Validate workspace-root aliases against their canonical root.
  Reject nested symlinks, hard-linked leaves, outside-root paths, ambiguous open aliases and non-file resources.
- Replacement requires exact current lines after line-ending normalization and unchanged buffer version, file identity, workspace binding, trust and origin.
  Edits or clearing annotations during validation invalidate pending work.
  These checks are not atomic against external filesystem changes.

### Annotation authority

An ordinary bridge token alone cannot authorize annotations.
Each interactive RPC client receives its own random `PI_VSCODE_ANNOTATION_TOKEN` in its launch environment.

- The host rejects annotation-origin and annotation requests from inactive clients.
- The terminal environment collection never receives the credential.
  Terminal handoff explicitly removes it and background launches remove inherited values.
- Authorization requires the current live client, session and canonical working directory.
  Clearing annotations, changes to the session or resources and client replacement invalidate prior authorization.
  Cancelled, disconnected or expired work cannot restore cleared annotations.
- A read-only question may annotate, but control transitions reject new annotations.

These credentials isolate ordinary terminal and background bridge callers, not trusted code inside the foreground Pi process.
Pi extensions and foreground subprocesses can access their process environment, so this is not a sandbox against credential theft.
Credentials and opaque origins stay out of model-visible tool schemas and results, logs, VS Code storage and terminal handoff.
Origin or transport failures produce sanitized tool errors without automatic retry.

### Display and limits

The packaged read-only gate permits exactly `vscode_annotate` as an additional editor-only operation.
File mutation, shell execution and unrelated extension tools remain blocked.
Hovers and comments display literal untrusted text without executable commands, HTML or automatic links.
Threads have no reply or edit actions.

| Scope | Limit |
| --- | --- |
| Per call | 20 annotations |
| Per annotation | 200 lines, 10,000 expected-text characters and 1,000 message characters |
| Retained | 100 annotations across 20 documents |

Invalid replacements fail atomically and keep all earlier annotations.
The extension never silently clamps ranges or evicts retained annotations.

### Clearing annotations

Annotation state is memory-only.

- Editing text, closing a document or closing its last text or diff tab clears that document's annotations.
  Saving without an edit does not.
- Manual clear, session or branch changes, resource reload, client replacement, disconnect, terminal handoff and disposal clear all annotations and invalidate pending work.
  Hiding the Sidebar does not.
- **Clear Annotations** adds no Problems entries, persistence, provider request or source comment.

Clearing annotations does not erase Pi or provider history.
Ordinary retention applies to tool inputs, including expected text and explanations.

## Change Safety

### Focused edits

Focused edits from the editor enter the persistent Pi Chat session as proposals.
During generation, the extension controls the read-only policy and blocks tools outside its allowlist.

- **Apply** stays disabled until VS Code opens every requested diff for the current hunk selection.
  Changing the selection invalidates Preview.
  Clearing a proposal during validation prevents the host from opening further diffs or submitting the edit.
  This cannot cancel an edit already submitted to VS Code.
- **Apply** requires valid hunks from the captured text and a current document version immediately before the edit.
  Only selected hunks are applied.

### Checkpoint capture

Every ordinary foreground request starts conservative checkpoint capture because default Pi and extension-contributed tools can mutate state.
Any tool start makes automatic retry unsafe, even for a tool unknown to Pi.

1. Capture must finish before prompt submission.
   Late tool-start notifications never establish the before-image.
   Capture is limited to 10,000 entries and 20 MiB.
   The worker reads only the leased workspace and receives no prompt, model credentials or editor buffer text from the host.
2. The host excludes files affected by editor changes observed during capture and commits only complete snapshots.
   Failed capture discards partial results without bypassing protection or replaying the prompt.
3. After asynchronous preparation, the host rechecks trust, workspace identity, client generation, session and cancellation before sending the prompt.
   **Stop** before dispatch cancels preparation without sending a prompt or aborting the idle Pi client.
4. Hold the workspace lease through settlement.
   Verify ownership, dirty buffers and concurrent changes before publishing results.

### Checkpoint coverage and retention

Coverage requires existing regular text captured in advance and an unambiguous supported edit/write announcement whose expected result matches final disk text.
It does not prove every external writer's identity.

- Dirty buffers, unsupported files, creations, deletions and ambiguous attribution are excluded.
- Shell or custom-tool requests and process exits without settlement are non-restorable.
- Memory-only history is limited to 20 requests, 2 MiB per file side and 20 MiB of retained before/after bytes.
  Unresolved restore failures retain recovery data and may prevent retention of new history.

### Concurrent checkpoint invalidation

Admitting another Sidebar or editor session enables stricter checkpoint checks for all conversations.
Overlapping agent leases invalidate current request attribution, including overlap detected before capture begins.
Later workspace operations admitted under another owner invalidate historical restoration and previews, even if disk contents still match.
Invalidation blocks restoration without deleting retained failed-restore snapshots.

### Revert and restore

Only changes that still match are eligible for inline **Revert**.
Stale changes remain available for inspection.
The host checks the selected file before showing a revert confirmation and again before writing.
External files can still change between checks.

Restore checks all selected paths, contents, dirty buffers and later checkpoint dependencies before starting, then rechecks each write.
Successful and partial restore attempts invalidate dependent previews.
Proposals, imports, restores and active Pi work in the same canonical directory share an operation gate.
It cannot serialize another VS Code window or an external process.
No operation guarantees filesystem-wide atomicity or rolls back arbitrary shell or service effects.
Checkpoints never rewind the transcript or index.
Source Control review and backups remain required.

### Conversation deletion

Modal confirmation is required to delete a conversation.
The extension moves its persistent session file to Trash before starting a replacement session.

- If and only if the active file provider reports Trash as unsupported, the extension keeps the conversation and offers permanent deletion.
  Permanent deletion requires a second modal confirmation bound to the original session even if Pi starts a replacement.
  Ordinary permission or I/O failures never trigger this option.
- If recovery starts a replacement session, the old transcript must not appear in it.
  The primary notice omits the session path.
  Choose **Show Output** to open safe technical records in **Output → Pi**.

## Webview Safety

The Pi conversation webview keeps `default-src` set to `none`.
It allows only nonce-authorized scripts and forbids eval.
All renderer assets and third-party license texts ship in the VSIX without a CDN.

- Stylesheets and fonts must load from local bundles through VS Code resource URIs.
- Inline styles are permitted for KaTeX layout attributes and Mermaid SVG styles, not message-supplied HTML or CSS.
- Transcript images require `img-src data:`.
- Network connections, external images, frames and object loads remain blocked.

### Transcript images

The Extension Host validates supported MIME, canonical Base64, decoded size, image header, and dimensions before delivery.
The webview independently validates bounded image payloads and treats attachment values as data, never HTML.
Another conversation can evict images from the shared renderer cache.
On selection, only referenced images still in that conversation's validated host cache may be resent.

### Markdown and streamed updates

The host parser escapes raw Markdown HTML.
Links allow only HTTP, HTTPS and mailto targets without whitespace or control characters.
Markdown images produce only their alt text.
Browser DOMPurify sanitization provides a second check before message HTML insertion.
It keeps the MathML needed for accessible math but removes active elements and event handlers.
User, model, tool, attachment and persisted text cannot inject raw scripts or HTML.

Streamed updates use the same Markdown rendering and browser sanitization as full snapshots.
They may update only the current assistant response in the matching transcript revision and Sidebar conversation.
A missing update requests an in-memory snapshot under the existing view binding, not a Pi history fetch or request replay.

### Math and diagrams

KaTeX uses `trust: false`, strict errors, 4,000 source characters per formula, 50 formulas per message, 200 macro expansions and a 10em size limit.
Resource-loading and HTML extension commands fall back to source.

Mermaid accepts only bounded flowcharts and sequence diagrams with complete fences.
Only the host can select the diagram script.
Before parsing, the renderer rejects configuration directives, front matter, user CSS, HTML, image shapes, external URL syntax and callbacks.
Mermaid 13 renders SVG text without the optional HTML labels plugin.
Mermaid strict mode and a second SVG sanitization pass remove links, images, foreign objects, animation elements, event handlers, and non-fragment URL references.
No diagram binding callbacks run.
Source remains available when parsing, layout, limits, or sanitization prevent a preview.

Diagram caches are bounded.
Source, edge and expansion limits bound work but cannot preempt synchronous renderer computation.
Late results cannot update changed content, detached elements or disposed views.
Generated HTML and SVG never replace Markdown in RPC or stored history.

## Settings Page

**Pi: Extension Settings** opens native VS Code Settings without starting Pi or reading native Pi files.
VS Code owns configuration targets, validation and save-on-edit.
Do not rely on the former custom form's input limits or save checks.

Native Settings editability is not a security boundary.
Do not assume that `pi.approveProjectResources` is disabled in an untrusted window.
The host independently checks trust, file-backed workspaces, launch policy and project resources to reject untrusted process launches and resource activation.

### Pi Configuration drafts

**Pi: Pi Configuration** edits saved Global Pi or Project Pi files, not VS Code settings.
Opening, reading, refreshing or switching scopes does not create files, discover models, start Pi or change a running session.
Activation still initializes the bridge and [removes legacy copies](#bridge-installation-and-migration).

Provider and model IDs are manual inputs, not verified catalog entries.
Neither saved values nor drafts establish the active session's configuration.

- Setting an override or changing a field creates a local draft.
  Drafts stay separate by scope and key and survive failed saves and scope changes.
- **Discard changes** removes only the draft.
- **Remove global override** or **Remove project override** removes the saved value for that scope instead of copying the inherited value.
- **Reload saved values** preserves unrelated drafts and does not reload Pi resources.

### Save and recovery checks

The host validates the request, scope, revision, key, type and value against allowed settings and MCP metadata.
Limits are 32 KiB per request and 512 KiB per validated response to accommodate inherited values.
Rejection due to a full host queue writes nothing.

- Native saves are explicit and bound to the submitted scope.
  Revision checks and file snapshots reject known stale writes, including changed inheritance sources.
  They cannot prevent races with other windows or external writers.
  A conflicting draft requires an explicit row reload, not a page refresh, to use a new revision.
- Workspace, approval or agent-directory changes invalidate configuration snapshots.
  Reject stale results after a new load or panel disposal.
- While the panel is hidden, only bounded, validated common-setting drafts are recoverable from webview state, not full snapshots, MCP data or authentication fields.
  Restart feedback can survive hiding, but recovery never stores restart authority or repeats the action.
  Closing the panel discards drafts.

### Panel restrictions

The panel permits only bundled scripts and styles, with `default-src 'none'`, nonce-only scripts and no inline styles.
It allows no network connections, images, fonts, frames or objects.
Display configuration values as text, never HTML.
The webview cannot write VS Code settings or choose filesystem paths, JSON member paths, commands or complete native objects.
Only fixed host commands can open Settings or show `pi.approveProjectResources`.
Reviewing project approval requires a current panel and native-file access.
It does not change approval, trust or runtime state.

### Restart authority

Saving, removing an override or reloading saved values never restarts Pi.
**Restart Pi…** requires single-use authority bound to the current panel, runtime, workspace and launch policy.
The usual confirmation and checks for trust, canonical workspace, session identity, ownership, pending work, dialogs and cleanup still apply.

- A cancelled or failed restart keeps saved files and drafts.
  After failure, the runtime state is uncertain.
- Even after a completed restart, resumed-session values and VS Code launch overrides can take precedence.
- Closing the panel invalidates unused authority.
  A native file operation or confirmed restart already accepted by the host can finish after the panel closes.

## Native Pi Configuration

Native controls require a trusted, file-backed workspace even for Global Pi.
Pi Configuration permits inline edits to common settings and safe MCP metadata, not arbitrary native file editing.
Use the explicit native management interfaces for server creation, transport editing, credentials, authentication, diagnostics and advanced editing.
Native management remains available from the Command Palette.

### File locations and scope

Passive opening or reading creates no files and starts no Pi process, server, credential command, authentication flow or connection.
Remote windows use remote host paths.

- **Global Pi** uses the Extension Host's `~/.pi/agent` or `PI_CODING_AGENT_DIR`.
- **Project Pi** uses the current launch workspace's `.pi` in the first workspace folder, not a multi-root selection.
  Unapproved Project overrides and MCP entries stay inactive even after editing.
  Inherited Global values are not marked inactive.

MCP enabled/exposure saves and resets affect only the selected native scope.
Project metadata overrides preserve inherited transport and credentials.

### Browser and host data

Management code never reads `auth.json` or `mcp-auth.json`.
Full native file snapshots stay in host memory only.
The browser receives only:

- Validated, allowlisted common-setting values.
  Invalid existing values produce fixed diagnostics without the raw value.
- Safe MCP metadata: validated names, transport type, source, enabled/exposure metadata and unknown connection state.
  This excludes URLs, commands, arguments, environment and header values, OAuth fields and raw errors.
- Opaque revision tokens and a host-owned restart action token.

Raw file text, unlisted settings and MCP transport or authentication fields stay on the host and out of browser messages, persisted browser state and logs.

### File validation and writes

Common controls accept only regular single-link files up to 128 KiB containing strict UTF-8 JSON with bounded nesting.
The shared canonical workspace and canonical target-file gates serialize extension-owned work.

- An open editor for a missing file unrelated to native configuration does not block these controls.
  Open editor documents for missing configuration targets, dangling aliases, changed alias bindings, dirty or version-changed target buffers and non-ENOENT path errors fail closed.
  Windows and macOS also block missing target-name variants.
- Before writing, verify trust, canonical ancestors, file identity, writable mode and clean editor buffers.
  Each edit must still match the captured workspace, agent directory, scope, approval, environment and file revisions, including inheritance sources.
- Reset removes only the selected override.
  Unknown keys and unrelated member bytes stay unchanged.
- Only an explicit override save can create the needed configuration file and missing Pi directories under the captured canonical ancestor.
  Reading, drafting, discarding or resetting an absent override creates nothing.
  Saving one file does not create the other.

Other windows or external processes can race these checks.
An I/O failure can leave a partial write or newly created file.
No compensating write restores stale full-file content.

After a warning, the explicit advanced native editor opens an existing `settings.json` or `mcp.json`.
It uses normal VS Code Save and backups, not the bounded common controls.
If the file is absent, first save an override with the common controls.

### Applying saved settings

Saving or resetting a row does not apply runtime settings, approve a project, load executable resources or install a package.
It does not reload or restart a runtime or connect an MCP server.
**Apply** is separate, explicit and idle-only.
If the file saves but Apply fails, the extension reports this without rolling back the file.

Resource reload can execute configured resources and connect servers under existing trust.
Startup model preferences still need controlled restart.
Background agents remain unchanged.
Runtime queue, compaction and retry setters also request Global Pi persistence.
RPC acknowledgement does not verify disk durability.

### MCP diagnostics and authentication

The explicit `pi mcp list --json` diagnostic requires approval for all enabled file-configured servers, local server and credential-command execution, and network access.
Pi CLI saved project trust differs from the VS Code approval switch.

- Project MCP configuration without project-resource approval blocks diagnostics.
  Even with approval, the CLI may skip project entries not trusted in native Pi.
  Management never changes native trust.
- The diagnostic uses shell-free argument arrays without credentials, a 30-second deadline, cancellation, a combined 128 KiB output limit and bounded cleanup.
- Only allowlisted diagnostic metadata stays in memory, separate from current-session evidence.
  Raw transport, error and stderr output is discarded.

Interactive MCP authentication stays in the controlled Pi terminal.
Guidance requires verified built-in command ownership.
The extension injects no command or credentials into terminal input.
Pi owns browser and remote redirects, tokens, logout and cancellation.
Returning from the terminal does not prove authentication succeeded.
Third-party command output is never treated as native connection state.

See [Native configuration contract](native-configuration.md) for upstream API gates and remaining acceptance items.

## Operational Logging

Sidebar sessions, editor sessions and inline completion share one host-local **Output → Pi** log.
Choose **Show Output** to inspect it without moving editor focus.
The extension can record warnings even with the Sidebar closed.
Logging does not start Pi, retry work, change operation ownership or open a panel.
Cleanup uncertainty, delivery uncertainty and instructions not to repeat completed commands remain in the Sidebar.

### Recorded and excluded data

Records contain only typed, allowlisted metadata:

- Fixed operation, result and category names, validated filesystem codes, exit codes or signals.
- Bounded counts and durations, flags, host-generated operation IDs and client generations.
- At activation, extension and VS Code versions, platform and local or remote host category, not remote names.

All log levels exclude:

- Prompts, responses, thinking, code, tool, shell, terminal and queue text, attachments, images, session paths and titles.
- Credentials, authentication redirects, MCP transport fields, annotation origins and tokens.
- Stdout, stderr, malformed frames, error messages, causes and stacks.
  Unknown errors use `unknown`.
  Oversized-frame diagnostics must not disclose the frame, raw error or path.

### Log levels and limits

VS Code supplies timestamps, severity, log-level filtering and file retention.
Use its built-in log-level controls.
The extension adds no logging setting, telemetry, upload or workspace log file.

- **Info** records operation boundaries and results.
- **Warn/Error** records abnormal outcomes.
- **Debug/Trace** can expose safe command timing and discarded or cancelled work, not raw content.

Application-generated records exclude terminal, control and bidirectional formatting characters.
They are limited to 8,000 characters and marked if truncated.
Repeated protocol and runtime warnings produce at most one detailed record per code and client generation every five seconds.
The log reports suppressed totals.
Suppression tracks at most 32 generations and never hides final outcomes or conversation warnings.
The application keeps no unbounded log buffer.

VS Code log files can outlive the current window.
Review log files before sharing.
Allowlisting does not guarantee every future diagnostic is safe.
This extension does not provide secure erasure of VS Code-managed logs or backups.

## Data Bounds

Text attachments have per-item and aggregate limits.
Image limits cover count, MIME type, canonical Base64 encoding, decoded byte size, a 16,777,216 decoded-pixel ceiling and active-model capability.
The webview and Extension Host both validate clipboard images.
SVG payloads are rejected.

### Image caches

Routine transcript updates carry bounded image metadata, not image bytes.
VS Code workspace state does not store image payloads.

- Each host and webview cache holds up to 100 images and 25 MiB, with at most 5 MiB per image.
- Each history synchronization processes only retained-window images, up to 25 MiB of estimated decoded data.
- Missing, rejected or evicted images can appear as unavailable instead of triggering unbounded recovery.

### Protocol and output limits

| Data | Limit |
| --- | --- |
| Persistent Pi RPC JSON lines and unterminated fragments | 64 MiB of decoded UTF-8, excluding LF but including an optional trailing CR |
| Bridge request and response frames | 1 MiB |
| One-shot Pi output | 5 MiB |

A fatal decoding error stops further input, commands and dialog replies, even during cleanup.
The extension also bounds editor selections, diagnostics, tool output, persisted messages, completion context, change snapshots and background-task output.

## Transcript and Status Behavior

### Provider thinking

Provider thinking is for display only.
It never enters answer text extraction, prompt construction or edit-proposal parsing.

- Do not expose opaque signatures from thinking, text or tool calls in Sidebar state, HTML or VS Code workspace storage.
- Discard text from redacted blocks.
  Display visible thinking as plain text without terminal controls or bidirectional overrides.
- Thinking shares the retained transcript budget of 100 messages and 250,000 characters.
  Streams and history have block limits.
  Mark omissions and never display incomplete messages from another session or accept stale history.

Pi can retain thinking in its own session files under its normal data policy.
The extension restores it from Pi, not its workspace cache.
Disclosure state is local to the current panel.

### Attachments and tool calls

Attachments belong only to the submitted turn.
Acceptance consumes only its captured, unpinned attachments, not new ones added during startup.
Rejected or cancelled submissions keep attachments, and retry uses the original snapshot.

Within the shared transcript budget, the panel retains at most 30 tool calls with up to 8,000 characters each for input and output.
At a history window boundary, a response and its retained tool calls move to the earlier window together.
If one source entry exceeds a complete window, the answer has priority.
**Earlier** cannot retrieve omitted tool details separately.
VS Code workspace storage does not retain tool payloads.
Pi session history has its own retention.

### Stop and operational notices

**Stop** must remain available for cancellable foreground work.
Operational notices use safe summaries and an explicit **Show Output** action.
Raw runtime diagnostics and paths do not enter the notice or Output.
Queued-instruction uncertainty takes precedence over nested warnings so the UI never encourages a blind resend.

## Pi Extension Status and Text Widgets

Pi extension status and text widgets stay in memory only.
Their keys are not verified extension identities.
Extension text cannot set host connection, permission, pending-delivery or Stop state, or replace host warnings.

Each client/session generation limits status and widget counts and key and line lengths separately.
Status and widgets share a 32,000-code-unit retention limit per generation.

- Invalid or oversized updates must not replace existing entries or displace host controls.
- Display keys and values as plain text without terminal escape sequences, control characters or bidirectional overrides.
  Never interpret them as HTML, Markdown, links or executable components.

Clear status and widgets before session changes, branching or resource reload, and on client replacement, failed startup, stop, disconnect or disposal.
Only new events from the current client may repopulate cleared state.
Reopening a panel during the same runtime can show its current in-memory state.

## Workflow Snapshots

Git review uses fixed argument vectors, no shell, no optional index writes, bounded output and cancellation deadlines.
Git read paths disable hooks, fsmonitor, external diff and textconv.
Result capture disables configured clean, smudge and process filters.
Inherited `GIT_*` overrides are removed.

### Review scopes and limits

| Scope | Comparison |
| --- | --- |
| Staged | HEAD against the index |
| Unstaged | Index against the worktree, including non-ignored untracked files |
| Complete working tree | HEAD against final files |
| Branch | Selected merge-base tree against the HEAD tree |

Bases come from at most 200 enumerated local or remote refs, never arbitrary revision arguments.
No fetch occurs.
Unstaged renames appear as deleted and added paths, not inferred rename matches.
Capture allows 100 reviewed files, 100 KB per side, 400 KB of retained text, 200 KB of diff and 45 seconds.
Excluded files stay marked as not reviewed.

### Snapshot checks

- Reject capture for non-UTF-8 path records.
  Exclude unsafe paths, binary files, symlinks and submodules rather than interpreting them as model-selected filesystem targets.
- Worktree snapshots require canonical containment, unchanged ancestors and a bounded regular single-link file.
  The path and open file must still identify the same file after reading.
  Reject observed parent swaps even if a renamed parent is restored.
  On POSIX, avoid blocking on a substituted FIFO.
- For mutable scopes, revalidate repository identity, HEAD and index entries.
  For worktree scopes, also revalidate changed and untracked names and retained contents.
- For branch review, revalidate the selected base OID, merge-base and HEAD independently of dirty index or worktree state.

Git Review rechecks the snapshot during request preparation and before publishing findings.
It rejects a replacement client even if that client reports the same session ID.
These checks are not atomic against external processes.
Source snapshots require confirmation before transmission.
Existing Pi history and later tool reads remain separate context.
The extension adds no snapshot persistence.
Approved Pi requests follow ordinary provider and history rules.

### Findings and fixes

Findings must match captured text and cannot invent paths or ranges.
Up to eight reviews stay in memory only, replaced per repository and scope.
Problems point to immutable before/after documents labelled with capture scope and time, not live worktree diagnostics.

- Native Problems clicks can reopen historical text without a fresh Git check.
  Explicit finding navigation, Ask and Fix always revalidate repository, session and snapshot identity.
  Stale detection clears that review.
- Before-images and diverged worktrees are ask-only.
  A fix requires an after-image matching the current writable document inside the selected workspace.
  It rejects nested symlinks and revalidates on Preview and Apply.
  Use the selected folder's URI so an open buffer under a workspace alias cannot bypass version checks.
  A buffer change during writable checks invalidates the fix.

### Isolated-task import and cleanup

Isolated-task metadata records the exact detached base and originating repository identity.
Import excludes executable-bit changes/additions rather than silently losing mode changes.

- Before writing, revalidate task inactivity, source revision, destination identity, clean affected buffers and base-or-already-imported content.
  Legacy or interrupted tasks with unverifiable inactivity cannot import.
  PID reuse fails closed.
- Import never stages, resets, changes branches or deletes the source worktree.
  Partial I/O failures report exact applied, skipped and failed paths for recovery.
- Explicit worktree removal is destructive and separately confirmed.
  Missing or unowned cleanup paths fail closed.

## Semantic Context and Diagnostic Repair

Semantic actions require a trusted, file-backed workspace before invoking language providers.
Provider commands can activate third-party language extensions.
Read-only means no requested mutation, not a sandbox for provider code.

Semantic lookup, excerpts and diagnostic repair support workspace-root symlinks or junctions only while the selected folder URI maps to the same canonical root.
Recheck the root after asynchronous document and writable checks.
Reject malformed or cross-workspace targets and file or directory symlinks below that root.

### Language-provider results and excerpts

Language-provider results are limited to 50 with a shared five-second deadline.
Cancellation or timeout discards late results but cannot stop an extension's internal provider work.

- The authenticated foreground-only `vscode_code_context` bridge returns only metadata, with zero-based ranges and one-based source input.
  The 1 MiB bridge frame limit and Pi tool output truncation at 50 KB or 2,000 lines still apply.
- Manual attachments can include 20 excerpts of 4,000 characters each, subject to existing item and aggregate bounds.
  Ordinary inspection, redaction, pinning and explicit send rules apply.
  Reattach excerpts instead of using single-file refresh.

### Diagnostic snapshots

Workspace diagnostic repair selects up to 100 errors or warnings across 20 regular files in one canonical workspace matching Pi's working directory.
Limits are 100,000 characters per file and 400,000 serialized characters per request or response.

- Capture the exact contents and versions of already-dirty buffers in the snapshot before asynchronous checks.
- Other documents must match a verified disk snapshot before inspection or transmission, even if they become dirty while opening.
  Apply the same containment, identity and file-type checks as for [worktree snapshots](#snapshot-checks).
  Disk reads are limited to 400,003 bytes and the 100,000-character text limit still applies.
- Compare decoded text using the configured encoding, accounting for byte order marks and VS Code line-ending normalization.
  A recognized label does not guarantee identical codec tables.
  Unsupported codecs, malformed bytes, decoder/editor mapping differences (such as some Big5-HKSCS extensions or ISO-8859-1 control bytes) and changed text fail closed.

These checks are not atomic against external processes.
VS Code may load a path that changed during validation, but the workflow neither retains unmatched text in its snapshot nor sends it to Pi.

Inspection and modal transmission confirmation precede the read-only Pi request.
Strict JSON replacements may target only captured paths.
Reject unknown or duplicate paths, operations, binary content and oversized responses.
No files are created, renamed or deleted.

### Applying and observing diagnostic repairs

1. Preview each selected file.
   The workspace path must resolve to the captured canonical root at both Preview and Apply.
2. Apply requires exclusive access and checks all target paths, contents, versions and writable states.
   Recheck all versions after asynchronous validation and before applying the changes together.
   External processes and other windows can still race validation.
3. Treat a false apply result as an error, never a reason for a compensating write.
   Use native Undo and Source Control for recovery.

Post-Apply observations last one second.
Diagnostics are reported as disappeared, still present or not revalidated.
The absence of an event does not prove a fix, and disappearance never means tests passed.
Proposals, observations and findings are not persistent.

## Composer File Completion

Completion runs locally in the workspace Extension Host without calling Pi.
It searches only the trusted, file-backed workspace whose canonical root matches the active working directory.
Queries and results are not logged or persisted.

- A workspace-root URI alias is supported.
  Nested links, traversal, non-file schemes, hard-linked leaves and outside-root results are rejected.
- Discovery uses enabled boolean `files.exclude` and `search.exclude` patterns and fixed generated-directory exclusions.
  It does not interpret `.gitignore` or conditional exclusion objects.
  Add sensitive paths to supported exclusions or filenames can appear locally before capture.

### Discovery and expiry

Discovery is limited to 2,000 paths, 30 candidates and two seconds.
Queries permit 256 characters and paths 1,024 characters.
A candidate is single-use and expires after 30 seconds.
Changing the draft, cursor, selection, composition or session invalidates old results.
Capture blocks editing and Send for up to five seconds.
Late results cannot replace a newer draft.

### Path insertion and attachment capture

Tab checks the candidate path before insertion without opening or reading the document.
There is no shell quoting contract.
Completion is disabled for `!` and `!!` drafts.

For `@` attachments, verify the canonical path, ancestors and file identity before and after opening the document.
Clean text must match the bounded disk snapshot under the configured encoding.
An already-dirty buffer must retain its captured version throughout validation.
These checks are not atomic against external processes.

- Binary, oversized, stale or replaced files fail without changing the token or attachment list.
- Successful capture uses the existing attachment pipeline, including text limits, sensitive-name warnings, inspection, redaction and pins.
  The matched token is removed only after capture succeeds.
  Captured text reaches Pi only through explicit ordinary submission.

## Sidebar Slash Commands

The host owns a fixed catalog of Sidebar shortcuts and action routes.
Typing `/` or completing a suggestion does not start Pi or submit a request.
Inserting a resource command is not submission.
Disconnected suggestions contain only local shortcuts, not a retained runtime catalog.
Display command names, descriptions and resource labels as text, never HTML.

- `/settings`, `/extension-settings` and `/session` open existing configuration or read-only details without starting Pi.
- Other local commands connect only after explicit submission through the existing runtime startup path.
  Trust, canonical workspace, launch policy, foreground ownership and project-resource approval remain unchanged.
- `/skills` and `/commands` use only Pi's public command catalog.
  They do not scan skill files or change approval, settings or permissions.
  Discovery and native pickers do not submit a prompt.
- `/compact` still runs Pi compaction.

### Routing and stale input

Local shortcut names take precedence over duplicate runtime command names.
Invalid local arguments fail instead of falling through to a model prompt.
The case-insensitive `vscode-pi-*` namespace stays reserved for verified host controls.

`/new` and `/resume` reject attachments and prepared editor actions.
Sidebar navigation need not wait for another conversation's request, queue or dialog.
Other local shortcuts require the originating session's startup, idle, queue and dialog checks.
Recheck the view, client, session, working directory and prepared action after startup or picker interaction.

Navigation, insertion and clearing stay bound to the original conversation, view and draft.
Only the accepted text and revision may be cleared.
Cancellation, rejection and late results must not clear newer input.

## Context and Test Evidence

Attachment inspection shows exactly the queued snapshots, not all provider context.
Filename and secret warnings and log redaction are best-effort, not guaranteed detection.

### Selection references

Only **Ask About Selection** prepares ordinary composer references rather than a separate read-only editor request.
It captures selected text and range before focus changes and stages a removable in-memory reference.
It sends no prompt, replaces no session and leaves the draft intact.
Capturing the same range again replaces its snapshot.

Opening the Sidebar can still start Pi through the existing startup flow.
Sensitive-content and truncation warnings can appear together when it opens.
Sending these references requires explicit ordinary composer submission under existing session permissions and queue checks.

### Prepared read-only actions

Other selection actions prepare a read-only request bound to the exact references, session and source.
The browser receives only an opaque request ID, display labels and input requirements.

- Only the designated reference can be replaced.
  Required references must fit in full because truncated text cannot authorize a full-range proposal.
  Changing the target or session invalidates the action.
- **Send** must match the current action.
  Stale or missing authorization cannot fall back to ordinary dispatch.
  Check the source version before generation and recheck pending actions after preparation or background approval.
  Editor callbacks cannot be retried automatically.
- Prepared actions cannot enter ordinary queues, direct shell, slash commands, background submission or the Sessions new-session route.
  Preview actions retain the read-only policy and all Preview/Apply, stale-content, writable-document and canonical-operation checks.
- Cancellation retains references and text but removes the prepared read-only intent.
  A later ordinary Send uses ordinary composer permissions.

### Redaction and retention

Pins are bounded in-memory text, expire with the session or reload and never refresh silently.
Redaction creates a new revision.
Accepted sends consume only the captured unpinned reference IDs and composer revision.

- Attachment editing uses a normal untitled editor that VS Code may back up for hot exit.
  Close or discard it after use.
- Debug and test redaction uses password-masked literal replacement and fresh read-only inspection instead of an untitled copy.
  The extension does not persist raw debug snapshots or checkpoint text.
  User-approved provider transmission and Pi history follow their usual retention rules.

### Test commands and evidence

Test commands use executable and argument vectors supplied by the user, not model output or shell expressions.
Each run shows the working directory and requires explicit trust and approval.
It executes workspace code with the user's privileges and can have side effects.

- Runs are limited to 60 seconds and 256 KiB of output.
  Timeout or cancellation attempts to stop owned processes, but escaped and Windows descendants may continue.
  Open pipes can leave cleanup unverified.
- Bind each observed run to the selected clean source version and disk contents.
  Check both before and after execution and before proposing a repair.
  A mismatch requires fresh evidence, and external writers can still race checks.
- Existing logs must be explicitly selected UTF-8 files limited to 100,000 bytes.
  They preserve multiline content without creating another hot-exit-backed editor.

Only observed process results count as test evidence.
Supplied logs and background model summaries are labelled accordingly.

### Test repairs

Inspect and redact test output before the read-only repair request.
Preview is separate from Apply.
There are at most two repair attempts.

- **Apply** requires explicit save/rerun approval.
  After approval and before changing the buffer, revalidate the captured workspace root, session, trust and source version.
- Cancellation or rejected aliases cause no edit or save, so a later ordinary Save cannot persist an aborted repair.
  No compensating write or rollback overwrites concurrent user edits.
- If an approved save fails, the edit remains available for user recovery and reruns are blocked.

## In-Flight Instructions

Only ordinary composer requests own the active session queue.
Callback-owned editor, review, repair and debug requests cannot accept continuations.
Slash commands are not queued.

- The **Steer** button and Enter send steering messages after current tool calls while queueing is available.
- Follow-up is keyboard-only: Alt+Enter on macOS and Linux clients, or Ctrl+Q on Windows clients, including when connected to WSL or another remote workspace.

Either path starts immediately while Pi is idle.
Pi's `steeringMode` and `followUpMode` control one-at-a-time versus grouped delivery and are not overridden.

### Queue and attachment limits

The queue holds up to 10 messages and 50,000 characters.
Before acceptance, queued instructions capture text context and up to five validated images of 5 MiB each.
The selected model must support images.

Pi acknowledges queue state by text only.
The host therefore keeps attachment ownership in memory, limited to 30 MiB across pending and recovered snapshots.
Older recovered entries can be evicted.
Acceptance consumes only captured unpinned attachment IDs, leaving attachments added during acceptance in the next draft.

Pending summaries contain only an instruction ID, queue kind, up to 1,000 display characters and an attachment indicator.
Image bytes and recovery callbacks stay out of public state, queue inspection, diagnostics and workspace persistence.

### Delivery and recovery

Only the matching user-message start confirms delivery, not queue removal.
Identical instructions remain distinct.
`agent_settled`, not a model-turn end, closes the request and checkpoint.

- On prompt failure, recover undelivered instructions and attachments.
  Never recover or replay a delivered instruction.
  A malformed acknowledgement after an authoritative user start disconnects safely without making that instruction replayable.
- Cancellation clears pending instructions before abort.
  Verified clearing preserves text and attachment snapshots in the recovery picker.
  Unsupported commands, missing queue-state acknowledgement, inconsistent ordering or ambiguous delivery stop or disconnect Pi and mark retained drafts uncertain.
- If settlement or process exit leaves delivery unconfirmed, treat the draft as uncertain.
  Review history before resending it.

Recovery is explicit and never replays automatically.
Attachment recovery data stays in memory and does not survive an Extension Host reload.
Draft insertion and accepted-send clearing check the composer revision.
Attachment restoration fails atomically if newer draft attachments have consumed its limits.

## Composer Draft Recovery and History Navigation

Text draft retention is off until the user accepts a workspace-specific non-secret storage notice.
VS Code workspace storage keeps opted-in text separate from transcripts and outside Settings Sync.
Sidebar and editor composers share consent and aggregate limits, even for sessions with memory-only transcripts.

### Stored records and expiry

- Allowlisted records contain only a hashed session-file owner (or the separate Sessions composer), text and an update timestamp.
  Attachments, pins, image bytes, extension-dialog text and queued-message recovery ledgers stay out of this store.
- The store holds up to 20 records and 250,000 total characters, with 50,000 characters per draft.
  Recovery expires after seven days.
  Cleanup runs on the next activation or access.
  An offline workspace cannot perform scheduled deletion.
- VS Code manages storage placement and backups.
  There is no credential-storage or secure-erasure guarantee.

### Observed storage locations

| Checked client | Active envelope |
| --- | --- |
| Linux desktop 1.106.0 and 1.142.0 | Disposable client profile's `User/workspaceStorage/<workspace-id>/state.vscdb`, in the `ItemTable` row for `narumi.narumi-pi` |
| VS Code Server web clients | Client browser's workspace IndexedDB `ItemTable` row, not the remote server's active storage rows |

A remote Extension Host does not imply server-side workspaceState retention.
Even with client-side retention, the remote host receives and processes draft updates through VS Code's authenticated connection.
These updates are not model or provider requests.

The observations cover local desktop and loopback web-remote clients, not Remote SSH, WSL, container or cross-machine deployments.
The approval notice states that other remote layouts remain unverified.

### Restoring and discarding drafts

- **Restore** requires an empty, unchanged composer.
  It inserts text without sending, queueing or dispatching a shell command.
  Retained text with uncertain context blocks normal submission until the user verifies the session and clears it.
- **Discard** removes the current record.
- **Disable and discard all** applies across all composer views, cancels pending consent, clears retained records and removes the owned key.
- Storage failures are reported and can leave older persisted bytes.
  Do not rely on recovery as a backup.

An accepted submission may clear only the captured draft revision from the same writer.
Even an identical draft saved by another view must survive a late reply.
Writer identities stay in host memory, outside storage and browser messages.
Stale updates must not restore discarded text or clear newer input.

### History browsing and search

Browsing requires idle-session ownership.
Reject stale results after new work, a branch or resource change, or client replacement.
Synchronization failures preserve existing session references and files without automatic new-session fallback or request replay.

- Each history window displays up to 100 messages and 250,000 characters shared by content and thinking.
  Earlier windows do not replace the persisted latest cache.
  Omitted long-message portions are labelled and not independently retrievable.
- The bounded navigation cache holds neither raw responses nor image payloads.
  Browsing uses no raw session-file read, private pagination API or model prompt.
- Public `get_messages` has no pagination.
  Full-response decoding and synchronous JSON parsing can still increase memory use and pause the Extension Host.

Search is local, literal and case-sensitive.
It covers current-window rendered answer and shell text, including code and diagram source, but excludes thinking, tool details, images and rendered SVG text.
Limits are 250,000 text characters, 256 query characters and 1,000 match ranges.

## Debugger Inspection

Only explicit js-debug capture while paused in `node` or `pwa-node` is enabled.
Capture is valid only for the selected frame and pause.
Continuing, stepping, restarting, changing frames or terminating invalidates it.

- Disable custom description and property generators and automatic getter expansion.
  Recheck these settings for the debug session's workspace before reading debugger data.
- Limit requests to `stackTrace`, `scopes` and one non-expensive local `variables` scope.
  Limits are 20 frames, 50 candidates, 1,000 characters per value, 20,000 total characters and a five-second deadline.
  Send no evaluate, mutation, memory, recursive or lazy-value requests.
- The checked adapter read path can still perform adapter-specific inspection work.
  It does not guarantee inert evaluation across debugger versions.

Exclude raw launch configuration and environment.
Source excerpts require clean, bounded regular files inside the workspace.
Capture and variable selection are local.
Only a second inspected/redacted snapshot plus an explicit question can reach Pi.
Debug snapshots cannot be pinned.

## Isolated Provider Authentication

Provider sign-in and sign-out are separate from process-free native VS Code Settings and Pi Configuration.
A user command acquires foreground ownership and the canonical workspace operation gate without starting the ordinary agent.
Authentication also serializes access to the selected canonical Pi store within this Extension Host, not other VS Code windows.
Pi owns cross-process credential-store synchronization.
VS Code does not copy, back up or restore credential files.

### Helper isolation

The packaged helper supports only Pi 1.3.0, 1.5.2 or 1.10.0, bundled or external.

- The helper uses disposable working, home, agent and session directories, offline startup and an OS/runtime/proxy environment allowlist.
  It discovers no extensions, MCP, tools, skills, prompts, context or themes.
- Bootstrap does not inherit provider credentials, bridge tokens, Node hooks or ordinary user settings.
- Built-in provider discovery uses an empty isolated store without reading the selected store, checking credentials or fetching models.
  The helper does not load custom extension providers.

### Approval, credentials and redirects

Only explicit host, store and provider approval permits a login or logout request containing the selected store path on stdin.
The helper never returns credentials.
Provider prose and raw errors are discarded.

- Secrets, private text and complete manual redirect values use dedicated password-masked native input, not generic RPC input, an editor or a webview.
  No secret values enter process arguments, browser state, extension storage, transcripts, telemetry or diagnostic editors.
- Browser and device URLs require HTTPS, explicit native approval and no credentials, fragments or controls.
  The complete URL is preserved.
  Pi owns redirect state, expiry and provider callback behavior.
- Complete redirect URIs are private input.
  Only the provider's authorization URL can open in the browser.
- Prompt cancellation or helper completion invalidates pending native input and browser approval.
  Late answers cannot reach another flow.

### Helper limits and cleanup

| Scope | Limit |
| --- | --- |
| Frame | 16 KiB |
| Total output, including diagnostics | 256 KiB |
| Interaction | 100 prompts, 20 browser or device events, 8,192 characters per input |
| Startup deadline | 15 seconds |
| Operation deadline | Five minutes |

Disposal aborts owned helpers and input listeners.
Cleanup is bounded and reports uncertainty, including Windows descendants.

### Authentication results

Distinguish a successful store change from a credential change followed by a failed catalog refresh.
Running model selection and conversation state do not change.
Refresh requires explicit Pi restart.
Cancellation, failure or uncertain completion never starts another login.

Sign-out is store deletion, not provider revocation.
Environment and model-configuration credentials can remain effective.
Live-provider and remote authorization and provider-specific configuration prompts remain unvalidated.

## Session Transfer and External Sharing

Local JSONL operations use the isolated helper and public Pi session APIs.
Validate the full v3 file before passing a private staged copy to Pi.
A temporary directory alias must not relax source or destination checks.

### JSONL validation

- Verify the open file and its ancestors.
  Reject unsafe paths, symbolic or hard links and a mismatched working directory.
- Reject unsupported versions, invalid UTF-8, a missing final newline, unknown entries, roles or blocks, and duplicate IDs.
- Reject missing, forward or cyclic parents and invalid branch-relative compaction or context-edit references.
- Require canonical Base64 and enforce decoded byte limits for session images.

| Scope | Limit |
| --- | --- |
| File and lines | 32 MiB per file, 8 MiB per line |
| Structure | 50,000 entries, depth 64, 500,000 data nodes/reference steps |
| Decoded images | 5 MiB per image, 25 MiB total |

These limits bound retained work but do not ensure filesystem-wide atomicity against external processes.

### Session location and identity

The read-only session-location query requires foreground ownership, a verified packaged command and a matching response.
It returns bounded location, identity and branch metadata and an entry digest, not the session entries.
It must not reload resources or change the session.
The session directory must already exist because the query does not create it.

Import can start from a new session with an assigned path but no file.
JSONL export and sharing require a readable persisted source and matching digest.
Before local transfer or approved upload, recheck the origin, canonical paths, branch, entry digest and source bytes.
A matching leaf alone is insufficient.

### Local export

JSONL export covers the active branch, not the Sidebar transcript.
HTML retains Pi's full-tree rendering, which can include abandoned branches.
Initialization must not append metadata to the source.

Local export uses no network and exclusively creates a new regular file with private mode.
It never replaces an existing name.
Failed writes report a retained partial output instead of deleting or overwriting another writer's data.

### Import and activation

Pi may append initialization metadata to the staged import, not the source.
Validate the resulting complete tree and create a separate copy in Pi's active session directory, not the parent of an externally resumed file.
Activation requires exclusive access and current trust, workspace, origin and client checks.
Cancellation, failure or uncertainty retains the source, old session and any created copy without replaying the switch.
Clear session-bound attachments, pins, proposals, streams, retry and checkpoint UI only on verified activation.
Do not replace history with a stale result from an earlier client, session or request.

### Inspecting and approving a share

Sharing requires a separate host action, not a bridge or webview upload.
Preparation and read-only inspection are local.
GitHub sharing accepts only active-branch JSONL up to 2 MiB.

1. Inspect all raw entries, including excluded shell output, images, tool arguments and output, opaque thinking signatures and extension metadata.
2. Literal redaction changes string values in a fresh payload without changing source files.
   It invalidates inspection and can make the shared JSONL non-resumable.
3. Inspect the exact latest payload before separate modal upload approval.

Inspection data stays in memory only.
Native read-only documents can remain visible until closed.

### GitHub uploads

**Anyone with the link can read a non-public gist.**
Local deletion does not remove the uploaded copy.
Remote deletion is a separate action.

The host uses `gh` without a shell to create a non-public gist on github.com.
Only approved bytes go to stdin.
GitHub credentials stay with `gh`.

- Output is limited to 64 KiB and execution to 60 seconds.
  Raw CLI diagnostics are discarded.
- Accept only HTTPS gist.github.com user/hex-ID links without tokens or fragments.
- A timeout, cancellation, malformed response or lost process result makes the upload uncertain.
  Never retry automatically.

Radius is blocked because its artifact transport has no verified public contract.
No private module or endpoint is called.

## External Services

The selected Pi provider receives prompts and context under its own privacy policy.
Git hosting, SSH, cloud agents, MCP servers and other Pi-extension services are separate external dependencies with their own authentication and data policies.
