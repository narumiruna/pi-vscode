# Security and Privacy

## Runtime Selection and Update Ownership

An unset, empty, or whitespace-only `pi.executablePath` selects bundled Pi.
A nonempty value selects external Pi, including an explicitly saved `pi` command.
Reset removes only the selected target's override, so another override can still select external Pi.
Changes apply to new processes or an explicitly confirmed restart, not an active client.

Bundled paths resolve from the active extension installation on the workspace Extension Host, not from the workspace or local UI machine.
Bundled launches require a verified package identity, entry point and runtime files, not a system `pi` or `node`.
The extension uses `dist/cli.js` to load patched `minimatch` and `semver` dependencies.
The VSIX excludes `dist/bundle` because Pi's prebuilt CLI bypasses npm overrides.
Missing or invalid assets and unsupported host runtimes fail without PATH fallback, replacement-session creation, or automatic operation replay.
These checks are not a sandbox against code that can modify the extension installation.

The reload restore reference is saved only after a bounded header read verifies an existing session and matching workspace.
An unsaved assigned path clears the previous restore reference but remains available in runtime memory.
An absent legacy restore file automatically clears only the restore reference and starts a fresh session with the unchanged selected runtime.
The current startup/request continues in the new session without a confirmation dialog; a short Sidebar notice reports the recovery.
Recovery never deletes or recreates existing session files.
Recovery requires confirmed file absence.
The extension rechecks trust, ownership, launch policy, canonical workspace, runtime assets and the expected restore reference before clearing it and before replacement startup.
An existing invalid header, missing header workspace, dangling symlink, permission error, or invalid bundled runtime does not authorize this missing-file recovery.
External Pi retains its earlier automatic fresh-session fallback for other restore errors; bundled Pi does not.
History synchronization failures do not authorize either restore fallback.
Saved executable overrides, including legacy `pi`, remain unchanged because their intent cannot be inferred.

Bundled startup must not pass Electron's Node-mode flag to tools or nested Electron programs.
It suppresses automatic Pi version checks and ignores inherited package and managed-install locations.
Version-check suppression remains in Pi's environment and can reach descendants; it is not offline mode or a general network restriction.
The bootstrap rejects an initial CLI `update` command before importing upstream code, including when Pi settings specify a custom `npmCommand`.
This prevents that route from updating the packaged runtime or an unrelated global installation.
Pinned Pi 1.10.0 has no built-in TUI `/update` route.
Extension releases own bundled runtime updates.
External Pi retains its existing environment, Node/shim lookup, package-directory behavior, and update ownership.
Ordinary user-created terminals are unchanged; the extension adds no global Pi installation or PATH entry.

Ordinary bundled launches reuse the same Pi user store, provider environment, resources, and session storage as external Pi on that host.
`PI_CODING_AGENT_DIR` remains effective.
Runtime selection adds no credential isolation, migration, or independent user store.
Only isolated helpers retain disposable directories and the existing environment allowlist, with the selected runtime's required launch fields.
User-installed Pi extensions remain trusted executable code and must be compatible with the selected version.
See [Bundled runtime validation](bundled-runtime-validation.md) for evidence and unverified targets; asset presence does not establish cross-platform or remote execution support.

## Process Boundaries

The extension starts Pi with `shell: false`.
For external Pi on Windows, native `.exe` files run directly.
Only the complete standard npm Node shim template without extra shebang arguments or environment assignments is recognized; its Node executable and script run directly without evaluating batch text.
Other batch wrappers fail closed.
External executable and Node lookup use the final normalized child environment and working directory, not an inherited parent PATH fallback.
Windows environment keys are merged and removed without case sensitivity.
Missing or empty PATH disables bare-name search; empty PATH entries do not implicitly search the workspace.
Explicit relative executable paths and relative PATH entries use the child working directory.
Both clients share bounded process cleanup.
POSIX clients own a detached process group; Windows clients own the direct runtime rather than `cmd.exe`.
Windows descendant cleanup is not verified, including after a confirmed root exit, and RPC termination reports an explicit warning.
Cleanup warnings must reach the session owner even after a failed start or session deletion, without forwarding late session state to a replacement.
One-shot failures must report any cleanup uncertainty.
Open pipes and failed termination cannot justify waiting indefinitely.
A disconnected client does not prove that escaped or Windows descendants stopped.
An unverified RPC cleanup result leaves a canonical-root unverified-agent reservation that blocks later exclusive operations until window reload.
Ordinary shared agent requests remain allowed, with unverified checkpoint attribution.
The reservation cannot isolate external writers.
Treat recovered queue drafts as uncertain and verify remaining work before another operation that can conflict.
Prompts, source code, terminal text, and image payloads are written to Pi over stdin rather than process arguments.
Pi provider authentication remains in Pi's credential store or provider environment variables.
Primary, each auxiliary Sidebar runtime, and each editor runtime own a separate bridge on a random loopback TCP port in the same extension-host environment.
Each bridge request and event subscription requires that bridge's random token.
Only the stable Primary runtime publishes and clears bridge variables through the terminal environment collection for future integrated terminals.
Auxiliary runtimes pass private bridge credentials only to their own Pi launches; their creation, selection, and disposal cannot replace or clear Primary's terminal environment.
Independent background/worktree agents receive neither bridge credentials nor the bridge extension.
Oversized or malformed bridge frames fail closed and terminate their socket.
Never replay bridge requests or deliver late replies to a replacement session.
Processes in an authenticated terminal can inherit that token.
The non-secret `PI_VSCODE_BRIDGE_EXTENSION` variable identifies the bridge bundled with the active VSIX, but users must pass it explicitly with `pi --extension` in an ordinary integrated shell.
Requests remain allowlisted and expose no arbitrary command execution or file mutation method.
The bridge exposes bounded editor context, language-provider navigation metadata, file opening, notifications, and JSON-safe events from same-host VS Code extensions.

## Concurrent Sidebar Sessions

Selecting another conversation changes only the display.
The original runtime keeps its request, queue, workspace lease, drafts, attachments and pending input.
New sessions and unloaded saved sessions open in separate runtimes.
If an editor already owns a saved session, Pi reveals that panel instead of starting a second writer.

The host rejects actions from stale views.
Accepted actions, including Stop, input, approvals and proposal callbacks, stay bound to their original conversation, client, request and workspace.

Replacing a known session file blocks a nonempty draft, including text reported late from the previous session.
First assignment and reconnecting to the same file are not replacements.
The block survives disconnects, selection changes and reopening the view.
Verify the session and clear the text in that conversation before sending, queueing or starting background work.
A stale empty report or late acceptance cannot remove the block.
Check draft context before and after background approval.
The context identifies stale input; it is not a secret or an extra permission.
Acceptance may clear only the submitted conversation's unchanged text and revision, even after startup or view recreation.
Session lists expose bounded metadata, not inactive transcripts or images.

Activity labels are host-owned current-window evidence: Idle, Running, Waiting for input, Completed, Failed, and Stopped.
Completed requires owned request settlement, including queue reconciliation, not an assistant message end or a non-busy snapshot.
It does not certify semantic success or file correctness.
A handled tool error or automatic retry alone does not make a request Failed.
Input waiting is distinct from an idle composer, and delivery/cleanup uncertainty remains a separate warning.

Unread marks a settled result or actionable failure in this window.
Only viewing the exact result in the visible conversation while following the latest loaded output acknowledges it.
Selecting a row, viewing earlier history or receiving progress does not.
This marker is not durable history, a permission signal, or proof that work is safe to repeat.

One fixed shared pool permits **one Primary runtime plus eight additional runtimes total across auxiliary Sidebar conversations and editor panels**.
Retained idle sessions and cleanup-quarantined sessions count toward the additional eight.
Admission requires trust, a file-backed matching canonical workspace, and a writer reservation.
Sidebar sessions share workspace files and do not require a separate opening confirmation.
At capacity, creation is rejected without evicting active work, losing a draft, or changing selection.
No worktree or credential isolation is added.

Auxiliary **Close Session** confirms stopping its work and discarding unsent memory-only state without deleting saved Pi history.
Cancellation leaves it unchanged; protected failed-restore data cannot be discarded to free capacity.
Writer and slot release await bounded verified cleanup.
Unverified cleanup retains writer/capacity quarantine and exclusive-workflow exclusion on the originating canonical launch root until reload.
Display selection cannot clear that exclusion or transfer it to a later current root.
Inspect and stop residual processes before reload; ordinary agent admission does not certify cleanup or checkpoint attribution.

