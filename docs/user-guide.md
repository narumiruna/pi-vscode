# User guide

See the [overview](../README.md) for requirements, Marketplace installation, and first use.

| Task | Go to |
| --- | --- |
| Set up Pi | [Installation alternatives](#installation-alternatives) · [Runtime selection and recovery](#runtime-selection-and-recovery) · [Windows launches](#windows-process-launches) · [Sign in](#provider-authentication) |
| Work with sessions | [Get started](#get-started) · [Sidebar sessions](#concurrent-sidebar-sessions) · [Editor sessions](#concurrent-editor-sessions) · [Switch sessions](#switch-sessions) · [Transfer and sharing](#session-transfer-and-sharing) |
| Write a request | [Conversation controls](#conversation-controls) · [Recover a draft](#text-draft-recovery) · [Attach files](#attach-files-and-context) · [Slash commands](#slash-commands) · [Direct shell](#direct-shell) |
| Work with code | [Editor actions](#editor-actions) · [Focused workflows](#focused-workflows) · [Review changes](#review-changes) · [Repair and restore](#repair-and-restore) · [Worktrees](#open-a-worktree-in-a-new-window) |
| Configure or troubleshoot | [Settings](#settings) · [Pi resources and terminal handoff](#pi-resources-branches-and-terminal-ownership) · [Diagnostics](#operation-diagnostics) · [Security and limits](#security-and-limits) · [Extension bridge](#extension-bridge) |

## Installation alternatives

If you still have `narumi.pi-coding-agent-vscode`, [remove the old extension first](#upgrade-from-the-old-extension-id).
For installation outside the [Marketplace](../README.md#install), choose one method:

- **Manual VSIX installation:** Download `pi.vsix` from [GitHub Releases](https://github.com/narumiruna/pi-vscode/releases) and choose **Extensions: Install from VSIX…**.
- **Release installer:** Follow the steps below if you have `curl`, a POSIX shell, and the VS Code `code` command.

### Run the release installer

1. Download the script:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/narumiruna/pi-vscode/main/scripts/install.sh -o install-pi-vscode.sh
   ```

2. If the download succeeds, inspect `install-pi-vscode.sh` before you run it.
   See [`scripts/install.sh`](../scripts/install.sh).
3. Run the inspected script:

   ```bash
   sh install-pi-vscode.sh
   ```

   To install a specific version, pass it at this step instead, for example `sh install-pi-vscode.sh 0.0.2`.
4. Remove the downloaded script after installation:

   ```bash
   rm install-pi-vscode.sh
   ```

### After installation

The installer and extension activation remove only the legacy global bridge files from older releases.
New installations do not create files under `~/.pi/agent`.

After either installation method or an update, run **Developer: Reload Window**.
Sidebar sessions, Pi editor tabs and **More… → Open in Terminal** load the bundled bridge automatically.
For ordinary integrated terminals, see [Extension bridge](#extension-bridge).

## Upgrade from the old extension ID

The extension ID changed from `narumi.pi-coding-agent-vscode` to `narumi.narumi-pi`.
VS Code treats them as separate extensions.
Do not keep both installed.
The release installer and `npm run install:extension` stop if the old ID is installed.
Before installing from the Marketplace, a VSIX, or either installer:

1. In the old extension, stop active requests and background agents.
   Export any conversation you need.
   Review and save worktree results outside extension storage.
   Record worktree paths and commit or copy any changes you need.
2. Remove the old extension from the same VS Code profile and extension host where you will install the new one:

   ```bash
   code --uninstall-extension narumi.pi-coding-agent-vscode
   ```

   For a named profile, use `--profile "<profile>"`.
   In a Remote SSH, WSL, or container window, remove the old extension from that remote host through the Extensions view.
3. Run **Developer: Reload Window**.
   Install the new extension, then reload again.
4. Open **Pi: Open Sessions** and select a persistent Pi session for the current workspace.

The installers do not copy or delete VS Code state.
The old sidebar cache, last-session pointer, and background-task records do not transfer to the new ID.
Worktrees under the old extension's global storage do not transfer.
Pi session files remain separate from VS Code extension state and can be selected from the new extension.

### Identifier changes

- Rename `picode.*` settings and command IDs in custom keybindings to `pi.*`.
  The extension no longer reads `piCodingAgent.*` settings.
- Bridge consumers must use `PI_VSCODE_BRIDGE_PORT`, `PI_VSCODE_BRIDGE_TOKEN`, and `PI_VSCODE_BRIDGE_EXTENSION`.
  Create a new integrated terminal after reloading.
- Prompt markers now use `PI_VSCODE_*`.
  Old markers remain plain transcript text.

## Runtime selection and recovery

Choose the runtime with `pi.executablePath` on the workspace Extension Host.

| Value | Runtime |
| --- | --- |
| Empty or whitespace only | Bundled Pi, which needs no separate Pi or Node.js installation |
| Nonempty command or path | External Pi: use a command such as `pi`, an absolute path, or a directory-qualified path relative to the workspace launch directory |

Older Settings pages could save `pi` even if you never changed the default.
The extension cannot distinguish that value from an intentional choice of external Pi, so it leaves the value in place.
To switch to bundled Pi, check User, Remote, Workspace, and folder settings as applicable.
Reset the effective override in native Settings.
Each reset removes only the selected scope's override.

Settings changes affect new processes, not running clients.
To switch the current persistent session, choose **Restart Pi (Current Launch Policy)** and confirm.

### What the runtime shares

Ordinary launches reuse the Extension Host's `~/.pi/agent` or `PI_CODING_AGENT_DIR`, session storage, configured resources, and provider environment.
Switching runtimes does not copy, migrate, or isolate credentials, configuration, or sessions.
The authentication and session helper uses temporary stores until you approve an operation on a selected store.
In Remote SSH, WSL, and container windows, the package and stores reside on the remote workspace Extension Host, not the local UI computer.
A universal package layout does not establish compatibility with every platform or remote setup.
See [Bundled runtime validation](bundled-runtime-validation.md#pi-1100-regression-checks) for evidence and release requirements.

Update bundled Pi through extension releases, not Pi's CLI.
Pi 1.10.0 has no built-in TUI `/update` route.
User-installed Pi extensions must be compatible with Pi 1.10.0.
Bundling does not install a `pi` command, change PATH, or affect external Pi updates or ordinary terminal commands.
Before a downgrade, back up shared data and check compatibility: downgrading the extension does not roll back credential or session formats.

### Recover from startup and history errors

Inspect uncertain work and resolve terminal ownership or cleanup warnings before restarting or repeating an operation.

- **Missing session file (`ENOENT`):** Older versions could remember a path before Pi wrote the file.
  If the file is missing after an upgrade or reload, Pi clears the restore reference and starts a fresh session without confirmation.
  Check the Sidebar notice: **any pending request continues in the new session**.
  Pi does not delete or recreate existing session files.
- **Other restore errors:** An invalid header, a missing workspace named in an existing header, or a permission error stops bundled Pi without a replacement session.
  External Pi retains its automatic fresh-session fallback for other restore errors.
- **Missing or invalid bundled assets:** Startup fails without a PATH fallback, replacement session, or automatic replay.
  Reinstall the extension or set `pi.executablePath` to a compatible external Pi and confirm the restart.
- **History synchronization failure:** Neither runtime uses a fallback.
  Session references and files stay intact, with no automatic replacement session or request replay.

## Windows process launches

Bundled Pi uses the Extension Host runtime and does not need a PATH Node executable.

External Pi supports native `.exe` files and the standard npm `cmd-shim` Node template without custom shebang arguments or environment assignments.
For an npm shim, the extension starts Node directly without a command shell.
Node must be beside the shim or in the child PATH; the VS Code executable is not substituted for Node.
Custom `.cmd`/`.bat` wrappers are rejected with a launch error.
Use a native executable or reinstall Pi with npm when a wrapper is unsupported.

Bare names require a nonempty PATH in the child environment.
Explicit directory-qualified paths use the workspace launch directory.
Drive-relative paths such as `C:pi.cmd` and rooted paths without a drive are rejected, including in PATH entries.

Windows reports that descendant cleanup is unverified; a root-process exit is not proof that every tool or detached descendant stopped.
Foreground cleanup warnings remain available through session deletion and failed startup cleanup.
Check remaining work before starting conflicting operations.

## Get started

1. Run **Pi: Open Sessions** from the Command Palette or open **Pi** in the Secondary Sidebar.
   Choose a conversation from **Sessions**, or use **View all** to search the current workspace.
   To start a new conversation, send from the Sessions composer.
   **Back to Sessions** returns to that composer.
2. Choose **Attach** to add code, files, or images, or paste a supported image with Ctrl/Cmd+V.
3. Enter your request.
   To change the active model or thinking level, open the button that shows both and choose **Change Model** or **Change Thinking Level**.
   See **More… → Conversation details → Submission help** for shortcuts.
4. For an ordinary request, choose **Send**.
   Without a [permission policy](#security-and-limits), tools can change files without confirmation.
   For a focused edit proposal, choose **Choose Hunks → Preview → Apply**.
   If you change the selection, preview it again before applying it.

Open **More…** for session management, export, terminal handoff, staged review, repair tools, checkpoints, and background or worktree agents.
Under **Conversation details → Session details**, you can copy the full session ID and inspect context usage.

To use the native chat participant instead, enter `@pi` in VS Code's Chat view.
Native Chat and the Pi Sidebar have separate histories.

### Open a worktree in a new window

Use a trusted, local VS Code desktop workspace with the built-in Git extension enabled and a repository visible in Source Control.
You can open a subfolder if VS Code associates it with the repository in Source Control.

1. Choose **New Worktree in New Window** from the Pi Sidebar title's **⋯** menu, or run **Pi: New Worktree in New Window** from the Command Palette.
2. If the open folders have multiple repositories, choose the source repository.

Pi creates a `pi/worktree-…` branch from the selected repository's current commit and opens the worktree in a new window.
The Git extension chooses the location.
You do not enter a branch name or path.

The original branch, staged and unstaged changes, and running Pi sessions stay in the original window.
Pi does not move conversations or send a prompt.
VS Code can still [copy or link ignored files](https://code.visualstudio.com/docs/sourcecontrol/branches-worktrees#_include-files-when-creating-a-worktree) and run configured worktree tasks.
A worktree has its own checked-out files, but it shares Git history and can share folders; it is not a security sandbox.

If the worktree was created but the new window could not open, use the displayed path to open the folder in a new window.
Closing the window does not delete the worktree.
Manage or remove worktrees in [Source Control](https://code.visualstudio.com/docs/sourcecontrol/branches-worktrees#_working-with-git-worktrees).

### Concurrent Sidebar sessions

Start a request, choose **Back to Sessions**, then open another conversation without stopping the first request.
You can also use [session switching shortcuts](#switch-sessions).
Before using `/new` or `/resume`, remove attachments and cancel prepared editor actions.
Sending from the Sessions composer starts a separate conversation with that composer's text and attachments.

Each conversation keeps its own history, draft, attachments, queue, model, thinking level, and **Stop** control.
Hiding or closing the Sidebar does not close its sessions.
If an import or branch change blocks your draft, verify the session and clear the retained text before sending.

#### Read session status

**Recent Sessions** and **View all** show a status icon before each title.
Hover over the row to read the status name or use a screen reader to hear it.

| Sessions status | Icon in standard themes | Meaning in this window |
| --- | --- | --- |
| Idle | Gray hollow circle | No request outcome is known in this window; saved history does not imply success. |
| Running | Green ring with a gap | Pi is starting, processing a request, or finishing queued work. |
| Waiting for input | Yellow exclamation mark | This conversation needs a response or approval. |
| Completed | Green check mark | The request finished successfully; check the answer and file changes yourself. |
| Failed | Red cross | Startup or the request failed, or Pi disconnected before completion. |
| Stopped | Gray square | Cancellation finished. |

With reduced motion enabled, the **Running** ring keeps its gap but does not rotate.
Connection, delivery, and cleanup warnings remain separate from these activity labels.
Native input and approval dialogs identify their source conversation, including when another conversation is displayed.

The **Unread result** dot next to the time indicates a new result or failure that needs attention.
To mark it read, open the conversation in the visible Sidebar and follow the latest output.
Selecting a row or reading earlier history is not enough.

#### Capacity, closing, and reload

The Sidebar and editor tabs share **nine session slots** per window.
Idle sessions and sessions with unverified cleanup count toward this limit.
At capacity, close a session before opening another.

New and saved Sidebar sessions open without confirmation.
Pi does not automatically create a worktree or isolate files.
Concurrent tools can change the same files, so review Source Control and checkpoint warnings.

- **Close a Sidebar session:** If a restore failed, keep its protected recovery data before closing.
  Choose **Close Session** and confirm to stop the work and discard unsent text and attachments held only in memory.
  Saved Pi history remains available.
  The slot becomes available after verified cleanup.
  Pi selects the previous conversation, or shows **Sessions** if you close the last one.
  If the terminal owns this session, return ownership before closing it.
- **If cleanup is uncertain:** The slot, session file, and exclusive workspace actions stay blocked until reload.
  Inspect and stop residual processes before reloading.
  Pi does not retry requests automatically.
- **After reload:** Pi can resume the last selected Sidebar conversation if it has a verified saved file.
  Other open conversations, activity, unread markers, and queued work do not return.
  Resume saved Pi history explicitly.
  Optional [text draft recovery](#text-draft-recovery) uses shared limits across sessions.

#### Which session receives an action?

Select a Sidebar conversation or focus a Pi editor tab before running a command.
Switching to a source file does not change the Pi target.
For example, select B, highlight code in a file, and choose **Ask Pi** to attach it to B.
If no conversation is selected, **Ask Pi** opens a new composer.

Editor actions, review, repair, debugging, restart, annotations, terminal handoff, and session transfer or sharing use the selected session.
A request, confirmation, or proposal already in progress stays with its original session.
**Return Pi from Terminal** recovers the handed-off session, even if you selected another one.
Settings and credentials remain shared.
Ordinary requests can overlap.
Direct shell, session and resource changes, Apply, import, and checkpoint restore require exclusive workspace access.

See [Security and Privacy](security.md#concurrent-sidebar-sessions) for origin and writer checks.
See [earlier validation and limits](feature-matrix.md#concurrent-sidebar-sessions).

### Concurrent editor sessions

Use a trusted, file-backed workspace.
Editor tabs share the [session limit](#capacity-closing-and-reload) with Sidebar conversations.
They also share workspace files, Pi credentials, configuration, resources, and session storage on the Extension Host.
They are not sandboxes.

1. Run **Pi: New Concurrent Session** from the Command Palette or choose **+** in the Pi view title.
   Review the warning about shared files.
   Choose **Open Session** to open an independent editor tab, or cancel without opening a panel.
2. Use the panel's composer and **Attach** controls for its own requests and context.
   Its native model/thinking pickers, **Steer**, **Follow-up**, and **Stop** apply to that panel's runtime.
3. Hide the panel or switch tabs to leave work running.
   Close the panel to stop only its runtime, without deleting saved Pi session files.
   Closing a tab does not prove that every detached process stopped; inspect any cleanup warning before conflicting work.

#### Reconnect or resume an editor session

Reconnecting uses the original workspace, not the active editor's workspace.
If you remove the original folder or its alias points to another root, startup, reconnect, and new ordinary requests fail.
Restore the original workspace binding or open a new panel for the intended workspace.

Editor tabs do not reopen after a window reload.
After the panel closes and writer cleanup is verified, resume its saved session from the Sidebar with **Pi: Switch Session** or **More… → Resume Session**.
Selecting a Pi editor tab changes the [target for new commands](#which-session-receives-an-action), not the conversation displayed in the Sidebar.

#### Resolve ownership and checkpoint warnings

This window permits only one writer per saved Pi session.
That protection does not extend to other windows or external Pi processes.

- If cleanup is unverified, the session file, slot, and [exclusive workspace actions](#which-session-receives-an-action) stay blocked until reload, even after you close the tab.
  On Windows, a descendant-cleanup warning also blocks exclusive actions.
  Inspect and stop residual processes before reloading.
  Pi does not retry requests automatically.
- Ordinary requests can still run, but Pi cannot reliably attribute their changes to checkpoints.
  Overlapping requests or later operations by another owner can prevent a restore even if the file contents still match.
  Failed-restore recovery snapshots remain available.
  Background tasks require exclusive workspace access.

See [text draft recovery](#text-draft-recovery) for shared retention and [Security and Privacy](security.md#concurrent-editor-sessions) for ownership limits.
[Earlier editor-session checks](feature-matrix.md#concurrent-interactive-editor-sessions) covered offline scenarios and focused macOS tests, not final Sidebar concurrency or the shared session pool.
Native, remote, platform, reload, and live-provider limits remain separate.

### Switch sessions

Run **Pi: Switch Session** and search by title or session ID.
The picker and **Sessions** show the session name or, if there is no name, the first user message with text.
The title shows the request without attached context and uses `/skill:` commands instead of expanded skill instructions.
If neither a name nor user text is available, the title is `(no messages)`.
Use **More… → Rename Session** to set a name.

**Current** marks the selected Sidebar conversation.
Press Enter to select a live conversation or open a saved one; Escape leaves the conversation and composer unchanged.
If an editor panel owns the selected session, navigation focuses that panel instead.

| Action | Windows/Linux | macOS |
| --- | --- | --- |
| Switch Session | Ctrl+K, then Ctrl+Alt+Shift+S | Cmd+K, then Cmd+Alt+Shift+S |
| Previous Session | Ctrl+K, then Ctrl+Alt+Shift+Left | Cmd+K, then Cmd+Alt+Shift+Left |
| Next Session | Ctrl+K, then Ctrl+Alt+Shift+Right | Cmd+K, then Cmd+Alt+Shift+Right |

Change these shortcuts in VS Code **Keyboard Shortcuts** if needed.
The defaults do not run in terminal input or while another Quick Pick is open.

The list includes live Sidebar conversations from all open folders and up to 100 saved sessions from the selected conversation’s workspace folder.
Pi looks in the selected conversation’s session directory on the workspace Extension Host.
If the conversation has no session file yet, Pi can use another live conversation’s session directory or the last known directory for that same folder.
If a terminal still owns Pi, you can switch between live Sidebar conversations without starting another Pi process.
If you remove the selected folder, you can still switch to a live conversation in another open, trusted folder.
To recover a terminal session, reopen its original folder.
The list is not a complete search across all Pi stores.
Use **More… → Resume Session** to select a saved file outside this discovered list.
A session from another workspace or worktree must be opened in its matching VS Code window.

**Next Session** and **Previous Session** wrap around the list of live and saved sessions.
Changes to modification times do not reorder an active cycle.

You can switch conversations while another conversation is busy or waiting for input.
Opening a new or unloaded session requires a trusted, matching file-backed workspace and a free slot.
Retained drafts are never restored or sent automatically.
If history refresh fails, use **Refresh history** or reconnect as directed.
Do not repeat navigation to replay work.

### Conversation controls

Look above the composer for progress, problems, and recovery actions such as **Reconnect**, **Retry**, or **Refresh history**.
Choose **Stop** in the composer to cancel work.

Search **More…** for session, display, review, repair, background, and configuration actions.
Select a conversation to see its session actions.
Open **More… → Conversation details** for submission help, file completion, draft recovery, session details, and extension status.
Press Escape to return to **More…**.

#### Read and search history

- **Follow output:** Scroll up to pause automatic following.
  **New output** indicates a transcript change, not a status update.
  Choose **Jump to latest** to return to current output and resume following.
- **Wrap code:** Choose **More… → Word wrap** to wrap long code lines in this view only.
  Copied text and editor files do not change.
- **Search:** Open **Find text** in the header for a literal, case-sensitive search of the current history window.
  Search includes code and diagram source but excludes thinking, tool details, and images.
  Use **Previous/Next** or Enter/Shift+Enter.
  Escape closes search and returns focus to the icon.
- **Browse:** Choose **Earlier history** to load older messages or **Latest history** to return to the latest output.
  Use message headings to navigate with assistive technology.
  Earlier Orca checks covered the previous layout, so the current layout needs a separate screen-reader check.

Each history window shows at most 100 messages and 250,000 characters of message and thinking text combined.
Omitted portions of long messages are labelled and cannot be browsed.
Pi still sends the full active branch when fetching history.
Responses above 64 MiB are unavailable.
Decoding the full response and parsing JSON synchronously can increase memory use and pause the Extension Host.

#### Operation diagnostics

Choose **Show Output** on a diagnostic notice to open **Output → Pi**.

The log records operation metadata, not conversation content, session names or paths, credentials, raw errors, or process output.
Use VS Code's built-in log-level controls for additional safe timing records.
Logs are not a full process transcript and do not establish that detached work stopped.
Follow uncertainty instructions before repeating commands.

VS Code owns log-file storage and retention.
Files can outlive the window; review them before sharing.
See [Operational logging](security.md#operational-logging) for the metadata and volume limits.

#### Text draft recovery

Enable recovery only for **non-secret text**.
Open **More… → Conversation details → Text draft recovery → Enable recovery** to review and accept retention before saving composer text.

On a **Retained text available** notice, choose **Review**.

| Action | Effect |
| --- | --- |
| **Restore text** | Fills an empty composer without sending, queuing, or executing the text. |
| **Discard retained text** | Removes this composer's saved copy but keeps the text in the input. |
| **Disable and discard all** | Disables recovery and removes retained text across all views. |

Recovery excludes attachments, pins, image bytes, extension dialogs, and queued-message recovery payloads.
Recent edits can be lost before storage completes.
If you change sessions, Pi keeps newer text rather than assigning it to another session.
Verify the session and clear that text before sending again.

**Storage and privacy:** All Sidebar and editor sessions share workspace storage without Settings Sync.
The limits are 50,000 characters per draft, 20 drafts, and 250,000 characters in total.
Drafts expire after seven days.
Pi removes expired records on the next activation or access.
VS Code manages backups, so removal is not secure erasure.

- On the Linux desktop builds tested, drafts reside in the local profile's workspace database.
- On the VS Code Server web clients tested, drafts reside in the browser's IndexedDB workspace storage.
  Other remote client layouts remain unverified.
  Remote updates pass through the workspace Extension Host over VS Code's connection, even with client-side storage.
  These updates are not requests to a model or provider.

See [Composer behavior and validation](composer-ux.md) for state priorities, history bounds, and validation limits.

### Pi extension dialogs

Pi extensions can request single-line input or a native multiline editor through the public RPC UI protocol (reference: Pi 1.3.0).
No model request is needed to display a dialog.

#### Respond to a multiline editor

**Do not enter credentials.**
VS Code can retain untitled text in hot-exit backups.

1. Choose **Open Non-Secret Editor** before each multiline editor opens, or press Escape to cancel.
2. With that editor active, choose how to finish:
   - **Submit:** Use **Pi: Submit Extension Editor** or Ctrl/Cmd+Enter to return all current text, including an empty value.
   - **Cancel:** Use **Pi: Cancel Extension Editor**, Ctrl/Cmd+Escape, or close the document to cancel without returning partial text.
3. On cleanup, choose **Don't Save** to discard the text.
   Cancelling the close leaves an inactive document that you must close yourself.

**Save does not submit** and can prompt for a file path.
The submit and cancel actions appear only for the active editor that belongs to the request.

Only one multiline editor request can be active across the Sidebar and all editor sessions.
Dialogs identify their source conversation.
Selecting a different conversation does not answer or cancel a dialog.
Prefill and returned text are limited to 100,000 characters.
VS Code's document line endings can normalize mixed line endings.
On timeout, the extension closes the local UI and Pi supplies its own timeout default.

#### Review a confirmation

Untimed confirmations keep the native permission modal.
Timed confirmations default to **Block**.
**Review Full Message** opens the complete bounded Unicode/multiline message in a read-only, memory-only document.
Only that active review enables **Pi: Allow Reviewed Extension Action** and **Pi: Block Reviewed Extension Action**.
Closing the review blocks the action; timeout removes the review and disables its actions.

### Editor actions

The Pi button in the editor title opens Sessions.

| Action | Shortcut or location |
| --- | --- |
| Fix a diagnostic or open inline edit | **Ctrl/Cmd+I** |
| Request an inline completion | **Alt+]** |
| Suggest the next edit | **Ctrl+Alt+N** / **Cmd+Alt+N** on macOS |
| Add a selection reference | **Ctrl+Alt+A** / **Cmd+Alt+A** on macOS; editor lightbulb → **Rewrite → Ask Pi**; or editor context menu → **Pi → Ask About Selection** |
| Modify a selection with Preview/Apply | Editor lightbulb → **Rewrite → Modify with Pi**, or editor context menu → **Pi** |

#### Ask about a selection

**Ask About Selection** adds selected text to the [current composer](#which-session-receives-an-action) without sending it or replacing your draft.
Each time you add a selection, focus returns to the composer.
Repeat for other selections, then describe what to discuss or change for each file or range.
Remove references individually or capture the same range again to update its snapshot.
Range labels use one-based lines and columns and exclude the end position.
Existing attachment limits and **Attach → View attachments** inspection, redaction, refresh, and pin controls apply.

Capturing a reference can start Pi but does not send a model request.
Choose **Send** to submit the remaining references with ordinary session permissions.
If Pi is busy, you can use the steering or follow-up queue when available.

#### Prepare a read-only action

The other selection-menu actions prepare a labelled, read-only action above the composer.
Only one action can be active.
Choosing another replaces the action but keeps your other references.

- **Modify Selection (Preview):** Enter the desired change before sending.
- **Explain Selection** and **Review Selection:** Check the default request and add details if needed.
- **Fix Selection (Preview)**, **Document Selection (Preview)**, and **Generate Tests (Preview):** Check the preset and add details before generating a proposal.

The action identifies the selected range.
Preview actions use that range as the replacement target and other references as context.
The complete target reference must fit within attachment limits.
If it does not fit, select less text or remove other attachments.
Changing or removing the target reference invalidates the action.
If the preview target changes or closes, capture it again before generation.

Wait for Pi to be idle.
Prepared actions cannot use the ordinary queue, shell or slash commands, background submission, or the Sessions composer for a new session.

- **Send** combines the displayed preset with your message.
  Preview actions generate a proposal under the read-only policy and require **Preview** before **Apply**.
- **Cancel** removes only the action, keeps references and text, and restores ordinary permissions.

#### Inline completions

Automatic inline completions are disabled by default.
Enable `pi.inlineCompletions.enabled` to request them after a typing pause.
A matching cached result can appear immediately without another request.
Otherwise, the completion reads a bounded range around the cursor for the prompt.

### Temporary passage annotations

Only the current Pi agent can use `vscode_annotate` in code or text documents with an open text or diff tab.
Look for whole-line highlights, hovers, and read-only comments at the end of each annotated range.
In **VS Code Settings → Pi → Editor → Annotation initial state**, choose `collapsed` (default) or `expanded` for `pi.annotations.initialState`.
The setting applies to new or replaced annotations, not existing comments.
Treat explanations as untrusted text, not verified diagnostics.
The native Comments panel also lists them.

VS Code may auto-open the Comments panel and change editor layout or visible range/scroll during expansion, replacement or removal.
Annotations do not change files, open tabs, or change VS Code's comment settings.
VS Code comments visibility settings may hide widgets.
Inactive open tabs show annotations when you return to them, subject to those settings.

Each call replaces the annotations for one file; an empty annotation list clears that file.
The agent must supply the exact current lines.
Stale text, invalid ranges and unsafe paths are rejected without replacing existing annotations.
Use **Pi: Clear Annotations** to remove all highlights, hovers and native threads locally, even when Pi is disconnected.

Annotations are memory-only.
Editing a document or closing its last text/diff tab removes its annotations.
Saving without text changes keeps them.
Session or branch changes, resource reload, client replacement, disconnect, terminal handoff and window reload remove all annotations.
Hiding the sidebar does not remove them.
Annotations require a trusted, matching file-backed workspace.

Pi accepts up to 20 annotations per call and retains up to 100 across 20 documents.
The temporary editor UI is not persisted; ordinary Pi tool arguments and history have their normal retention.

## Focused workflows

[Attachments](#attach-files-and-context) · [Review](#review-changes) · [Repair and restore](#repair-and-restore) · [Debugger](#ask-about-debugger-state) · [Direct shell](#direct-shell) · [Slash commands](#slash-commands) · [In-flight instructions](#in-flight-instructions)

Use a trusted, file-backed workspace for actions that start processes or make changes.
The Pi session's working directory must match the active workspace.
Open an isolated worktree in its own VS Code window before resuming its session.
Select the [target conversation](#which-session-receives-an-action) before starting a workflow.

### Attach files and context

File completion runs locally in a trusted, file-backed workspace that matches Pi's working directory.
It does not start Pi or send a model request.

| To | Type | Choose a result |
| --- | --- | --- |
| Attach a file snapshot | `@` | Use Up/Down, then Enter, Tab, or a click to capture the file and remove only that token. |
| Insert a path without opening or attaching the file | `./src/` or a filename with an extension | Use Tab or click a visible result. |

Quote tokens that contain spaces.
Escape closes suggestions.
Tab keeps normal focus navigation if there are no results.
Shell input (`!` or `!!`), slash commands, email addresses, and selected text do not trigger completion.

File suggestions can be incomplete, including for some Unicode case variants such as Greek sigma.
Completion uses `files.exclude` and `search.exclude`, **not** `.gitignore`.
Add private or ignored paths to those VS Code exclusions.
Completion excludes nested symlinks and non-file resources but supports a workspace-root alias.

To capture semantic context at the cursor, choose **Attach → Definition / References / Callers / Callees / Document Symbols**.
If no provider is available, Pi shows a notice instead of guessing.
Attach again for a fresh provider lookup.

Before you choose **Send**, open **Attach → View attachments**.
A snapshot includes unsaved editor text at selection time.
Inspect the exact snapshot, edit or redact it, refresh it explicitly, or pin it for later requests.
The token estimate covers attachment text only, not images or your typed prompt.
Choose **Open image preview** for a larger view.

### Review changes

- **Staged changes:** Run **Pi: Review Staged Changes**, confirm the bounded snapshot, then use **Pi: Show Staged Findings** to navigate the immutable before and after text.
  Findings become stale when HEAD or the index changes.
- **Choose a scope:** Run **Pi: Review Changes** and choose staged changes, unstaged changes (including untracked files), all working-tree changes, or the current branch versus a local or remote base ref.
  Use **Pi: Show Review Findings** to navigate the latest captured result.
  Pi does not fetch refs or access a hosted pull request.

Entries in **Problems** open immutable text labelled with the review scope and time.
Open the row's Quick Fix (lightbulb) menu and choose **Ask Pi About Finding**.
**Fix Finding with Pi (Preview)** is available only when the writable target exactly matches the captured after-image.
These entries are not live diagnostics.
To ask about a finding or request a fix, select the conversation that created the review.
Run a new review if an action is stale or its Pi client has restarted, even if you reopened the same session.

### Repair and restore

- **Workspace diagnostics:** Run **Pi: Fix Workspace Diagnostics (Preview)** and select errors or warnings in one workspace.
  Inspect the complete captured files and confirm transmission.
  Choose hunks, preview every selected file, then apply once.
  Diagnostic updates are observations, not test results.
- **Failed test:** Run **Pi: Repair Failed Test (Preview)**.
  Approve a command or provide an existing UTF-8 log, inspect the evidence, then preview and apply the repair.
- **Selected edits:** On a proposal card, choose **Choose Hunks → Preview → Apply**.
  Changing the selection invalidates the preview.
  If a diff fails to open, retry **Preview** before applying.
  If the proposal expires, generate a new one.
  Normal editor Undo remains available after application.
- **Worktree results:** Start an isolated agent from **More…**.
  When it becomes inactive, choose **Review Results → Apply Selected** to import reviewed text files into the originating worktree.
- **Checkpoints:** Choose **More… → Request Checkpoints** to inspect coverage, preview a restore, and revert covered changes.
  Checkpoints recover files from memory only.
  They do not rewind Git or the conversation.

### Ask about debugger state

Pause a Node.js debugger and run **Pi: Ask Debug Context**.
Approve capture, choose local variables, inspect or redact the snapshot, and ask a read-only question.

### Direct shell

Direct shell requires Pi 1.3.0, 1.5.2, or 1.10.0 and a verified packaged policy.
Pi and installed extensions control shell permissions.
**pi-vscode adds no execution confirmation.**

Remove attachments and use an idle session composer.
You cannot queue shell commands or run them from the Sessions composer.

| Input | Result |
| --- | --- |
| `!command` | Run the command and include its output in the next model prompt. |
| `!!command` | Run the command but exclude its output from model context. |
| `\!text` | Send literal prompt text starting with `!`. |

Both command forms remain in Pi history and exports.

### Slash commands

Type `/` in either Sidebar composer to list shortcuts without starting Pi.
After connection, the list also includes extension commands, prompt templates, and skills.
Type `/com` to find names that contain `com`.
Select with Up/Down, complete with Enter, Tab, or a click, then press Enter to run.
Escape closes the list.

Remove attachments and cancel prepared editor actions before using local commands.
You cannot queue commands.
Of the Sidebar shortcuts, only `/compact` accepts inline arguments.
Use the controls for the others.

| Shortcut | Action |
| --- | --- |
| `/new`, `/resume` | Start a new session or resume one, even while a request runs. |
| `/model`, `/thinking` | Open the native model or thinking picker. |
| `/settings` | Open Pi Configuration without starting Pi. |
| `/extension-settings` | Open native VS Code extension settings without starting Pi. |
| `/session` | Open Conversation details without starting Pi. |
| `/skills` | Search loaded skills. |
| `/commands` | Search loaded extension commands, prompt templates, and skills. |
| `/reconnect` | Connect to Pi and refresh conversation history. |
| `/reload` | Refresh approved Pi resources and the command catalog without a model prompt. |
| `/compact` | Compact the current session through Pi, with optional instructions. |

`/skills` and `/commands` can start Pi under the usual trust and project-resource rules.
Choosing a result inserts its command without sending it.
After connection, use `/skill:` to filter skills directly.
Sidebar shortcuts take precedence over identically named Pi extension commands.
Other TUI-only commands are not listed.

### In-flight instructions

When queuing is available, choose when Pi should receive your message:

- **Steer** after the current tool finishes: click the up arrow or press Enter.
- **Follow-up** after Pi finishes responding: press Alt+Enter on macOS or Linux, or Ctrl+Q on Windows (including remote WSL sessions).

Check **Submission help** for shortcuts and **Steer** or **Follow-up** for pending messages.
If delivery is uncertain, check history and **Restore drafts** before resending.

## Pi resources, branches, and terminal ownership

Use these controls in an idle, trusted, file-backed workspace that matches the session's canonical working directory.
Active queues, extension dialogs, and conflicting Apply, import, or restore operations block them.
The bundled control extension uses the Pi 1.10.0 public API.
Earlier Pi 1.3.0 results are historical.

Resource reload and tree navigation do not send a model request.
If a control is missing, conflicts with another command, or cannot handle the session tree, Pi reports an error instead of sending a model prompt.
A disconnect or refresh failure does not mean the operation failed.
Inspect history before repeating it.

### Reload resources or restart Pi

- **Refresh approved foreground resources:** Choose **More… → Reload Pi Resources** or run local `/reload` without attachments.
  Reload clears temporary extension UI and pinned context but keeps the process's project-resource decision.
- **Apply a new launch policy or recover the session:** Choose **Restart Pi (Current Launch Policy)** and confirm.
  A restart does not replace the persistent session or replay a request.

### Browse, fork, or clone a session

Choose **More… → Browse Session Tree / Fork / Clone**.
Fork accepts user entries, including those on abandoned branches.
Clone copies the active branch.
Navigation never requests a summary or submits a draft.
These actions do not restore files, Git state, or external effects.

- Session trees support up to 2,000 entries and 100 levels.
  Selected user text is limited to 50,000 characters.
  Pi does not restore images into the composer.
- A successful fork or navigation does not overwrite a newer draft.
  In Pi 1.3.0, navigating without a summary does not preserve the selected leaf across a process restart.
  To keep the selection, submit a new branch message or use a separate fork or clone.
- Before Pi saves the session header, the session ID can change during recovery.
  You can still import a session, but export and sharing require a saved source.

### Hand off to a terminal

Choose **Open in Terminal** to move the selected session to a terminal instead of starting a second writer.
Pi stops the writer for that conversation.
If cleanup is unverified, inspect remaining processes and confirm again before launch.
Ordinary attachments and typed drafts remain available during handoff.

The terminal uses the window bridge and retains the read-only policy and project-resource approval.
Terminal processes can inherit the window bridge token, but not the session's annotation credential.
In both the Sidebar and the controlled Pi terminal, `!` and `!!` can run without confirmation unless Pi or an installed extension requires it.

Terminal ownership blocks new interactive Pi requests and survives a window or Extension Host reload.
Cancellation or a failed launch can leave the terminal in control.
Closing it does not prove that tools or descendants stopped.

1. Inspect remaining processes.
2. Choose **Return Pi from Terminal / Recover Ownership** and confirm to resume the same persistent session with the current launch policy.
   An invalid ownership record requires explicit recovery.
   Pi does not guess which session to resume.

The controlled terminal and selected Pi runtime run in the workspace Extension Host.
Remote SSH, WSL, and container windows use that host's bundled package or explicit external executable and filesystem.
See [Bundled runtime validation](bundled-runtime-validation.md) for historical native results and unverified remote/platform handoff paths.

### Extension-author compatibility

Use `ctx.hasUI` for standard dialogs; it is true in RPC.
Use `ctx.mode === "tui"` for terminal components:

```typescript
if (ctx.mode === "tui") {
  // Use ctx.ui.custom() or terminal components here.
} else if (ctx.hasUI) {
  const value = await ctx.ui.input("Choose a value");
}
```

Use standard dialogs and text widgets in the Sidebar.
For custom components, keybindings, tool renderers, or Pi themes, choose **Extension UI Compatibility** to review terminal handoff.

Unsupported calls can be silent, so do not rely on automatic detection.
A new serializable component protocol or PTY design requires upstream support and separate design approval.

## Provider authentication

Use a trusted, file-backed workspace.
The helper uses the selected Pi runtime on the workspace Extension Host.
It accepts only Pi **1.3.0, 1.5.2, or 1.10.0** and does not try another authentication route for unsupported installations.

1. Run **Pi: Sign In to Provider** or **Pi: Sign Out of Provider**, also available under **More…**.
2. Select a built-in provider.
   The chooser lists provider IDs and available API-key or OAuth methods without reading the selected credential store or loading extension-defined providers.
3. Confirm the host and Pi store to change.
   Pi writes credentials to the approved store.
4. For sign-in, enter credentials, private configuration, or complete manual redirects **only in the masked native input**.
   Browser or device approval opens only a validated HTTPS URL in your local browser.
   Pi checks redirect state and expiry.

**Sign-out removes Pi's stored credential, not provider access.**
Environment and `models.json` credentials can remain effective.

A catalog refresh failure does not mean the credential change failed.
Check the store before retrying an uncertain sign-in.
Restart a running Pi explicitly to refresh model availability.
Authentication does not change its selected model, conversation, or composer.

The native input uses generic field labels to avoid forwarding potentially sensitive provider text.
Some provider-specific flows require Pi's terminal UI.
Deterministic fixtures cover API keys, browser and device flows, manual redirects, and cancellation.
Live-provider and remote authorization remain unverified.

## Session transfer and sharing

Stop active work before you run **Pi: Export Session**, **Pi: Import Session Copy**, or **Pi: Share Session**.
These commands are also available under **More…**.
JSONL operations require the isolated helper with exactly Pi 1.3.0, 1.5.2, or 1.10.0.
The UI transcript is not a session backup.
Pi 1.10.0 can defer creation of its session directory until the first save.
The directory must exist before the extension can verify the session location.

| Operation | Content | Size limit |
| --- | --- | --- |
| HTML export | Pi's renderer includes the complete entry tree and abandoned branches. | 32 MiB |
| JSONL export | The Pi SDK exports only the active branch at the captured leaf, **not the full tree**. | 32 MiB |
| JSONL import | Complete Pi v3 tree with the same canonical working directory | 50,000 entries, 8 MiB per line, 32 MiB per file |
| GitHub share | Reviewed active-branch JSONL through the authenticated `gh` CLI on the Extension Host | 2 MiB |

Radius sharing is blocked because Pi 1.3.0 has no verified public artifact-upload contract.
The extension does not use a private endpoint.

### Export or import locally

Choose a new filename for each local export.
Pi does not replace existing files.
If the file or active branch changes, prepare the JSONL export or share again.

Import rejects older or newer formats, malformed references, unsupported entries, unsafe paths, and links.
Imported images are limited to 5 MiB each and 25 MiB in total.
Import creates a copy in Pi's configured session directory, which may differ from the source file's folder.
Pi can append initialization metadata to the copy.
Source files are unchanged.
If activation fails or you cancel it, the copy remains available.
Verify the active session before selecting the copy manually.

### Review and share on GitHub

**A non-public gist is not confidential storage.**
Anyone with its link can read it.
Images, `!!` shell entries, tool arguments and output, thinking signatures, and custom metadata can contain secrets even when hidden in the conversation.

1. Prepare the share without sending data over the network.
   You must choose the destination yourself.
2. Inspect the exact read-only JSONL payload.
   To redact text, use masked input to replace a literal in string values and inspect the result after each change.
   Redaction can make the session impossible to resume.
3. Confirm the upload separately to create a non-public GitHub gist from the inspected payload.

The extension never uploads automatically or retries an upload whose outcome is unknown.
Delete remote copies separately on GitHub.
Deleting local history does not remove an upload.

## Panel content

### Extension status and widgets

Open **More… → Conversation details → Extension status** to see Pi extension status.
Plain-text widgets appear above or below the composer.
Treat both as extension-provided text, not verified identities, permission prompts, or host controls.
The public RPC contract was checked against Pi 1.3.0.

Extension UI is memory-only.
A new session, client replacement, disconnect, or extension disposal clears it.
After an invalid or oversized update, the previous value can remain visible.

### Thinking and tool calls

Expand **Thinking** to read the thinking text a provider makes available.
Redacted blocks show an unavailable-content label.
The panel never displays signatures or hidden reasoning.
Expanding a block does not change the **Thinking** level or guarantee that a provider returns thinking.

Thinking shares the [history limits](#read-and-search-history) with message text.
The extension does not save thinking in VS Code workspace storage, add it to prompts, or parse it as an edit proposal.

Tool calls start collapsed.
Expand a call to inspect its status, input, output, and errors.
The extension does not save tool payloads in VS Code workspace storage.
Pi session history has its own retention rules.
**Earlier history** cannot recover truncated tool details.

### Markdown, math, and diagrams

The panel renders Markdown with syntax highlighting for supported code blocks.

Math uses KaTeX with `$…$`, `$$…$$`, `\(...\)`, and `\[...\]`.
This is math rendering, not full TeX document support.
Currency text such as `$5 and $10`, shell-variable expressions such as `$PATH:$HOME`, and code are not treated as math.
Invalid or incomplete formulas remain readable source.

Complete `mermaid` code fences can render flowcharts (`flowchart` or `graph`) and sequence diagrams.
Source stays visible below the diagram.
Other diagram types, invalid diagrams, configuration directives, custom CSS, HTML labels, images, links, and callbacks stay source-only.
Oversized or invalid diagrams do not prevent the rest of the response from displaying.

Links permit only HTTP, HTTPS, and email targets.
Raw HTML and Markdown images are not enabled; use image attachments instead.
Native `@pi` chat and Pi HTML exports retain their own renderers.

## Settings

Choose a settings page from the Pi view title's **⋯** menu or run its command.

| Command | What it changes | How to save |
| --- | --- | --- |
| **Pi: Extension Settings** | Extension preferences in native VS Code Settings | Changes save automatically. |
| **Pi: Pi Configuration** | [Native Pi files and MCP settings](#native-pi-settings-and-mcp) | Choose **Save** for each row. |

### Extension settings

Opening native Settings does not start Pi.
Select the scope before editing.
Available User, Workspace, folder, language, and remote-user targets depend on the window and the setting's declared scope.
**Reset Setting** removes only that target's override.
Another override can remain in effect.
See [VS Code Settings](https://code.visualstudio.com/docs/configure/settings#_settings-editor) for native controls.

Executable, provider, model, thinking, and project-resource settings are used when a Pi process starts.
Running foreground and background sessions are unchanged.
Reconnect does not restart a running process.
The model and thinking controls in chat change the current session separately; resumed sessions can restore their own model.
Completion settings affect later requests, subject to in-flight work and cached results.
Use `pi.sensitiveContextNames` for best-effort warnings about attachment names.
Always inspect the content before sending.

In remote windows, native Settings handles local-user and remote-user values where available.
Do not assume that native Settings disables `pi.approveProjectResources` in an untrusted window.
Host trust and launch checks independently prevent untrusted process launches and resource activation.

For launch and editor settings, see [Runtime selection and recovery](#runtime-selection-and-recovery) and [Temporary passage annotations](#temporary-passage-annotations).

### Native Pi settings and MCP

Use a trusted, file-backed workspace, even for global settings.
Run **Pi: Pi Configuration** and select a target under **Save to**:

- **Global Pi** uses the Extension Host's `~/.pi/agent`, or `PI_CODING_AGENT_DIR` when set.
- **Project Pi** uses `.pi` in the first workspace folder, even in multi-root workspaces.

Remote windows use the remote Extension Host's paths.
Expand **File locations and precedence** for scope details.
Choose **Open Extension Settings** to return to VS Code settings.
Opening the form or native dialogs does not start Pi or connect to servers.

#### Edit and save an override

1. Choose **Set global override** or **Set project override** to change an inherited value.
2. Edit the setting.
   Enter provider and model IDs manually, including custom IDs.
   The form does not check model availability or read credentials to suggest IDs.
   Enter scoped model patterns in order, one per line.
   These patterns do not control access.
3. Choose **Save** to write the override, even if its value matches the inherited one.
   To restore inheritance, choose **Remove global override** or **Remove project override** from the row menu.
   This removes only the selected scope's saved override.

The first explicit override save creates only the required `settings.json` or `mcp.json` and missing Pi directories.
Opening the form or resetting an absent override creates nothing.
Saving does not install packages, connect servers, or approve project resources.

Project overrides stay **inactive** while project-resource approval is off.
Use **Review project approval setting** to inspect `pi.approveProjectResources` in VS Code Settings.
Opening that setting does not change approval, trust, or runtime state.
Editing Pi files does not activate project resources.

#### Manage drafts and running sessions

Drafts are separate for each scope and setting.
They survive failed saves and scope changes, but closing the panel discards them.

- **Discard changes** removes the local draft without changing saved files or removing a saved override.
- **Reload row** discards edits to a stale row and reads the latest value.
- **Reload saved values** preserves unrelated drafts and does not reload Pi resources.

**Save** changes files only.
Neither saved values nor drafts necessarily match the running session.
Choose **Restart Pi…** and confirm to use the current launch policy.
Cancellation or failure retains saved files and drafts.
If restart fails, inspect the uncertain runtime state before retrying.
Resumed-session values and VS Code launch overrides can still take precedence after restart.

#### MCP servers and advanced controls

For MCP servers, you can save or reset the enabled state and exposure at the selected scope.
Project metadata overrides preserve inherited transport and credentials.
The form shows the connection state as **unknown** because a saved configuration does not prove the server is connected.
The form does not receive raw configuration files, MCP commands, URLs, arguments, environment or header values, or OAuth objects.

Choose **Advanced** for native Pi settings and MCP management dialogs.

- **Pi: Open Native Pi Settings** opens native dialogs for Global Pi or Project Pi `settings.json` overrides.
- **Pi: Native Runtime Controls (Global Save)** changes queue grouping, auto-compaction, or auto-retry for idle foreground Pi and requests a **Global Pi** save.
  An acknowledgment does not verify disk persistence; retry state has no public read in Pi 1.3.0.
- **Pi: Manage Native MCP Configuration** lets you add, edit, or remove servers without connecting to them.
  The explicit approved CLI diagnostic connects all enabled file-configured servers separately from the current session.
  Interactive management and authentication stay in Pi's controlled terminal after native `/mcp` ownership is verified.
- **Pi: Apply Saved Native Configuration (Reload Resources)** reloads resources but does not apply startup model preferences.
  A failed apply retains the saved file and reports that active state is not verified.

Common edits require bounded regular files at canonical paths and fresh revisions.
They preserve unrelated members.
For an existing `settings.json` or `mcp.json`, you can open the advanced native editor after a warning.
It uses normal VS Code Save and backups instead of the bounded controls.
For an absent file, save an override through the common controls first.

Pi can already supply inherited MCP tools.
These controls do not replace Pi's MCP client or add a permission policy.
See [Native configuration contract](native-configuration.md) for persistence, CLI trust differences, safe-write limits, and upstream API gaps.

## Security and limits

Pi sessions expose Pi's default coding tools and tools contributed by installed Pi extensions.
Pi and installed extensions own tool and shell permissions.
pi-vscode adds no built-in tool or shell confirmation policy.
Without a permission policy, tools and commands can run with no confirmation.

Focused edit workflows use a packaged read-only policy while generating proposals.
Applying edits, importing worktree results, rerunning tests, and restoring checkpoints always require explicit user action.
Project-local Pi resources remain disabled until the workspace is trusted and `pi.approveProjectResources` is enabled.

Prompts and approved context are sent to Pi through standard input, not command-line arguments.
The selected provider receives that content under its own data policy.
Transcript state stores image metadata, but not Base64 image payloads.

### Response, attachment, and review limits

- Persistent Pi responses are limited to 64 MiB per RPC line, bridge messages to 1 MiB, and one-shot Pi output to 5 MiB.
- Attachments allow 8 items and 400,000 total text characters, including up to 5 images of 5 MiB each.
- Each Git review supports up to 100 text files, 100 KB per side, 400 KB of retained text, a 200 KB diff, and a 45-second capture deadline.
  Unsupported files remain explicitly not reviewed.
- Semantic lookups return at most 50 locations with a five-second provider deadline.
  Attachments include at most 20 excerpts of 4,000 characters each, within the existing attachment limits.
  Language providers can activate third-party extensions and require workspace trust.

### Repair and recovery limits

- Workspace diagnostic repair supports up to 100 errors or warnings in 20 files, 100,000 characters per file, and 400,000 serialized characters per request or response.
  It includes existing unsaved buffers.
  Other document text must match safely captured disk bytes.
  Pi rejects unknown paths, symlinks, stale or read-only targets, and unverifiable text encodings.
  The repair uses one workspace edit with native Undo.
- Failed-test repair accepts an executable and argument array, not a shell expression.
  Each run stops after 60 seconds and caps output at 256 KiB.
  Repair is limited to two attempts.
  **Apply** asks for save and rerun approval and revalidates the source before changing the buffer.
  Cancellation or rejected workspace aliases leave no repair to save later.
- Checkpoints keep up to 20 requests in memory and restore only deterministically observed edits to captured regular text files.
  Overlapping interactive requests and later operations from another owner conservatively invalidate restoration, without dropping failed-restore snapshots.
  Direct-shell effects are non-restorable.

### Shell, queue, and debugger limits

- Direct shell accepts up to 8,000 command characters and retains up to 64,000 output characters per card.
  Commands have a 60-second deadline.
  If cancellation or timeout leaves cleanup uncertain, inspect remaining processes.
  An acknowledgement or process exit does not prove that escaped or Windows descendants stopped.
  Never repeat an uncertain command automatically.
- In-flight instructions are limited to 10 messages and 50,000 characters.
  **Steer** and **Follow-up** messages can include captured text attachments and up to 5 images; slash commands cannot be queued.
  Pending and recovered attachment snapshots stay in memory only, up to 30 MiB.
- Debug capture supports paused `node` and `pwa-node` js-debug sessions only; it does not evaluate expressions or mutate debugger state.

Read [Security and Privacy](security.md) for trust boundaries and safeguards.
[Workflow Validation](workflow-validation.md) records historical validation evidence and deferred checks; it is not the source for current commands.

## Extension bridge

The VS Code extension and bundled Pi bridge communicate over an authenticated local connection.

The bridge provides `vscode_context`, `vscode_code_context`, `vscode_open_file`, and `vscode_notify` for Sidebar sessions, concurrent editor sessions, and **Open in Terminal** handoffs.
Each interactive session uses its own authenticated bridge.
Integrated terminals use a separate window bridge that remains available when you close a conversation.
The [`vscode_annotate` tool](#temporary-passage-annotations) requires separate private authorization and works only in the selected Sidebar or editor session.

### Load the bridge in an ordinary terminal

A new integrated terminal inherits the authenticated bridge environment and path, but plain `pi` does not load the bridge.
Use a separately installed external Pi because the bundled runtime does not add `pi` to PATH.
To load the bridge, run:

```bash
pi --extension "$PI_VSCODE_BRIDGE_EXTENSION"
```

In PowerShell, use `pi --extension $env:PI_VSCODE_BRIDGE_EXTENSION`.

### Integrate with other extensions

Other Pi extensions can use `pi.events` to send an allowlisted `vscode:request` and receive a correlated `vscode:response` or `vscode:event`.

Session replacement or resource reload cancels pending requests without replay.
Intentional cleanup does not emit `vscode:disconnected`; active connection failures do.

`vscode_code_context` uses one-based line and column input and returns zero-based ranges.
It provides metadata only; read the file separately for source text.
The tool is not loaded by independent background/worktree agents.

VS Code extensions in the same Extension Host can activate `narumi.narumi-pi` and call its exported `broadcast(event, data)` API.
Broadcast reaches the current conversation and the window’s terminal bridge, not other conversations.