**Primary** labels the stable window-service owner, not current selection.
Only Primary owns terminal environment publication/handoff/recovery, restart, annotation authority, existing restore/cache keys, editor actions, review/repair/debug, settings/authentication, transfer/sharing, and public bridge broadcast.
The host must enforce these restrictions for auxiliary sessions even when the UI hides the controls.
Focus and selection do not retarget global commands.
Concurrent checkpoint safeguards apply on admission, before a competing prompt, not when opening the Sessions launcher.
Failed admission must not start work.

Activity, unread state, auxiliary transcripts, and auxiliary restore references stay memory-only.
Auxiliary sessions do not restore or replay queued work automatically.
Opted-in composer text still uses the shared draft store.
Hiding or disposing the webview alone does not stop retained runtimes; extension deactivation shuts down owned runtimes.
Offline unit, browser, and VS Code 1.146.0 native checks passed; see [current evidence and unverified targets](feature-matrix.md#concurrent-sidebar-sessions).

## Concurrent Editor Sessions

**Pi: New Concurrent Session** and the Pi view-title **+** require a trusted, file-backed workspace and explicit shared-file confirmation.
Editor sessions share the eight additional runtime slots with auxiliary Sidebar conversations.
Each panel has its own conversation, pending work and Stop control.
Workspace files, Pi credentials, configuration, resources, and session storage remain shared; these runtimes are not a sandbox.
Hiding a panel or switching tabs does not stop its work.
Closing a panel shuts down only its runtime and retains saved Pi session files, subject to the existing process-cleanup uncertainty limits.

Editor sessions do not restore or restart automatically across window reload.
Their transcript caches and restore references stay in memory.
Opted-in composer text uses the same consent and storage limits as Sidebar drafts.
A saved session can resume through the sidebar after its editor panel closes and writer cleanup is verified.

Only one RPC writer in this window may own a canonical session-file path, even before the file exists.
A switch reserves the destination before dispatch and retains both reservations until verification or confirmed cleanup.
A late refresh cannot release the destination or restore a retired writer's claim.
Session deletion holds a separate reservation through the filesystem deletion after the old writer stops.
A normal panel close releases its session slot only after all pending bounded stops settle.
Startup, reconnect and prompt dispatch must still match both the original workspace-folder URI and the canonical launch root after asynchronous checks.
The first workspace folder is not a fallback.
Unverified cleanup quarantines both the writer's reservations and its session slot until window reload, including after panel closure.
Even after an idle close or failed startup, cleanup uncertainty blocks exclusive operations on the original launch root, not a later workspace or the session-file directory.
This includes Windows descendant warnings.
Ordinary agents can still run, but overlapping work invalidates checkpoint attribution.
Inspect and stop residual processes before reloading the window; no request is retried automatically.
Writer reservations do not lock other windows or external Pi processes or prove that detached descendants stopped.

Editor-panel focus does not retarget Sidebar navigation commands or Primary-owned global integrations.
The host rejects editor-session terminal handoff, ownership return, restart and annotation requests.
Only Primary can recover terminal ownership.
Auxiliary sessions can retry after Primary clears the block.
Trust, project-resource approval, read-only enforcement, Preview/Apply, stale-content checks, and exclusive workflow gates remain required.
Earlier editor-session validation recorded passing offline host regressions and two-document Chromium checks; see [retained evidence](feature-matrix.md#concurrent-interactive-editor-sessions).
That evidence predates shared Sidebar admission and does not establish its final verification.
A focused macOS VS Code 1.146.0 native check verified two editor panels and independent Stop with a deterministic RPC fixture and disposable profile.
It did not use a live provider or install the extension.
Complete native UI, remote, other-platform, reload, and live-provider behavior remain unverified for this change.

## Pi Tools

Foreground, background, and worktree sessions do not pass a fixed `--tools` list.
Pi therefore exposes its default `read`, `write`, `bash`, and `edit` tools together with tools contributed by installed Pi extensions.
Background and worktree buttons require explicit confirmation before launch.
Focused preview workflows use a packaged read-only gate while generating proposals.

## Tool and Shell Permissions

Pi and installed Pi extensions own tool and shell permissions.
pi-vscode does not package a tool-confirmation gate, set a permission mode, or add approval for built-in `bash`, `edit`, and `write` calls.
Without a permission policy, tools and shell commands can run with no confirmation.
Installed extensions execute with the user's permissions; they are not a sandbox.

This also applies to `!` and `!!` in the sidebar and controlled Pi terminal: pi-vscode adds no extra execution approval or host authorization handshake.
Existing Pi-requested dialogs are displayed unchanged.

Workspace trust, project-resource approval, read-only proposal enforcement, Preview/Apply, stale-content checks, and other workflow confirmations remain required.
Historical validation records describe the behavior checked at that time, not the current tool/shell permission contract.

## Extension Dialogs

Dialog replies are bound to the exact inbound event, originating RPC client, and session generation.
Each request can complete once.
Duplicate IDs are rejected, and failed response writes are not retried.
Stop, disconnect, disposal, session replacement, and observed session-identity changes invalidate pending handles before a replacement process can receive a reply.
Each runtime admits at most 16 pending dialogs and remembers at most 4,096 IDs per generation; further requests fail closed until that generation ends.
Native requests identify their source conversation.
Changing selection does not transfer or cancel them, and closing one runtime cannot cancel another's requests.
Select lists are validated as a whole: at most 100 string options and 100,000 total characters.
Malformed or oversized lists never become partial permission menus.

The multiline editor requires per-use acceptance of the non-secret text contract before creating an untitled document.
VS Code can retain this text in hot-exit backups.
This is not a credential editor, and this extension cannot promise to remove VS Code backups.
Prefill and submitted text are limited to 100,000 characters, with one active owned multiline editor request across all runtimes at a time.
Submit captures the full current document text and version once; an empty string is a value, not cancellation.
Text uses the native document's line endings, which can normalize mixed line endings.
Save is not submission and can create a user-selected file.
Cancel and close return no partial text.
Submit/Cancel commands check the exact active owned document in the host; context keys alone do not authorize a response.

Cleanup disables request actions and closes only owned tabs.
Dirty untitled text can prompt Save / Don't Save / Cancel.
Choose Don't Save to discard it.
Cancelling the close can leave an inactive document; close/discard it explicitly.
The controller does not write dialog text to workspace paths, transcript state, configuration, or extension storage.
Returned text reaches the requesting Pi extension and can enter ordinary provider/history flows under that extension's behavior.

Pi-provided deadlines cancel input, select, editor confirmation pickers, and timed confirmation reviews locally without sending a competing timeout default.
Deadline checks also reject results if timer callbacks were delayed.
Untimed Pi-requested confirmations retain the complete native permission modal.
Stable VS Code APIs cannot dismiss that modal on client replacement, but its late result cannot authorize the replacement client.
Timed confirmations instead use a cancellable Block-first picker and a full read-only review before Allow.
Only the active read-only review (up to 100,000 characters) and its live request can authorize Allow or Block.
Timeout, close or invalidation expires the review.
No truncated permission message can directly authorize an action.

## Direct Shell

Only explicit column-one `!command` or `!!command` from an idle session composer uses direct-shell RPC.
Leading whitespace, code fences, and prose are model prompts.
A leading backslash escapes one exclamation mark.
Empty commands, hidden/control characters, commands over 8,000 characters, attachments, queued submission, background submission, and the Sessions-level composer are rejected.
Model output, tool output, history, and retry never dispatch shell syntax.

Direct shell requires exclusive workspace ownership, trust, a file-backed workspace, matching canonical workspace and session identity, unchanged launch policy, and no pending queue or extension dialog.
Pi must be under Sidebar rather than terminal ownership.
The host revalidates the originating client, session, workspace, command, context mode, trust and policy before submission.
These checks do not request execution approval.

Direct shell requires a verified packaged read-only policy for exactly Pi 1.3.0, 1.5.2, or 1.10.0.
Discovery runs no probe command and does not authorize execution.
The read-only policy still throws while preview-only work is active.
A `user_bash` handler returns `undefined` to continue; only a valid `{ operations }` or `{ result }` replaces execution.
Tool-call `{ block }` objects are invalid here.
The earlier Pi 1.3.0 reference check observed handler failures being reported and rethrown before local execution.
The [extracted-runtime smoke check](bundled-runtime-validation.md#pi-1100-regression-checks) verifies that handler failure blocks shell dispatch without adding a message.

The controlled TUI adds no pi-vscode confirmation for `user_bash`.
Pi and installed extensions can still request their own dialogs or enforce their own permission policies.

Shell command text stays on Pi stdin.
The launcher remains `shell: false`; Pi performs the explicit shell execution.
Output is limited to 64,000 retained characters and displayed as inert text without terminal or hidden formatting controls.
The exclusive operation covers history refresh.
Failed post-submission verification disconnects the originating client before releasing ownership so later prompts cannot use stale history.
`!` enters model context on the next prompt under Pi's normal history/compaction rules.
`!!` is excluded from model context but remains in Pi session history, exports, and later sharing.
It is not private execution or deletion.

A 60-second execution deadline is separate from normal RPC request timeouts.
Stop/deadline requests `abort_bash`, then requires acknowledgement and the final execution result, with five-second bounded waits.
Missing or failed evidence disconnects Pi, reports cleanup uncertainty, and never replays the command.
Even acknowledged cancellation cannot establish that escaped or Windows descendants stopped.
Inspect processes, Source Control, and external effects before conflicting work.
Direct-shell checkpoint entries have no restorable files; arbitrary shell/service effects cannot be rolled back.
Rejection before submission keeps the composer draft.
Accepted submissions clear only the captured composer revision.

## Project Trust

Project-local Pi settings, extensions, skills, and prompts are not approved by default.
Enable `pi.approveProjectResources` only for a trusted workspace.
RPC launches explicitly pass `--no-approve` when this setting is disabled, rather than relying on inherited global Pi approval.
New workflow processes and mutations reject untrusted or virtual workspaces in the host, not just disabled UI.
Foreground actions and resumed session headers must match Pi's canonical working directory.
Cross-worktree sessions must be opened in the matching workspace window.
**Pi: New Worktree in New Window** checks trust, local desktop placement, and the selected file-backed repository in the host before creating a worktree through VS Code’s built-in Git extension.
The command does not start a Pi request, grant trust to the new window, change task permissions, or remove the worktree on failure or close.
The normal Git checkout and VS Code worktree setup can run configured hooks or tasks, or copy and link files according to the existing settings.
Do not treat the worktree as a security sandbox.
The Pi bridge extension is bundled in the VSIX and loaded process-locally for foreground RPC and **Open in Terminal** Pi sessions.
Release/source installers and extension activation remove only the historical `picode.ts` and `pi-vscode.ts` global bridge paths created by this project; they do not create a Pi extension directory on a clean installation.
Activation performs this migration before starting Pi and fails closed if cleanup cannot complete, preventing a legacy global copy from loading beside the bundled bridge after a direct VSIX or Marketplace upgrade.
Pi extensions execute with the user's permissions and must be reviewed before installation or explicit loading.

## Foreground Resource and Session Controls

RPC reload, fork, clone, tree navigation, session replacement, restart, terminal ownership, direct shell, Apply, import, restore and background tasks require exclusive access to the canonical workspace.
Ordinary interactive requests can run together, but not during an exclusive operation.
Sidebar display selection needs no exclusive access.
These gates serialize extension-owned conflicting workflows in this window, not other windows or external processes.

Saved-session discovery reads bounded metadata for up to 100 sessions in the same workspace from the selected session's directory or Primary's directory.
Live entries remain selectable outside that subset.
A stale picker or failed discovery cannot authorize a destination.
Opening a saved session requires verification of its header, identity, canonical path, writer reservation, workspace, trust and launch policy before startup.

An RPC switch requires a matching saved ID and unchanged file and header before dispatch.
It retains exclusive access through verification of the active session.
A verified cancellation keeps that runtime's current session; a thrown RPC result or failed authoritative refresh disconnects its originating client because the destination can already be active.
Neither outcome automatically repeats switching or sends a model request.

- Controls reject busy sessions, queued instructions, active extension dialogs, untrusted/virtual workspaces, stale client generations, changed session/leaf identity, and canonical workspace mismatches.
  Approval callbacks revalidate the origin after asynchronous UI.
- Cold configuration operations can hold the same guard without starting Pi.
- Before startup, recheck trust, disposal, launch policy and canonical working directory after asynchronous preparation.

The packaged control command is not a model tool or a bridge mutation endpoint.

- Dispatch requires exactly one expected extension command with canonical packaged-path metadata, plus bridge and policy markers.
- A separate read-only policy handles reserved control input if dispatch cannot find the command.
  This prevents a discovery/dispatch race from converting control JSON into an ordinary model prompt.

Missing policy ownership, partial reload, unexpected model activity, timeout, disconnect, or failed strict refresh causes disconnect without automatic retry, rollback, or replay.
A failed UI refresh does not prove that a branch mutation failed.
Keep source sessions and inspect actual history before recovery.

- Verify that Pi handled the control without extension errors and that the expected commands and runtime state are still active.
- Navigation requires a matching cancellation result and verification of the expected leaf.
- Do not reuse the old extension context after reload.
- The host does not edit JSONL parent IDs.

Reload retains the launch-time executable/options and project-approval decision.
A changed launch decision requires a separate explicit restart confirmation.
Restart directly opens the captured persistent session; it does not fall back to a fresh session.
A restart failure can leave Pi disconnected and does not restore old configuration bytes.
Tree retrieval is limited to 2,000 entries and 100 levels.
Drafts are limited to 50,000 characters; tree items do not retain image payloads.
Navigation does not undo filesystem, Git, shell, service, or external effects.
Unsummarized navigation alone is not durable across restart in the checked Pi version.

Terminal handoff stops the foreground RPC writer before constructing the terminal.
It transfers the canonical gate without an unlock/relock gap and holds it until explicit ownership return.

- The same packaged bridge, read-only policy, launch overrides and explicit project-resource approval flag are supplied as argument arrays and environment, never shell text.
- Before stopping Pi or launching the terminal, the extension saves a bounded ownership record with the canonical root and session identity, without credentials.
  - The block survives reload.
  - Invalid records fail closed; explicit clearing does not resume an unverifiable session.
  - Normal ownership requires confirmed same-session startup and successful record removal.
- Pi assigns an unsaved session path before writing a header; its temporary ID is not durable.
  These empty sessions use the captured launch cwd and assigned path, while saved sessions must also match the persisted ID and header cwd.
- Storage failures prevent launch or stop a new writer and retain recovery ownership.
- Stop cleanup warnings require an inspection confirmation before launching another writer.
  Cancellation after uncertain cleanup or terminal-construction failure leaves ownership held for recovery.
- Terminal closure does not establish descendant termination.
  Returning ownership requires explicit confirmation, trust/root/current-policy revalidation and same-session startup.
- Drafts and ordinary attachments are not transmitted by handoff.
- Foreground terminal credentials do not become background-agent credentials.

## Temporary Editor Annotations

`vscode_annotate` adds temporary whole-line highlights, hovers and read-only comments.
`pi.annotations.initialState` affects only new or replaced annotations.
VS Code can open the Comments panel or change the layout or scroll position when annotations expand, change or disappear.
The extension does not write files, open tabs, change focus or selection, scroll the editor itself or override VS Code comments settings.
A visible editor does not guarantee visible comments; VS Code settings can hide them.

`vscode_annotate` accepts inclusive one-based whole-line ranges for one already-open regular text document inside the trusted workspace matching the foreground Pi working directory.
Dirty buffers and inactive tabs are supported.
Both admission and final validation require a current text/diff tab; cached documents left after tab closure are not eligible.
Workspace-root aliases are validated against their canonical root; nested symlinks, hard-linked leaves, outside-root paths, ambiguous open aliases and non-file resources are rejected.
Replacement requires exact current lines after line-ending normalization and unchanged buffer version, file identity, workspace binding, trust and origin.
Edits or clearing annotations during validation invalidate pending work.
External filesystem changes are not globally atomic with these checks.

An ordinary bridge token alone does not authorize annotations.
Only the Primary Sidebar RPC client receives a separate random `PI_VSCODE_ANNOTATION_TOKEN` in its launch environment.
Auxiliary Sidebar and editor launches remove that credential, and their runtime host rejects annotation-origin and annotation requests.
The terminal environment collection never receives that credential, terminal handoff explicitly removes it, and background launches remove inherited values.
Authorization requires the live Primary client, session and canonical working directory.
Clear, session or resource changes and client replacement invalidate prior authorization.
Cancelled, disconnected or expired work cannot restore cleared annotations.
A read-only question may annotate, but control transitions reject new annotations.

These credentials isolate ordinary terminal/background bridge callers, not trusted code running inside the foreground Pi process.
Pi extensions and foreground subprocesses can access their process environment; this is not a sandbox against credential theft.
Credentials and opaque origins are excluded from the model-visible tool schema/results, logs, VS Code storage and terminal handoff.
Origin/transport failures produce sanitized tool errors, without automatic retry.

The packaged read-only gate permits exactly `vscode_annotate` as an additional editor-only operation.
File mutation, shell execution and unrelated extension tools remain blocked.
Hovers and comments display literal untrusted text, without executable commands, HTML or automatic links.
Treat Pi annotations as explanations, not verified diagnostics.
Threads have no reply or edit actions.
Limits are 20 annotations per call, 200 lines / 10,000 expected-text characters / 1,000 message characters each, and 100 retained annotations across 20 documents.
Invalid replacements are atomic and keep earlier annotations; no silent range clamping or retention eviction occurs.

Annotation state is memory-only.
Editing the text, closing the document or closing its last text or diff tab clears that document's annotations.
Saving without an edit does not.
Manual clear, session/branch changes, resource reload, client replacement, disconnect, terminal handoff and disposal clear all annotations and invalidate pending work.
Hiding the Sidebar does not clear annotations.
No Problems entries, new persistence, provider request, or source comment is added by the Clear Annotations command.
Tool inputs, including expected text and explanations, remain subject to ordinary Pi/provider history retention; clearing editor annotations does not erase that history.

## Change Safety

Deleting a conversation requires modal confirmation and moves its persistent session file to Trash before starting a replacement session.
If and only if the active file provider reports Trash as unsupported, the extension keeps the conversation and offers permanent deletion behind a second modal confirmation that remains bound to the original session even if Pi starts a replacement.
If recovery starts a replacement session, the old transcript must not appear in it.
The primary notice does not include the session path; an explicit **Show Output** action opens safe technical records in **Output → Pi**.
Ordinary permission or I/O failures never fall through to permanent deletion.
Focused editor edits enter the persistent Pi Chat session as edit proposals.
During generation, the extension controls the read-only policy and blocks tools outside its allowlist.
Apply remains disabled until the user opens Preview for the current hunk selection.
Selection changes invalidate Preview.
Apply requires valid hunks from the captured text and a current document version immediately before the edit.
Unselected hunks are not applied.

Every ordinary foreground request starts conservative checkpoint capture because default Pi and extension-contributed tools may mutate state.
Any tool start makes automatic retry unsafe, including a tool not known to Pi.
Checkpoint capture completes before submitting the foreground prompt; late tool-start notifications never establish the before-image.
Coverage requires pre-captured existing regular text and an unambiguous supported edit/write announcement whose expected result matches final disk text.
This is conservative coverage, not proof of every external writer's identity.
Dirty buffers, unsupported files, creations/deletions and ambiguous attribution are excluded.
Shell/custom-tool requests and process exits without settlement are non-restorable.
Capture is bounded to 10,000 entries / 20 MiB.
A checkpoint worker reads only the leased workspace and receives no prompt, model credentials or editor buffer text from the host.
The host excludes files affected by editor changes observed during capture and commits only a complete snapshot.
After asynchronous preparation, the host rechecks trust, workspace identity, client generation, session, and cancellation before it sends the prompt.
Stop before dispatch cancels preparation without sending a prompt or aborting the idle Pi client.
Failed capture discards partial results without bypassing protection or replaying the prompt.
Keep the workspace lease through settlement and verify ownership, dirty buffers and concurrent changes before publishing results.
Only changes that still match are eligible for inline Revert.
Stale changes remain available for inspection.
The host checks the selected file before showing a revert confirmation and again before writing; external files can still change between checks.
History is memory-only, capped at 20 requests, 2 MiB per file side and 20 MiB retained before/after bytes; unresolved restore failures retain recovery data and may prevent new history from being retained.

Admitting another Sidebar or editor session enables stricter checkpoint checks for all conversations.
Overlapping agent leases invalidate current request attribution, including overlap detected before capture begins.
Later workspace operations admitted under another owner invalidate historical restoration and previews, even if disk contents still match.
Invalidation blocks restoration without deleting retained failed-restore snapshots.

Restore preflights all selected paths/content/dirty buffers and later checkpoint dependencies, then rechecks each write.
Proposal/import/restore and active Pi work in the same canonical directory share an operation gate.
Successful and partial restore attempts invalidate dependent previews.
This gate cannot serialize another VS Code window or an external process.
No operation promises filesystem-wide atomicity or rolls back arbitrary shell/service effects.
Checkpoints never rewind the transcript or index; Source Control review and backups remain required.

## Webview Safety

The Pi conversation webview keeps scripts nonce-only and does not allow eval.
`default-src` remains `none`.
Stylesheets and fonts must be bundled locally and loaded through VS Code resource URIs.
Transcript images require `img-src data:`.
Inline styles are permitted because KaTeX layout attributes and Mermaid SVG styles require them.
This exception does not permit message-supplied HTML or CSS.
Network connections, external images, frames, and object loads remain blocked.
The Extension Host validates supported MIME, canonical Base64, decoded size, image header, and dimensions before delivery.
The webview independently validates bounded image payloads and treats attachment values as data, never HTML.
Another conversation can evict images from the shared renderer cache.
On selection, only referenced images still in that conversation's validated host cache may be resent.
Raw Markdown HTML is escaped by the host parser.
Link targets permit only HTTP, HTTPS, and mailto schemes without whitespace or control characters.
Markdown images produce only their alt text.
Browser DOMPurify sanitization is a second boundary before message HTML insertion, retaining the MathML needed for accessible math but removing active elements and event handlers.
Streamed updates require the same Markdown rendering and browser sanitization as full snapshots.
They may update only the current assistant response in the matching transcript revision and Sidebar conversation.
A missing update requests an in-memory snapshot under the existing view binding, not a Pi history fetch or request replay.

KaTeX uses `trust: false`, strict errors, 4,000 source characters per formula, 50 formulas per message, 200 macro expansions, and a 10em size limit.
Resource-loading and HTML extension commands fall back to source.
Mermaid accepts only bounded flowcharts and sequence diagrams with complete fences.
Only the host can select the diagram script.
Before parsing, the renderer rejects configuration directives, front matter, user CSS, HTML, image shapes, external URL syntax and callbacks.
Mermaid 13 renders SVG text without the optional HTML labels plugin.
Mermaid strict mode and a second SVG sanitization pass remove links, images, foreign objects, animation elements, event handlers, and non-fragment URL references.
No diagram binding callbacks run.
Source remains available when parsing, layout, limits, or sanitization prevent a preview.

Diagram work and caches are bounded.
Late results cannot update changed content, detached elements or disposed views.
Source/edge/expansion limits bound work; there is no hard preemption of synchronous renderer computation.
Generated HTML and SVG do not replace Markdown in RPC or stored history.
All renderer assets and third-party license texts ship in the VSIX; no CDN is used.
User, model, tool, attachment, and persisted text cannot inject raw scripts or HTML.

## Settings Page

**Pi: Extension Settings** opens native VS Code Settings without starting Pi or reading native Pi files.
VS Code owns configuration targets, validation and save-on-edit.
Do not rely on the former custom form's input limits or save checks.
Native Settings editability is not a security boundary.
In particular, do not assume that `pi.approveProjectResources` is disabled in native Settings in an untrusted window.
Host trust, file-workspace, launch-policy, and project-resource checks remain independent of configuration editing and reject untrusted process launches and resource activation.

**Pi: Pi Configuration** edits saved Global Pi or Project Pi files, not VS Code settings.
Provider and model IDs are manual inputs, not verified catalog entries.
Setting an override or changing a field creates a local draft.
**Discard changes** removes only the draft.
**Remove global override** or **Remove project override** removes the saved value for that scope instead of copying the inherited value.
Neither saved nor draft values establish the active session's configuration.
**Reload saved values** preserves unrelated drafts and does not reload Pi resources.
Opening, reading, refreshing or switching scopes does not create files, discover models, start Pi or change a running session.
Extension activation still initializes the bridge and removes legacy bridge copies.

The webview cannot write VS Code settings or choose filesystem paths, JSON member paths, commands or complete native objects.
The host validates the request, scope, revision, key, type and value against the allowed settings and MCP metadata.
Requests are limited to 32 KiB and validated responses to 512 KiB to accommodate inherited values.

Each native save is bound to its submitted scope.
Revision checks and file snapshots reject known stale writes, including changed inheritance sources.
These checks are not atomic against other windows or external file writers.
Conflicting drafts require an explicit row reload; a page refresh does not authorize a stale draft against a new revision.
Native drafts remain separate by scope and key and survive failed saves and scope changes; native saves are never automatic.
Requests rejected because the host queue is full write nothing.
While the panel is hidden, only bounded, validated common-setting drafts can be recovered from webview state, not complete snapshots, MCP data or authentication fields.
Closing the panel discards drafts.
Restart feedback can survive hiding the panel, but recovery never stores restart authority or repeats the action.
Workspace, approval or agent-directory changes invalidate configuration snapshots.
Reject stale results after a new load or panel disposal.

The panel permits only bundled scripts and styles, with `default-src 'none'`, nonce-only scripts and no inline styles.
It allows no network connections, images, fonts, frames or objects.
Configuration values must be displayed as text, never HTML.
Only fixed host commands can open Settings or show `pi.approveProjectResources`.
Reviewing project approval requires a current panel and native-file access.
It does not change approval, trust or runtime state.

**Restart Pi…** requires single-use authority bound to the current panel, runtime, workspace and launch policy.
It requires the usual confirmation and checks for trust, canonical workspace, session identity, ownership, pending work, dialogs and cleanup.
A cancelled or failed restart keeps saved files and drafts.
After failure, the runtime state is uncertain.
Even after a completed restart, resumed-session values and VS Code launch overrides can take precedence.
Saving, removing an override or reloading saved values never restarts Pi.
Closing the panel invalidates unused authority.
A native file operation or confirmed restart already accepted by the host can finish after the panel closes.

## Native Pi Configuration

Pi Configuration permits inline common-setting and safe MCP metadata edits, not arbitrary native file editing.
Server creation, transport editing, credentials, authentication, diagnostics, and advanced editing remain in existing explicit native management interfaces.
Command Palette native management remains available.
Native controls require a trusted, file-backed workspace even for Global Pi.
Passive opening or reading starts no Pi process, server, credential command, authentication flow or connection and creates no files.
Global Pi uses the Extension Host's `~/.pi/agent` or `PI_CODING_AGENT_DIR`; Project Pi uses the current launch workspace's `.pi` (the existing first workspace folder behavior, not multi-root selection).
Remote windows use remote host paths.
Unapproved Project overrides and MCP entries are inactive; editing does not activate them.
Inherited Global values are not marked inactive.
Management code never reads `auth.json` or `mcp-auth.json`.
The browser receives only validated allowlisted common-setting values, safe MCP metadata, opaque revision tokens, and a host-owned restart action token.
Invalid existing common-setting values produce fixed diagnostics without the raw value.
MCP projections contain validated names, transport type, source, enabled/exposure metadata and unknown connection state, not URLs, commands, arguments, environment/header values, OAuth fields or raw errors.
Raw file text, unlisted settings, and MCP transport/authentication fields remain host-only and do not enter browser messages, persisted browser state, or logs.
Full native file snapshots remain host-only and memory-only.
MCP enabled/exposure saves and resets affect only the selected native scope; project metadata overrides preserve inherited transport and credentials.

Open missing files unrelated to native configuration do not block these controls.
Open editor documents for missing configuration targets, dangling aliases, changed alias bindings, dirty/version-changed target buffers and non-ENOENT path errors still fail closed.
Missing target-name variants are also blocked on Windows and macOS.

Common file controls accept at most 128 KiB of regular single-link UTF-8 strict JSON with bounded nesting.
Before writing, verify trust, canonical ancestors, file identity, writable mode and clean editor buffers.
Each edit must still match the captured workspace, agent directory, scope, approval, environment and file revisions, including inheritance sources.
The shared canonical workspace gate and canonical target-file gate serialize extension-owned work.
Reset removes only the selected override; unknown keys and unrelated member bytes remain unchanged.
Only an explicit override save can create the needed configuration file and missing Pi directories under the captured canonical ancestor.
Reading, drafting, discarding or resetting an absent override creates nothing.
Saving one file does not create the other.
An external process or another window can still race checks, and an I/O failure can leave a partial write or newly created file.
No compensating write restores stale full-file content.
The explicit advanced native editor opens an existing `settings.json` or `mcp.json` after a warning and uses normal VS Code Save/backups, not the bounded common-control path.
An absent file requires a common-control override save first.

Saving or resetting a form row does not apply runtime settings, approve a project, load executable resources, install a package, reload or restart a runtime, or connect an MCP server.
Apply is separate, explicit and idle-only.
Resource reload can execute configured resources and connect servers under existing trust; startup model preferences still need controlled restart.
Background agents remain unchanged.
Saved-file/apply-failed state is reported without rolling back files.
Runtime queue/compaction/retry setters also request Global Pi persistence; RPC acknowledgment is not verified disk durability.

The explicit `pi mcp list --json` diagnostic requires approval for all enabled file-configured servers, local server/credential-command execution and networks.
It uses shell-free argument arrays without credentials, a 30-second deadline, cancellation, combined 128 KiB output limit and bounded cleanup.
Only allowlisted diagnostic metadata is retained in memory; raw transport/error/stderr output is discarded.
It is separate from current-session evidence.
Pi CLI saved project trust differs from the VS Code approval switch: diagnostics are blocked if project MCP configuration exists without project-resource approval; the CLI may still skip project entries not trusted in native Pi.
Native trust is never changed by management.

Interactive MCP auth remains in the controlled Pi terminal and requires verified built-in command ownership before guidance.
No command or credentials are injected into terminal input.
Pi owns browser/remote redirects, tokens, logout and cancellation; returning from the terminal is not auth success evidence.
Third-party command output is never treated as native connection state.
See [Native configuration contract](native-configuration.md) for upstream API gates and remaining acceptance items.

## Operational Logging

Sidebar sessions, editor sessions and inline completion share one host-local **Output → Pi** log.
Warnings can be recorded even with the Sidebar closed.
Logging does not start Pi, retry work, change operation ownership or open a panel.
Choose **Show Output** to inspect the log without moving editor focus.
Cleanup uncertainty, delivery uncertainty and instructions not to repeat completed commands remain in the Sidebar.

Records use typed allowlisted metadata: fixed operation/result/category names, validated filesystem codes, exit codes/signals, bounded counts/durations, flags, host-generated operation IDs and client generations.
Activation adds extension/VS Code versions, platform and local/remote host category, not remote names.
Unknown errors use `unknown`; error messages, causes and stacks are not copied.
Oversized-frame diagnostics must not disclose the frame, raw error or path.
Prompts, responses, thinking, code, tool/shell/terminal/queue text, attachments/images, session paths/titles, credentials, auth redirects, MCP transport fields and annotation origins/tokens are excluded at all levels.
Stdout, stderr and malformed frames are never copied to Output.

VS Code supplies timestamps, severity, log-level filtering and file retention.
Info records operation boundaries/results; Warn/Error records abnormal outcomes; Debug/Trace can expose safe command timing and discarded/cancelled work, not raw content.
Use VS Code's built-in log-level controls; this extension adds no logging setting, telemetry, upload or workspace log file.
Application-generated records are capped at 8,000 characters, marked if truncated, and exclude terminal/control/bidirectional formatting characters.
Repeated protocol and runtime warnings are limited to one detailed record per code and client generation every five seconds.
The log reports suppressed totals.
Suppression tracks at most 32 generations and never hides final outcomes or conversation warnings.
No unbounded application log buffer is retained.

VS Code log files can outlive the current window.
Review log files before sharing; allowlisting is not a guarantee that every future diagnostic is safe.
This extension does not provide secure erasure of VS Code-managed logs or backups.

## Data Bounds

Text attachments are limited per item and in aggregate.
Image attachments are limited by count, MIME type, canonical Base64 encoding, decoded byte size, a 16,777,216 decoded-pixel ceiling, and active-model capability.
Clipboard images are validated in both the webview and Extension Host, and SVG payloads are rejected.
Routine transcript updates contain bounded image metadata, not image bytes.
Image payloads are not saved in VS Code workspace state.
Each host and webview cache is limited to 100 images and 25 MiB, with at most 5 MiB per image.
History image processing is limited to the retained window and 25 MiB of estimated decoded data per synchronization.
Missing, rejected or evicted images can appear as unavailable instead of triggering unbounded recovery.
RPC JSON lines, bridge requests and responses, editor selections, diagnostics, tool output, persisted messages, completion context, change snapshots, and background-task output are bounded.
Persistent Pi RPC lines and unterminated fragments are limited to 64 MiB of decoded UTF-8, excluding LF but including an optional trailing CR.
A fatal decoding error stops further input, commands and dialog replies, including during cleanup.
Bridge frames are limited to 1 MiB and one-shot Pi output to 5 MiB.

## Transcript and Status Behavior

Provider thinking is for display only.
Do not expose opaque signatures from thinking, text or tool calls in Sidebar state, HTML or VS Code workspace storage.
Discard text from redacted blocks.
Display visible thinking as plain text without terminal controls or bidirectional overrides.

Thinking shares the 100-message / 250,000-character retained transcript budget.
Streams and history have block limits, and omissions must be marked.
Do not display incomplete messages from another session or accept stale history.
Thinking never enters answer text extraction, prompt construction, or edit-proposal parsing.
Pi can retain thinking in its own session files under its normal data policy; the extension restores it from Pi rather than its workspace cache.
Disclosure state is local to the current panel.

Attachments belong only to the submitted turn.
Acceptance consumes only its captured, unpinned attachments, not new ones added during startup.
Rejected or cancelled submissions keep attachments, and retry uses the original snapshot.

The panel retains at most 30 tool calls, with up to 8,000 characters each for input and output within the shared transcript budget.
At a history window boundary, a response and its retained tool calls move to the earlier window together.
If one source entry exceeds a complete window, the answer has priority; omitted tool details cannot be recovered separately through Earlier.
Tool payloads are not saved in VS Code workspace storage.
Pi session history has its own retention.
**Stop** must remain available for cancellable foreground work.
Operational notices use safe summaries and an explicit **Show Output** action.
Raw runtime diagnostics and paths do not enter the notice or Output.
Queued-instruction uncertainty takes precedence over nested warnings so the UI never encourages a blind resend.

## Pi Extension Status and Text Widgets

Pi extension status and text widgets are memory-only.
Their keys are not verified extension identities.
Extension text cannot set host connection, permission, pending-delivery or Stop state, or replace host warnings.

Each client/session generation has separate limits for status and widget counts, key and line lengths, and a shared 32,000-code-unit retention limit.
Invalid or oversized updates must not replace existing entries or displace host controls.
Display keys and values as plain text without terminal escape sequences, control characters or bidirectional overrides.
Never interpret them as HTML, Markdown, links or executable components.

Clear status and widgets before session changes, branching or resource reload, and on client replacement, failed startup, stop, disconnect or disposal.
Only new events from the current client may repopulate cleared state.
Reopening a panel during the same runtime can show its current in-memory state.

## Workflow Snapshots

Git review uses fixed argument vectors, no shell, no external diff/textconv, no optional index writes, bounded output, and cancellation deadlines.
Staged capture compares HEAD/index; unstaged capture compares index/worktree including non-ignored untracked files; complete working-tree capture compares HEAD/final files; branch capture compares the selected merge-base/HEAD trees.
Bases are chosen from at most 200 enumerated local/remote refs, never arbitrary revision arguments.
No fetch occurs.
Capture permits 100 reviewed files, 100 KB per side, 400 KB retained text, 200 KB diff and 45 seconds; excluded files remain marked not reviewed.
Worktree snapshots require canonical containment, unchanged ancestors and a bounded regular single-link file.
The path and open file must still identify the same file after reading.
Reject observed parent swaps even if a renamed parent is restored.
On POSIX, avoid blocking on a substituted FIFO.
These are snapshot consistency guards, not filesystem-wide atomicity against external processes.
Repository identity, HEAD and index entries are revalidated for mutable scopes, along with changed/untracked names and retained contents for worktree scopes.
Branch review revalidates selected base OID, merge-base and HEAD, independent of dirty index/worktree state.
Unstaged renames are shown as deleted/added paths rather than inferred rename matches.
Findings are checked against captured text and cannot invent paths or ranges.
Up to eight reviews are memory-only, replaced per repository/scope.
Problems point to immutable before/after documents, explicitly labelled captured scope/time, not live worktree diagnostics.
Native Problems clicks can reopen historical captured text without a fresh Git check; explicit finding navigation, Ask and Fix always revalidate repository/session/snapshot identity.
Stale detection clears that review.
A fix requires an after-image matching the current writable document inside the selected workspace, rejects nested symlinks, and revalidates on Preview and Apply.
Use the selected folder's URI so an open buffer under a workspace alias cannot bypass version checks.
A buffer change during writable checks invalidates the fix.
Before-images and diverged worktrees are ask-only.
No snapshot persistence is added; approved Pi requests retain the ordinary provider/history behavior.
Source snapshots are sent only after confirmation; existing Pi history and later tool reads remain separate context.
Git read paths disable hooks, fsmonitor, external diff and textconv; result capture disables configured clean/smudge/process filters, and inherited `GIT_*` overrides are removed.
Non-UTF-8 path records reject capture.
Unsafe paths and binary/symlink/submodule files are excluded rather than interpreted as model-selected filesystem targets.
Task import also excludes executable-bit changes/additions instead of silently losing mode changes.

Isolated-task metadata records the exact detached base and originating repository identity.
Import revalidates task inactivity, source revision, destination identity, clean affected buffers and base-or-already-imported content before writes.
Legacy or interrupted tasks with unverifiable inactivity cannot import.
PID reuse fails closed.
Import never stages, resets, changes branches, or deletes the source worktree; partial I/O failures report exact applied/skipped/failed paths for recovery.
Explicit worktree removal is destructive and separately confirmed.
Missing or unowned cleanup paths fail closed.

## Semantic Context and Diagnostic Repair

Semantic actions require a trusted file-backed workspace before invoking language providers.
Provider commands can activate third-party language extensions; read-only means no requested mutation, not a sandbox for provider code.
Reject malformed, cross-workspace and symlink targets.
Language-provider results are limited to 50 with a shared five-second deadline.
Cancellation/timeout discards late results but cannot stop an extension's internal provider work.
The authenticated foreground-only `vscode_code_context` bridge returns only metadata (zero-based ranges, one-based source input); 1 MiB bridge frames and the Pi tool's 50 KB/2,000-line output truncation still apply.
Manual attachments can include 20 excerpts of 4,000 characters each, under existing item/aggregate bounds; they use ordinary inspect/redact/pin/explicit-send behavior, and require reattachment rather than single-file refresh.

Workspace diagnostic repair selects up to 100 errors/warnings across 20 regular files in one canonical workspace matching Pi's working directory.
Snapshots include exact dirty-buffer content/version, with 100,000 characters per file and 400,000 serialized characters per request/response.
Inspection and modal transmission confirmation precede a read-only Pi request.
Strict JSON replacements can target only captured paths; unknown/duplicate paths, operations, binary content and oversized responses are rejected.
No files are created, renamed or deleted.

Capture the contents and versions of already-dirty buffers before asynchronous checks.
Other documents must match a verified disk snapshot before inspection or transmission, even if they become dirty while opening.
The same containment, identity and file-type checks apply as for worktree snapshots.
Disk reads are limited to 400,003 bytes; the 100,000-character text limit still applies.
Compare decoded text using the configured encoding, accounting for byte order marks and VS Code line-ending normalization.
A recognized label does not guarantee identical codec tables: unsupported codecs, malformed bytes, decoder/editor mapping differences (such as some Big5-HKSCS extensions or ISO-8859-1 control bytes), and changed text still fail closed.
VS Code may itself load a raced path, but unmatched text is not retained in the workflow snapshot or sent to Pi.
These checks do not provide filesystem-wide atomicity against external processes.

Semantic lookup, excerpts and diagnostic repair support workspace-root symlinks or junctions only while the selected folder URI still maps to the same canonical root.
Recheck the root after asynchronous document and writable checks.
File and directory symlinks below that root remain excluded.

Preview each selected file.
The workspace path must still resolve to the captured canonical root at Preview and Apply.
Apply requires exclusive access and checks all target paths, contents, versions and writable states.
Recheck all versions after asynchronous validation and before applying the changes together.
A false apply result is an error, never a compensating write.
Native Undo and Source Control are recovery tools.
External processes and other windows can still race validation.
Post-Apply observations last one second: diagnostics are reported disappeared, still present or not revalidated; no event is not proof of a fix, and disappearance never means tests passed.
Proposals, observations and findings are not persistent.

## Composer File Completion

Completion runs locally in the workspace Extension Host and does not call Pi.
Only the trusted file-backed workspace whose canonical root matches the active working directory is searched.
A workspace-root URI alias is supported; nested links, traversal, non-file schemes, hard-linked leaves and outside-root results are rejected.
Discovery uses enabled boolean `files.exclude` and `search.exclude` patterns and fixed generated-directory exclusions.
It does not interpret `.gitignore` or conditional exclusion objects.
Add sensitive paths to the supported exclusions; filenames can otherwise appear locally before capture.
Queries and results are not logged or persisted.

Discovery is limited to 2,000 paths, 30 candidates and two seconds.
Queries permit 256 characters and paths 1,024 characters.
A candidate is single-use and expires after 30 seconds.
Changing the draft, cursor, selection, composition or session invalidates old results.
Capture blocks editing and Send for up to five seconds.
Late results cannot replace a newer draft.

Tab path insertion checks the candidate path but does not open the document or read its contents.
For `@` attachments, verify the canonical path, ancestors and file identity before and after opening the document.
Clean text must match the bounded disk snapshot under the configured encoding.
An already-dirty buffer must retain its captured version throughout validation.
Binary, oversized, stale or replaced files fail without changing the token or attachment list.
Successful capture uses the existing attachment pipeline, including text limits, sensitive-name warnings, inspection, redaction and pins.
The matched token is removed only after capture succeeds.
Captured text reaches Pi only through an explicit ordinary submission.
These checks are not filesystem-wide atomicity against external processes.
No shell quoting contract is added; `!` and `!!` drafts do not complete.

## Sidebar Slash Commands

The host owns a fixed catalog of Sidebar shortcuts and their action routes.
Typing `/` and completing a suggestion do not start Pi or submit a request.
Disconnected suggestions contain only local shortcuts, not a retained runtime catalog.
`/settings`, `/extension-settings`, and `/session` open existing configuration or read-only details without starting Pi.
Other local commands connect only after explicit submission through the existing runtime startup path.
Trust, canonical workspace, launch policy, foreground ownership, and project-resource approval remain unchanged.

`/skills` and `/commands` use only Pi's public command catalog.
They do not scan skill files or change approval, settings or permissions.
Discovery and native pickers do not submit a prompt.
`/compact` still runs Pi compaction.
Local shortcut names take precedence over duplicate runtime command names.
Invalid local arguments fail instead of falling through to a model prompt.
The case-insensitive `vscode-pi-*` namespace stays reserved for verified host controls.

`/new` and `/resume` reject attachments and prepared editor actions.
Sidebar navigation need not wait for another conversation's request, queue or dialog.
Other local shortcuts require the originating session's startup, idle, queue and dialog checks.
Recheck the view, client, session, working directory and prepared action after startup or picker interaction.

Inserting a resource command is not submission.
Navigation, insertion and clearing stay bound to the original conversation, view and draft.
Only the accepted text and revision may be cleared.
Cancellation, rejection and late results must not clear newer input.
Display command names, descriptions and resource labels as text, never HTML.

## Context and Test Evidence

Attachment inspection shows exactly the queued snapshots, not all provider context.
**Ask About Selection** captures the selected text and range before focus changes.
It stages a removable in-memory reference without sending a prompt, replacing the session or clearing the draft.
Capturing the same range again replaces its snapshot.
Opening the Sidebar can still start Pi through the existing startup flow.
Sensitive-content and truncation warnings can appear together when the Sidebar opens.
Only an explicit ordinary composer submission sends the references, using existing session permissions and queue checks.
Ask About Selection alone prepares ordinary composer references, not a separate read-only editor request.
Other selection actions prepare a read-only request bound to the exact references, session and source.
The browser receives only an opaque request ID, display labels and input requirements.
Only the designated reference can be replaced.
Send must match the current action; stale or missing authorization cannot fall back to ordinary dispatch.
Required references must fit in full because truncated text cannot authorize a full-range proposal.
Changing the target or session invalidates the action.
Check the source version before generation and recheck pending actions after preparation or background approval.
Cancellation retains references and text but removes the prepared read-only intent, so a later ordinary Send uses ordinary composer permissions.
Prepared actions cannot enter ordinary queues, direct shell, slash commands, background submission, or the Sessions new-session route.
Accepted sends consume only their captured unpinned references and composer revision; editor callbacks cannot be retried automatically.
Preview actions retain the read-only policy and all existing Preview/Apply, stale-content, writable-document, and canonical-operation checks.
Pins are bounded in-memory text, expire with session/reload, and never refresh silently.
Redaction creates a new revision; accepted sends remove only the consumed unpinned IDs.
Filename/secret warnings and log redaction are best-effort, not guaranteed detection.
Attachment editing uses a normal untitled editor that VS Code may back up for hot exit; close/discard it after use.
Debug/test redaction uses password-masked literal replacement and fresh read-only inspection instead of an untitled copy.
This extension does not persist raw debug snapshots/checkpoint text; normal user-approved provider transmission and Pi history have their usual retention.

Test commands are user-supplied executable/argument vectors, not model output or shell expressions.
Each run displays the working directory and requires explicit trust/approval; it executes workspace code with the user's privileges and may have side effects.
Runs are capped at 60 seconds and 256 KiB of output.
Timeout or cancellation attempts to stop owned processes, but escaped and Windows descendants may continue.
Open pipes can leave cleanup unverified.
Each observed run is bound to the selected clean source version and disk contents, checked before and after execution and before proposing a repair.
A mismatch requires fresh evidence; external writers can still race checks.
Existing logs are explicitly selected bounded UTF-8 files (100,000 bytes), preserving multiline content without creating another hot-exit-backed editor.
Test output is inspected/redacted before a read-only repair request.
Preview is separate from Apply.
Apply requires explicit save/rerun approval and revalidates the captured workspace root, session, trust and source version after that approval, before changing the buffer.
Cancellation or rejected aliases perform no edit or save, so a later ordinary Save cannot persist an aborted repair.
No compensating write or rollback overwrites concurrent user edits.
An approved save failure still retains the edit for user recovery and prevents reruns.
There are at most two repair attempts.
Only observed process results count as test evidence; supplied logs and background model summaries are labelled accordingly.

## In-Flight Instructions

Only ordinary composer requests own the active session queue.
Callback-owned editor, review, repair and debug requests cannot accept continuations.
While queueable, the Steer button and Enter send steering messages after current tool calls.
Follow-up is keyboard-only: Alt+Enter on macOS and Linux clients, or Ctrl+Q on Windows clients, including when connected to WSL or another remote workspace.
Either path starts immediately while Pi is idle.
Slash commands are not queued.

Queued instructions capture text context and up to five validated images of 5 MiB each before acceptance.
The selected model must support images.
Pi acknowledges queue state by text only.
The host therefore keeps attachment ownership in memory, limited to 30 MiB across pending and recovered snapshots.
Older recovered entries can be evicted.
Pending summaries contain only an instruction ID, queue kind, up to 1,000 display characters and an attachment indicator.
Image bytes and recovery callbacks stay out of public state, queue inspection, diagnostics and workspace persistence.
Acceptance consumes only the captured unpinned attachment IDs, leaving attachments added during acceptance in the next draft.

Queue removal is not delivery evidence.
Only the matching user-message start confirms delivery.
Identical instructions remain distinct.
Recover undelivered instructions and attachments on prompt failure, but never recover or replay a delivered instruction.
If settlement or process exit leaves delivery unconfirmed, treat the draft as uncertain.

Queue state remains bounded to 10 messages / 50,000 characters.
Pi's `steeringMode` and `followUpMode` control one-at-a-time versus grouped delivery and are not overridden.
`agent_settled`, not a model-turn end, closes the request/checkpoint.
Cancellation clears pending instructions before abort.
Verified clearing preserves text and attachment snapshots in the recovery picker; unsupported commands, missing queue-state acknowledgement, inconsistent ordering or ambiguous delivery stop/disconnect Pi and mark retained drafts uncertain.
A malformed acknowledgement after an authoritative user start disconnects safely but does not make that delivered instruction replayable.
Recovery is explicit and never replays automatically.
Attachment recovery data is memory-only and does not survive an Extension Host reload.
Review history before resending an uncertain draft.
Draft insertion and accepted-send clearing check the composer revision, and attachment restoration fails atomically if newer draft attachments have consumed its limits.

## Composer Draft Recovery and History Navigation

Text draft retention is off until the user accepts a workspace-specific non-secret storage notice.
VS Code workspace storage keeps opted-in text separate from transcripts and outside Settings Sync.
Primary, auxiliary Sidebar and editor composers share consent and aggregate limits, even for sessions with memory-only transcripts.
**Disable and discard all** applies across those views, cancels pending consent and clears retained records.
Allowlisted records contain only a hashed session-file owner (or the separate Sessions composer), text and an update timestamp.
Limits are 50,000 characters per draft, 20 records, 250,000 aggregate characters and seven-day recovery expiry.
Cleanup runs on the next activation/access; an offline workspace cannot perform scheduled deletion.
VS Code manages storage placement and backups.
On checked Linux desktop versions 1.106.0 and 1.142.0, the active envelope resides under the disposable client profile's `User/workspaceStorage/<workspace-id>/state.vscdb`, in the `ItemTable` row for `narumi.narumi-pi`.
With the checked VS Code Server web clients, it resides in the client browser's workspace IndexedDB `ItemTable` row, not the remote server's active storage rows.
A remote Extension Host does not imply server-side workspaceState retention.
That host still receives and processes draft updates through VS Code's authenticated connection; client-side retention does not mean the text stays off the remote host or its transport.
These updates are not model/provider requests.
These observations cover local desktop and loopback web-remote clients, not Remote SSH/WSL/container or cross-machine deployments.
The approval notice states that other remote layouts remain unverified.
No credential-storage or secure-erasure guarantee is made.

Attachments, pins, image bytes, extension-dialog text and queued-message recovery ledgers do not enter this store.
An accepted submission may clear only the captured draft revision from the same writer.
Even an identical draft saved by another view must survive a late reply.
Writer identities remain in host memory, outside storage and browser messages.
Stale updates must not restore discarded text or clear newer input.
Kept text with uncertain context blocks normal composer submission until the user verifies the session and clears it.
Restore requires an empty unchanged composer and is an insertion only, never a send, queue or shell dispatch.
Discard removes the current record; Disable and discard all removes the owned key.
Storage failures are reported and can leave older persisted bytes; do not rely on recovery as a backup.

History browsing requires idle-session ownership.
Reject stale results after new work, a branch or resource change, or client replacement.
Display windows contain up to 100 messages and 250,000 shared content and thinking characters.
The bounded navigation cache holds neither raw responses nor image payloads.
Public `get_messages` has no pagination; full-response decoding and synchronous JSON parsing can still increase memory use and pause the Extension Host.
History synchronization failures preserve existing session references and files, without automatic new-session fallback or request replay.
Earlier windows do not replace the persisted latest cache.
Omitted long-message portions are labelled and not independently retrievable.
No raw session-file read, private pagination API or model prompt is used for browsing.

Search is local literal case-sensitive matching over current-window rendered answer/shell text, including code/diagram source, but excluding thinking, tool details, images and rendered SVG text.
Search work is bounded to 250,000 text characters, 256 query characters and 1,000 match ranges.

## Debugger Inspection

Only explicit paused `node`/`pwa-node` js-debug capture is enabled.
Capture is valid only for the selected frame and pause.
Continuing, stepping, restarting, changing frames or terminating invalidates it.
Requests are limited to `stackTrace`, `scopes` and one non-expensive local `variables` scope: 20 frames, 50 candidates, 1,000 characters/value, 20,000 total characters and a five-second deadline.
No evaluate, mutation, memory, recursive or lazy-value requests are sent.
Custom description/property generators and automatic getter expansion must be disabled.
Recheck these settings for the debug session's workspace before reading debugger data.
The checked adapter read path can still perform adapter-specific inspection work; this is not a promise of inert evaluation across debugger versions.
Raw launch configuration/environment are excluded, and source excerpts require clean bounded regular files inside the workspace.
Capture and variable selection are local; only a second inspected/redacted snapshot plus an explicit question can reach Pi.
Debug snapshots cannot be pinned.

## Isolated Provider Authentication

Provider sign-in/sign-out is separate from process-free native VS Code Settings and Pi Configuration.
A user command acquires foreground ownership and the canonical workspace operation gate without starting the ordinary agent.
Authentication also serializes the selected canonical Pi store within this Extension Host.
This does not lock another VS Code window; Pi owns cross-process credential-store synchronization.
No credential file is copied, backed up, or restored by VS Code.

The packaged helper supports only Pi 1.3.0, 1.5.2, or 1.10.0, whether the selected runtime is bundled or external.
It runs with disposable working/home/agent/session directories, offline startup, no discovered extensions/MCP/tools/skills/prompts/context/themes, and an OS/runtime/proxy environment allowlist.
Provider credentials, bridge tokens, Node hooks, and ordinary user settings are not inherited into bootstrap.
Built-in provider discovery uses an empty isolated store without reading the selected store, checking credentials or fetching models.

Only explicit host/store/provider approval permits a login/logout request containing the selected store path on stdin.
The helper does not return credentials.
Secret, private text, and complete manual redirect values use dedicated password-masked native input, not the generic RPC input/editor or a webview.
Provider prose and raw errors are discarded.
Browser/device URLs require HTTPS, no credentials/fragment/controls, and explicit native approval.
The complete URL is preserved; Pi owns redirect state/expiry and provider callback behavior.
A cancelled prompt or finished helper invalidates pending native input/browser approval, and late answers cannot be sent to another flow.

The helper limits frames to 16 KiB and total output to 256 KiB, including diagnostics.
It permits at most 100 prompts, 20 browser or device events and 8,192 characters per input.
Startup has a 15-second deadline and the operation a five-minute deadline.
Disposal aborts owned helpers and input listeners.
Cleanup remains bounded with explicit uncertainty, including Windows descendants.
No secret values enter process arguments, browser state, extension storage, transcripts, telemetry, or diagnostic editors.
Complete redirect URIs are private input; only the provider's authorization URL can open in the browser.

Store-change success and credential-changed/catalog-refresh-failed are distinct.
Running model selection and conversation state are not changed; refresh requires explicit Pi restart.
Cancellation, failure, or uncertain completion never starts another login.
Sign-out is store deletion, not provider revocation; environment and model-configuration credentials can remain effective.
Live-provider/remote authorization and provider-specific configuration prompts are not validated; custom extension providers are not loaded by this helper.

## Session Transfer and External Sharing

Local JSONL operations use the isolated helper and public Pi session APIs.
Validate the full v3 file before passing a private staged copy to Pi.
A temporary directory alias must not relax source or destination checks.
Session images require canonical Base64 and decoded byte limits.
Reject unsupported versions, invalid UTF-8, a missing final newline, unknown entries, roles or blocks, and duplicate IDs.
Reject missing, forward or cyclic parents and invalid branch-relative compaction or context-edit references.
Verify the open file and its ancestors, and reject unsafe paths, symbolic or hard links and a mismatched working directory.
Bounds are 32 MiB per file, 8 MiB per line, 50,000 entries, depth 64, 500,000 data nodes/reference steps, and 5 MiB/image with 25 MiB total image data.
These limits bound retained work; they are not filesystem-wide atomicity against external processes.

The read-only session-location query requires foreground ownership, a verified packaged command and a matching response.
It returns bounded location, identity and branch metadata and an entry digest, not the session entries.
It must not reload resources or change the session.
The session directory must already exist; the read-only query does not create it.
Import can start from a new session with an assigned path but no file.
JSONL export and sharing require a readable persisted source and matching digest.

JSONL export covers the active branch, not the Sidebar transcript.
Recheck the origin, canonical paths, branch, entry digest and source bytes before local transfer or approved upload.
A matching leaf alone is insufficient.
Initialization must not append metadata to the source.
HTML retains Pi's full-tree rendering, which can include abandoned branches.
Local export is network-free and exclusively creates a new regular file with private mode; it never replaces an existing name.
Failed writes report a retained partial output instead of deleting or overwriting another writer's data.

Pi may append initialization metadata to the staged import, not the source.
Validate the resulting complete tree and create a separate copy in Pi's active session directory, not the parent of an externally resumed file.
Activation requires exclusive access and current trust, workspace, origin and client checks.
Cancellation, failure or uncertainty retains the source, old session and any created copy without replaying the switch.
Clear session-bound attachments, pins, proposals, streams, retry and checkpoint UI only on verified activation.
Do not replace history with a stale result from an earlier client, session or request.

Sharing requires a separate host action, not a bridge or webview upload.
Preparation and read-only inspection are local.
Only active-branch JSONL up to 2 MiB is offered for GitHub sharing; inspection covers all raw entries, including excluded shell output, images, tool arguments/output, opaque thinking signatures and extension metadata.
Literal redaction changes string values in a fresh payload without changing source files.
It invalidates inspection and can make the shared JSONL non-resumable.
The exact latest payload must be inspected before a separate modal upload approval.
Inspection data is memory-only; native read-only documents can remain visible until closed.

The host uses `gh` without a shell to create a non-public gist on github.com.
Only approved bytes go to stdin.
GitHub credentials remain with `gh`.
Output is limited to 64 KiB and execution to 60 seconds.
Raw CLI diagnostics are discarded.
Accept only HTTPS gist.github.com user/hex-ID links without tokens or fragments.
A timeout, cancellation, malformed response or lost process result is an uncertain upload, never an automatic retry.
A non-public gist is readable by anyone with its link; remote deletion is a separate action.
Local deletion does not delete an uploaded copy.
Radius is blocked because its artifact transport has no verified public contract; no private module or endpoint is called.

## External Services

The selected Pi provider receives prompts and context according to its own privacy policy.
Git hosting, SSH, cloud agents, MCP servers, and other Pi-extension services are separate external dependencies with their own authentication and data policies.
