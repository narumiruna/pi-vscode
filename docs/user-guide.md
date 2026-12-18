# User guide

Use the [overview](../README.md) for requirements, Marketplace installation, and first use.
This guide contains detailed controls, compatibility boundaries, and operational limits.

[Installation alternatives](#installation-alternatives) · [Runtime selection](#runtime-selection-and-recovery) · [Concurrent sessions](#concurrent-sidebar-sessions) · [Conversation controls](#conversation-controls) · [Workflows](#focused-workflows) · [Settings](#settings) · [Security](#security-and-limits) · [Extension bridge](#extension-bridge)

## Installation alternatives

If you have `narumi.pi-coding-agent-vscode` installed, follow [Upgrade from the old extension ID](#upgrade-from-the-old-extension-id) first.

For normal installation, use the [Marketplace instructions](../README.md#install).
The optional release installer requires `curl`, a POSIX shell, and the VS Code `code` command.

1. Download the script:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/narumiruna/pi-vscode/main/scripts/install.sh -o install-pi-vscode.sh
   ```

2. After a successful download, inspect `install-pi-vscode.sh` before executing it.
   See also [`scripts/install.sh`](../scripts/install.sh).
3. Execute the inspected script:

   ```bash
   sh install-pi-vscode.sh
   ```

   To install a specific version, pass it at this step instead, for example `sh install-pi-vscode.sh 0.0.2`.
4. Remove the downloaded script after installation:

   ```bash
   rm install-pi-vscode.sh
   ```

The installer and extension activation remove only the legacy global bridge files from older releases.
New installations do not create files under `~/.pi/agent`.

For manual installation, download `pi.vsix` from [GitHub Releases](https://github.com/narumiruna/pi-vscode/releases) and use **Extensions: Install from VSIX…**.

After installation or an update, run **Developer: Reload Window**.
Sidebar sessions and **More… → Open in Terminal** load the bundled bridge automatically.
See [Extension bridge](#extension-bridge) to use its tools in an ordinary integrated terminal.

## Runtime selection and recovery

Bundled Pi requires no separate Pi or Node.js installation.

Leave `pi.executablePath` empty or whitespace-only to use bundled Pi.
A nonempty value selects external Pi on the workspace Extension Host.
Use a command such as `pi`, an absolute path, or a directory-qualified path relative to the workspace launch directory.

Older Settings pages could save the old `pi` default even when its value was unchanged.
That saved value cannot be distinguished from an intentional external choice, so it is not silently rewritten.
To use bundled Pi, reset the effective override in native Settings; check User, Remote, Workspace, and folder values as applicable.
Reset removes only the selected scope's override.

Older versions could remember an assigned path before Pi wrote the session file, causing `ENOENT` after an upgrade or reload.
If the remembered file is missing, Pi clears the restore reference and starts a fresh session without confirmation.
Check the Sidebar notice: any pending request continues in that new session.
Existing session files are not deleted or recreated.
Invalid headers, a missing workspace recorded in an existing header, permission errors, and invalid bundled assets do not use this missing-file recovery path.
Bundled Pi fails without a replacement for those errors.
External Pi retains its earlier automatic fresh-session fallback for other restore errors.
History synchronization failures do not use either fallback; existing session references and files are preserved, without automatic replacement-session creation or request replay.

Ordinary user-created terminals are unchanged; bundling does not install a `pi` command or change PATH.

Ordinary launches reuse the Extension Host's existing `~/.pi/agent` or `PI_CODING_AGENT_DIR`, normal session storage, configured resources, and provider environment.
No credentials, configuration, or sessions are copied, migrated, or isolated by runtime selection.
The authentication and session helper uses temporary stores until you approve an operation on a selected store.
User-installed Pi extensions must be compatible with Pi 1.10.0; bundled Pi does not guarantee compatibility with every extension.

Update bundled Pi through extension releases, not Pi's CLI.
Pi 1.10.0 has no built-in TUI `/update` route.
This does not change external Pi updates or commands in ordinary terminals.

Settings changes affect new processes, not a running client.
Use the explicitly confirmed **Restart Pi (Current Launch Policy)** action to apply a changed runtime to the current persistent session.

If bundled assets are missing or invalid, startup fails without PATH fallback, a replacement session, or automatic operation replay.
Reinstall the extension, or set `pi.executablePath` to compatible external Pi and use the confirmed restart flow.
Inspect uncertain work and resolve terminal ownership or cleanup warnings before restarting or repeating an operation.
An extension downgrade does not roll back shared credentials or session formats; preserve backups and check compatibility before using older Pi with newer data.

Remote SSH, WSL, and container windows resolve the package and stores on the remote workspace Extension Host, not the local UI computer.
A universal asset layout is not proof that every platform or remote topology has been tested.
See [Bundled runtime validation](bundled-runtime-validation.md#pi-1100-regression-checks) for current evidence, historical checks, and platform release gates.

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

1. Run **Pi: Open Sessions** from the Command Palette, or open **Pi** in the Secondary Sidebar.
   Choose a session from **Sessions**, or use **View all** to search the current workspace.
   Sending from the Sessions-level composer starts a new session; **Back to Sessions** returns there from a conversation.
2. Choose the **Attach** icon to add code, files, or images, or paste a supported image with Ctrl/Cmd+V.
3. Enter a request.
   One composer button shows the active model and thinking level.
   Open it to choose **Change Model** or **Change Thinking Level**.
   Open **More… → Conversation details → Submission help** for shortcuts.
4. For proposed changes, use **Choose Hunks → Preview → Apply**.
   If you change the hunk selection after Preview, choose Preview again before Apply.
5. Open **More…** for session management, export, terminal handoff, staged review, repair tools, checkpoints, and background or worktree agents.
   Open **More… → Conversation details → Session details** to select and copy the full session ID and inspect context usage.

Use `@pi` in VS Code's native Chat view when you prefer the native participant workflow.
Native Chat history is separate from the Pi sidebar session.

### Open a worktree in a new window

Choose **New Worktree in New Window** in the Pi Sidebar title’s **⋯** menu, or run **Pi: New Worktree in New Window** from the Command Palette.
Use a trusted, local VS Code desktop workspace with the built-in Git extension enabled and a repository visible in Source Control.
You can open a subfolder of a repository if VS Code associates that folder with the repository in Source Control.
If more than one repository is available for the open folders, choose the source repository.
Pi makes a new branch with a generated `pi/worktree-…` name from the selected repository’s current commit and opens the worktree in a new window.
You do not enter a branch name or path; the Git extension chooses the worktree location.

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
Closing or hiding the Sidebar view does not close its retained sessions.
If an import or branch change blocks your draft, verify the session and clear the retained text before sending.

Recent Sessions and View all show a status icon before each title.
Hover over the row to read the status name, or use a screen reader to hear it.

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

You can keep **one Primary session and up to eight additional sessions** across the Sidebar and editor tabs together.
Idle sessions and sessions with unverified cleanup still count toward the limit.
At capacity, close a session before opening another.
New and saved Sidebar sessions open without a confirmation dialog.
There is no automatic worktree creation or file isolation.
Concurrent tools can change the same files; review Source Control and any checkpoint warnings.

Choose **Close Session** in an auxiliary Sidebar conversation to stop its work and release its slot after verified cleanup.
Confirming discards unsent text and attachments held only in memory.
Saved Pi history is not deleted.
If a restore failed, retain its protected recovery data before closing.
If cleanup cannot be verified, the slot, session file, and exclusive workspace actions stay blocked until reload.
Inspect and stop residual processes before reloading; no request is retried automatically.
You cannot close **Primary** this way.

Reloading the window does not restore auxiliary sessions, activity, unread markers, or queued work.
Resume saved Pi history explicitly.
Only **Primary** keeps its restore information across reloads.
Optional [text draft recovery](#text-draft-recovery) uses shared limits across sessions.

#### Primary-only integrations

**Primary** is the session that handles window-wide actions, even when you select another conversation or focus an editor tab.
Select **Primary** for terminal handoff and recovery, restart, annotations, editor actions, review, repair, debugging, provider authentication, and session transfer or sharing.
Other sessions show fewer actions in **More…**.
Ordinary requests can overlap.
Direct shell, session and resource changes, Apply, import, and checkpoint restore require exclusive workspace access.

See [Security and Privacy](security.md#concurrent-sidebar-sessions) for origin and writer checks.
Offline unit, browser, and VS Code 1.146.0 native checks passed; see [current validation and limits](feature-matrix.md#concurrent-sidebar-sessions).

### Concurrent editor sessions

Run **Pi: New Concurrent Session** from the Command Palette or choose **+** in the Pi view title to open an independent editor tab.
A trusted, file-backed workspace is required.
Reconnecting uses the original workspace, not the active editor's workspace.
Startup, reconnect, and new ordinary requests fail if the original folder is removed or its alias points to another root.
Restore the original workspace binding, or open a new panel for the intended workspace.

1. Review the modal warning that sessions can change the same workspace files and are not isolated.
   Choose **Open Session** to continue, or cancel without opening a panel.
2. Use the panel's composer and **Attach** controls for its own requests and context.
   Its native model/thinking pickers, **Steer**, **Follow-up**, and **Stop** apply to that panel's runtime.
3. Hide the panel or switch tabs to leave work running.
   Close the panel to stop only its runtime, without deleting saved Pi session files.
   Closing a tab does not prove that every detached process stopped; inspect any cleanup warning before conflicting work.

Editor tabs share the [session limit](#capacity-closing-and-reload) with Sidebar conversations.
Pi credentials, configuration, resources, and session storage remain shared on the Extension Host.
These sessions do not provide a sandbox, separate files, or a separate credential store.

Editor sessions do not reopen after a window reload.
After a panel closes and writer cleanup is verified, use the sidebar's **Pi: Switch Session** or **More… → Resume Session** to resume its saved Pi session.
This window allows only one writer per saved Pi session.
If cleanup is unverified, the session file, slot, and [exclusive workspace actions](#primary-only-integrations) stay blocked until reload, even after you close the tab.
Ordinary requests can still run, but Pi cannot reliably attribute their changes to checkpoints.
On Windows, the descendant-cleanup warning also blocks exclusive actions.
Inspect and stop residual processes before reloading the window; no request is retried automatically.
This protection does not extend to other windows or external Pi processes.

Sidebar navigation still targets the Sidebar when an editor tab has focus.
See [Primary-only integrations](#primary-only-integrations) for actions that do not follow focus.

A background task needs exclusive workspace access.
Overlapping requests and later operations from another owner can make checkpoints non-restorable, even if file contents still match.
Failed-restore recovery snapshots are not discarded by that invalidation.
See [text draft recovery](#text-draft-recovery) for the shared optional retention store and [Security and Privacy](security.md#concurrent-editor-sessions) for ownership limits.
See [earlier editor-session validation](feature-matrix.md#concurrent-interactive-editor-sessions) for retained offline and focused macOS evidence.
Those results do not establish final Sidebar-concurrency or shared-pool verification; native, remote, platform, reload, and live-provider limits remain separate.

### Switch sessions

Run **Pi: Switch Session** and search by title or session ID.
**Current** marks the selection; **Primary** marks the session that handles window-wide actions.
Press Enter to select a live conversation or open a saved one; Escape leaves the conversation and composer unchanged.
If an editor panel owns the selected session, navigation focuses that panel instead.

| Action | Windows/Linux | macOS |
| --- | --- | --- |
| Switch Session | Ctrl+K, then Ctrl+Alt+Shift+S | Cmd+K, then Cmd+Alt+Shift+S |
| Previous Session | Ctrl+K, then Ctrl+Alt+Shift+Left | Cmd+K, then Cmd+Alt+Shift+Left |
| Next Session | Ctrl+K, then Ctrl+Alt+Shift+Right | Cmd+K, then Cmd+Alt+Shift+Right |

Change these shortcuts in VS Code **Keyboard Shortcuts** if needed.
The defaults do not run in terminal input or while another Quick Pick is open.

The list includes live Sidebar conversations and up to 100 saved sessions for this workspace.
Discovery uses the selected session's directory or Primary's directory on the workspace Extension Host.
It is not a complete search across all Pi stores.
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

- Look above the composer for problems, progress, and recovery actions such as **Reconnect**, **Retry**, or **Refresh history**.
  Use **Stop** in the composer to cancel work.
- Use **More… → Conversation details** for submission help, file completion, draft recovery, session details, and extension status.
  Press Escape to return to **More…**.
- Scroll up without following new output.
  **Jump to latest** returns to current output and restores automatic following; **New output** indicates a transcript change, not a status update.
- Choose **More… → Word wrap** to wrap long code lines in this view only.
  This does not change copied text or editor files.
- Open **Find text** in the header for a literal, case-sensitive search of the current history window, including code and diagram source.
  Search excludes thinking, tool details, and images.
  Use **Previous/Next** or Enter/Shift+Enter; Escape closes search and returns focus to the icon.
- Choose **Earlier history** to load older messages or **Latest history** to return to the latest output.
  Each window contains at most 100 messages and 250,000 shared text/thinking characters.
  Omitted portions of long messages are labelled and cannot be browsed.
  Pi still sends the full active branch when fetching history.
  Responses above 64 MiB are unavailable.
  Full-response decoding and synchronous JSON parsing can still increase memory use and pause the Extension Host.
- Use message headings to navigate with assistive technology.
  Earlier Orca evidence applies to the previous layout; the current layout requires a separate screen-reader check.
- Search **More…** for session, display, review, repair, background, and configuration actions.
  Auxiliary Sidebar and editor sessions omit the Primary-only routes listed under [Primary-only integrations](#primary-only-integrations).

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

Open **More… → Conversation details → Text draft recovery → Enable recovery** to review and accept draft retention before saving any composer text.
This is for non-secret text only.
Text recovery uses workspace storage without Settings Sync.
All Sidebar and editor sessions share the same limits: 50,000 characters per draft, 20 drafts, and 250,000 characters in total.
Recovery expires after seven days; expired records are removed on the next activation or access.
On checked Linux desktop builds, drafts reside in the local profile's workspace database.
With the checked VS Code Server web clients, they reside in the browser's IndexedDB workspace storage, even though the extension runs in a remote Node Extension Host.
Other remote client layouts remain unverified.
Remote draft updates still pass through the workspace Extension Host over VS Code's connection; client-side storage does not mean the text never reaches that host.
These updates are not model/provider requests.
VS Code manages backups; removal is not secure erasure.

Choose **Review** on a **Retained text available** notice to open recovery controls.
**Restore text** requires an empty composer and never sends, queues, or executes the text.
Attachments, pins, image bytes, extension dialogs, and queued-message recovery payloads are not saved.
**Disable and discard all** disables recovery and removes retained text across all views.
**Discard retained text** removes the saved copy for this composer, not the text in the input.
Recent edits can be lost before storage completes.
A session change preserves newer text rather than silently assigning it to another session; verify the session and clear that kept text before sending again.

See [Composer behavior and validation](composer-ux.md) for state priorities, history bounds, and validation limits.

### Pi extension dialogs

Pi extensions can request single-line input or a native multiline editor through the public RPC UI protocol (reference: Pi 1.3.0).
No model request is needed to display a dialog.

Before each multiline editor opens, accept **Open Non-Secret Editor** or press Escape to cancel.
VS Code can retain untitled text in hot-exit backups.
Do not enter credentials.
Use **Pi: Submit Extension Editor** or Ctrl/Cmd+Enter to return the full current text, including an empty value.
Use **Pi: Cancel Extension Editor**, Ctrl/Cmd+Escape, or close the document to cancel without returning a partial value.
Actions appear only for the owned active editor.
**Save does not submit** and can prompt for a file path.
On cleanup, choose **Don't Save** to discard the text; cancelling that close leaves an inactive document that you must close yourself.

Only one multiline editor request can be active across the sidebar and all editor sessions at a time.
Dialogs identify their source conversation, even when another Sidebar conversation is selected.
Display selection does not answer or cancel them.
Prefill and returned text are limited to 100,000 characters.
Text uses VS Code's document line endings; mixed line endings can be normalized.
Timeouts close the owned UI locally, while Pi supplies its own timeout default.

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

**Ask About Selection** adds the selected text to the **Primary** Sidebar composer without sending it or replacing your draft.
Repeat with other selections to add references, then describe what to discuss or change for each file/range in your message.
Remove references individually or capture the same range again to update its snapshot.
Range labels use one-based lines and columns and exclude the end position.
Existing attachment limits and **Attach → View attachments** inspection, redaction, refresh, and pin controls apply.

Capturing a reference can start Pi but does not send a model request.
Choose **Send** to submit the remaining references with ordinary session permissions.
If Pi is busy, you can use the steering or follow-up queue when available.

The other selection-menu actions prepare a labelled read-only action above the composer:
- **Modify Selection (Preview):** enter the desired change before Send.
- **Explain Selection** and **Review Selection:** inspect the displayed default request and optionally add details.
- **Fix Selection (Preview)**, **Document Selection (Preview)**, and **Generate Tests (Preview):** inspect the displayed preset and optionally add details before generating a proposal.

The action description identifies its selected range; preview generation names that range as the replacement target and treats other references as supporting context.
**Send** combines the displayed preset with your message.
One prepared action can be active at a time; selecting another action replaces its intent while leaving other references available.
**Cancel** removes only the action, not references or text, and returns the composer to ordinary permissions.
Changing or removing the target reference invalidates the action.
A changed or closed preview target must be captured again before generation.
The complete action reference must fit within attachment limits; select less text or remove other attachments if it cannot fit.
These read-only actions wait for idle Pi and cannot use the ordinary queue, shell/slash commands, background submission, or Sessions-level new-session submission.
After Send, preview actions generate under the read-only policy and still require **Preview** before **Apply**.

Automatic inline completions are disabled by default.
Enable `pi.inlineCompletions.enabled` to request them after a typing pause.
A matching cached result can appear immediately without another request.
Otherwise, the completion reads a bounded range around the cursor for the prompt.

### Temporary passage annotations

Only the **Primary** Sidebar agent can use `vscode_annotate` in code or text documents with an open text or diff tab.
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

## Upgrade from the old extension ID

The extension ID changed from `narumi.pi-coding-agent-vscode` to `narumi.narumi-pi`.
VS Code treats them as separate extensions.
Do not keep both installed.
The release installer and `npm run install:extension` stop if the old ID is installed.
Follow these steps before using either installer, installing a VSIX manually, or installing from Marketplace:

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

Rename existing `picode.*` settings and command IDs in custom keybindings to `pi.*`; `piCodingAgent.*` settings are no longer read.
Bridge consumers must use `PI_VSCODE_BRIDGE_PORT`, `PI_VSCODE_BRIDGE_TOKEN`, and `PI_VSCODE_BRIDGE_EXTENSION`; create a new integrated terminal after reloading.
Prompt markers now use `PI_VSCODE_*`; old markers remain plain transcript text.

## Focused workflows

- **Staged review:** Run **Pi: Review Staged Changes**, confirm the bounded snapshot, then use **Pi: Show Staged Findings** to navigate immutable before/after content.
  Findings become stale when HEAD or the index changes.
- **Change review:** Run **Pi: Review Changes**, choose staged, unstaged (including untracked), all working-tree changes, or current branch versus a selected local/remote base ref.
  **Pi: Show Review Findings** navigates the latest captured result.
  No fetch or hosted PR access is performed.
- **Review findings:** Problems entries open immutable captured text, labelled with scope/time.
  The Problems row's Quick Fix/lightbulb menu offers **Ask Pi About Finding** and, only for an exact writable after-image match, **Fix Finding with Pi (Preview)**.
  Stale actions require a new review; Problems are not live diagnostics.
- **Workspace diagnostic repair:** Run **Pi: Fix Workspace Diagnostics (Preview)**, select errors/warnings in one workspace, inspect the complete captured files, and confirm transmission.
  Choose hunks, preview every selected file, then apply once.
  Diagnostic updates are observations, not test results.
- **Semantic context:** Choose **Attach → Definition / References / Callers / Callees / Document Symbols** at the active cursor.
  Inspect/redact or pin the captured context before sending; attach again for a fresh provider lookup.
  Missing providers produce a notice, not guessed results.
- **Selected edits:** On a proposal card, choose **Choose Hunks → Preview → Apply**.
  Changing the selection invalidates the preview; normal editor Undo remains available after application.
- **Worktree result import:** Start an isolated agent from **More…**.
  When it becomes inactive, choose **Review Results → Apply Selected** to import reviewed text files into the originating worktree.
- **Attachment inspection:** Choose **Attach → View attachments** to inspect the exact snapshot, text-token estimate (excluding image tokens), redact or edit it, refresh it explicitly, or pin it for later requests.
  Composer counts cover attachment text only, not your typed prompt.
  Choose **Open image preview** for a larger view.
- **Failed-test repair:** Run **Pi: Repair Failed Test (Preview)**, approve a command or provide an existing UTF-8 log, inspect the evidence, then preview and apply the repair.
- **Request checkpoints:** Choose **More… → Request Checkpoints** to inspect coverage, preview a restore, and revert covered changes.
  Checkpoints are memory-only file recovery, not a Git or conversation rewind.
- **Composer files:** Type `@` to find workspace files.
  Up/Down selects a result; Enter, Tab, or a click captures an attachment snapshot and removes only that token.
  For a path only, type `./src/` or a filename with an extension, then use Tab or click a visible result.
  Path insertion does not open or attach the file.
  Escape closes suggestions; Tab without results keeps normal focus navigation.
  Quoted tokens support spaces.
  Shell input (`!` / `!!`), slash commands, email addresses, and selected text do not trigger file completion.
- **Resource reload:** Choose **More… → Reload Pi Resources** or run local `/reload` without attachments.
  This reloads the approved foreground resources without a model request.
  To change the launch policy, [restart Pi](#pi-resources-branches-and-terminal-ownership) instead.
- **Session branches:** Choose **More… → Browse Session Tree / Fork / Clone**.
  Fork accepts user entries, including abandoned branches; clone copies the active branch.
  Navigation never requests a summary or submits a draft.
  These actions do not restore files, Git state, or external effects.
- **Direct shell:** In an idle session composer, enter `!command` to include its output in the next model prompt, or `!!command` to exclude it from model context.
  Both remain in Pi history and exports.
  Pi and installed extensions own shell permissions; pi-vscode adds no execution confirmation.
  Remove attachments; commands cannot be queued or run from the Sessions-level composer.
  Prefix a leading `!` with a backslash (`\!text`) to send literal prompt text.
  Direct shell requires Pi 1.3.0, 1.5.2, or 1.10.0 and a verified packaged policy.
- **Slash commands:** Type `/` in either Sidebar composer to list shortcuts without starting Pi.
  After connection, the list also includes extension commands, prompt templates, and skills.
  Type `/com` to find command names that contain `com`.
  Use Up/Down to select, Enter or Tab to complete, then Enter to run.
  Click to complete or press Escape to close.
  - `/new` starts a new session.
  - `/model` and `/thinking` open the existing native pickers.
  - `/settings` opens Pi Configuration; `/extension-settings` opens native VS Code extension settings.
    `/session` opens Conversation details.
    These three shortcuts do not start Pi.
  - `/skills` searches loaded skills; `/commands` searches loaded extension commands, prompt templates, and skills.
    Both commands can start Pi under the usual trust and project-resource rules.
    Selecting a result inserts its command without sending it.
    Use `/skill:` after connection to filter skills directly.
  - `/reconnect` connects to Pi and refreshes conversation history.
    Use `/reload` to refresh approved Pi resources and the command catalog without a model prompt.
  - `/compact` accepts optional instructions and compacts the current session through Pi.
    The other Sidebar shortcuts do not accept inline arguments; use their controls instead.

  Remove attachments and cancel prepared editor actions before using local commands.
  `/new` and `/resume` can switch conversations while a request runs.
  Commands cannot be queued.
  Sidebar shortcut names take precedence over duplicate Pi extension command names.
  Other TUI-only commands are not listed.
- **In-flight instructions:** When queuing is available, click the up arrow or press Enter to **Steer** after the current tool finishes.
  To send a **Follow-up** after Pi finishes responding, press Alt+Enter on macOS and Linux or Ctrl+Q on Windows (including remote WSL sessions).
  Check **Submission help** for shortcuts and **Steer** or **Follow-up** for pending messages.
  If delivery is uncertain, check history and **Restore drafts** before resending.
- **Debug questions:** Pause a Node.js debugger and run **Pi: Ask Debug Context**.
  Approve capture, choose local variables, inspect or redact the snapshot, and ask a read-only question.

File completion is local and requires a trusted, file-backed workspace matching the active Pi working directory.
It does not start Pi or send a model request.
File suggestions can be incomplete, including for some Unicode case variants such as Greek sigma.
File completion uses `files.exclude` and `search.exclude` but does not read `.gitignore`.
Add private or ignored paths to those VS Code exclusions.
Nested symlinks and non-file resources are excluded; a workspace-root alias is supported.
Dirty editor text is captured at selection time.
Inspect or redact it through **Attach → View attachments** before explicit Send.

Process-launching and mutation workflows require a trusted, file-backed workspace.
A Pi session's working directory must match the active workspace.
Open an isolated worktree in its own VS Code window before resuming its session.

## Pi resources, branches, and terminal ownership

Resource reload and tree navigation do not send a model request.
The bundled control extension uses the Pi 1.10.0 public API; earlier Pi 1.3.0 runtime evidence remains historical.

If a control is missing, conflicts with another command, or cannot handle the session tree, Pi reports an error instead of sending a model prompt.

A control operation may have changed the session even if Pi disconnected or failed to refresh.
Inspect history before repeating any uncertain operation.
Use **Restart Pi (Current Launch Policy)** for explicit recovery.

Controls require an idle, trusted, file-backed workspace matching the session's canonical cwd.
Active queues, extension dialogs, and conflicting Apply/import/restore operations block them.
Reload clears temporary extension UI and pinned context but keeps the process's project-resource decision.
A confirmed restart applies the current launch policy without replacing the persistent session or replaying a request.

Session trees support up to 2,000 entries and 100 levels.
Selected user text is limited to 50,000 characters; images are not restored into the composer.
A successful fork or navigation does not overwrite a newer draft.
Unsummarized navigation alone does not persist the selected leaf across process restart in Pi 1.3.0; submit a new branch message or use a separate fork/clone when persistence is needed.
Before Pi saves the session header, the session ID can change during recovery.
You can still import a session, but export and sharing require a saved source.

In both the Sidebar and the controlled Pi terminal, `!` and `!!` can run without confirmation unless Pi or an installed extension requires it.

**Open in Terminal** hands the **Primary** session to a terminal instead of starting a second writer.
The Sidebar writer stops, and the terminal uses the same bridge, read-only policy, and project-resource approval.
If stop cleanup is unverified, another inspection confirmation is required before launch.
Cancellation or a terminal launch failure can leave ownership held; use **Return Pi from Terminal / Recover Ownership** after checking remaining processes.
Closing a terminal is not proof that tools or descendants stopped.
Terminal ownership survives window or Extension Host reload and blocks automatic Sidebar startup.
Confirm the Return action to resume the same persistent session with the current launch policy.
An invalid record requires explicit recovery and does not resume a guessed session.
Ordinary attachments and typed drafts remain available during handoff.
A terminal process can receive the foreground bridge token; independent background/worktree agents do not.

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

Run **Pi: Sign In to Provider** or **Pi: Sign Out of Provider**, also available under **More…**.
These actions require a trusted, file-backed workspace.
The helper uses the selected Pi runtime on the workspace Extension Host and accepts only Pi **1.3.0, 1.5.2, or 1.10.0**.
Unsupported installations fail without attempting another authentication route.

The chooser lists built-in provider IDs and available API-key/OAuth methods without reading the selected credential store.
Extension-defined providers are not loaded.
After you select a provider, confirm the host and Pi store affected.
Pi writes credentials to the approved store.
Enter credentials, private configuration, and complete manual redirects only in the masked native input.
Browser/device approval opens only a validated HTTPS URL in your local browser.
Pi owns redirect state and expiry checks.

Sign-out removes Pi's stored credential, not provider access.
Environment and `models.json` credentials can remain effective.
A catalog refresh failure does not mean the credential change failed.
Restart a running Pi explicitly to refresh model availability; authentication does not change its selected model, conversation, or composer.
Check the store before retrying an uncertain sign-in.

API-key, browser, device, manual-redirect, and cancellation behavior has deterministic fixture coverage.
Live-provider and remote authorization are not validated.
The native input uses generic field labels to avoid forwarding potentially sensitive provider prose; provider-specific configuration flows can require Pi's own terminal UI.
This is not a claim of all-provider native authentication support.

## Session transfer and sharing

Use **Pi: Export Session**, **Pi: Import Session Copy**, or **Pi: Share Session**, also available under **More…**.
Stop active work first.
JSONL operations require the isolated helper with exactly Pi 1.3.0, 1.5.2, or 1.10.0; no UI transcript is used as a session backup.
Pi 1.10.0 can defer creation of its session directory until the first save.
The directory must exist before the extension can verify the session location.

- **HTML export:** Pi's existing renderer, including the complete entry tree and abandoned branches; up to 32 MiB.
- **JSONL export:** Pi SDK active-branch semantics at the captured active leaf; up to 32 MiB.
  This is not a full-tree backup.
- **JSONL import:** Complete Pi v3 tree, same canonical working directory, at most 50,000 entries, 8 MiB per line, 32 MiB per file.
  Legacy/future versions, malformed references, unsupported entries, unsafe paths and links are rejected.
  Images allow 5 MiB each and 25 MiB total.
- **GitHub share:** Reviewed active-branch JSONL, at most 2 MiB, through the authenticated `gh` CLI on the Extension Host.
  No automatic destination choice or upload.
- **Radius share:** Blocked: no verified public artifact-upload contract in Pi 1.3.0.
  No private endpoint is used.

Choose a new filename for each local export; existing files are not replaced.
Import creates a copy in Pi's configured session directory, which may differ from the source file's folder.
Pi can append initialization metadata to the copy.
Source files are unchanged.
If activation fails or you cancel it, the copy remains available.
Verify the active session before selecting the copy manually.

If the file or active branch changes, prepare the JSONL export or share again.

Sharing preparation is network-free.
Inspect the exact read-only JSONL payload, optionally replace a literal in string values using masked input, and inspect again after each change.
Confirm the upload separately to create a non-public GitHub gist from the inspected payload.
A non-public gist is **not confidential storage**: anyone with its link can read it.
Images, `!!` shell entries, tool arguments/output, thinking signatures, and custom metadata can contain secrets even when hidden in the conversation.
Redacted JSONL can become non-resumable.
Delete remote copies separately on GitHub; deleting local history does not remove an upload.
Unknown upload completion is never retried automatically.

## Panel content

Look for Pi extension status in **More… → Conversation details → Extension status** and plain-text widgets above or below the composer.
Treat these as extension-provided text, not verified identities, permission prompts, or host controls.
The public RPC contract was checked against Pi 1.3.0.

Extension UI is memory-only.
A new session, client replacement, disconnect, or extension disposal clears it.
After an invalid or oversized update, the previous value can remain visible.

Expand **Thinking** to read any thinking text the provider makes available.
Redacted blocks show an unavailable-content label; signatures and hidden reasoning are never displayed.
This display does not change the **Thinking** level or guarantee that a provider returns thinking.

Thinking shares the [history limits](#conversation-controls) with message text.
Thinking is not saved in VS Code workspace storage, added to prompts, or parsed as an edit proposal.

Tool calls start collapsed.
Expand it to inspect its status, input, output, and errors.
Tool payloads are not saved in VS Code workspace storage; Pi session history has its own retention.
**Earlier history** cannot recover truncated tool details.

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

Run **Pi: Extension Settings** or choose **Extension Settings** in the Pi view title's **⋯** menu.
This opens native VS Code Settings for the extension without starting Pi.

Select the native settings scope before editing; available User, Workspace, folder, language, and remote-user targets depend on the window and each setting's declared scope.
**Reset Setting** removes the selected target's override; another effective override can remain.
See [VS Code Settings](https://code.visualstudio.com/docs/configure/settings#_settings-editor) for native controls.

Choose **Pi Configuration** in the same menu to [edit Pi files](#native-pi-settings-and-mcp).
Save each row explicitly there, unlike the automatic saves in native Settings.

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

Run **Pi: Pi Configuration** and select **Global Pi** or **Project Pi** under **Save to**.
Use its **Open Extension Settings** action for extension settings.
Expand **File locations and precedence** for scope details.
Use **Advanced** for the native Pi settings and MCP management dialogs.

Enter provider and model IDs manually, including custom IDs.
This page does not check model availability or read credentials to suggest IDs.
Enter scoped model patterns in order, one per line.
These patterns are not access control.

To change an inherited value, choose **Set global override** or **Set project override**.
Neither saved values nor drafts necessarily match the running session.
Choose **Save** to write an override, even when its value matches the inherited one.
**Discard changes** removes the local draft without changing saved files or removing a saved override.

To restore inheritance, choose **Remove global override** or **Remove project override** from the row menu.
Only that scope's saved override is removed.
Drafts remain separate by native scope and setting and survive failed saves and scope changes.
If a draft is stale, **Reload row** discards its edits and reads the latest value before you edit again.
**Reload saved values** preserves unrelated drafts and does not reload Pi resources.
Closing the panel discards these drafts.

For MCP servers, you can save or reset the enabled state and exposure at the selected scope.
Project metadata overrides preserve inherited transport and credentials.
Configured state is not connection evidence; connection state remains **unknown**.
The form does not receive raw configuration files, MCP commands, URLs, arguments, environment or header values, or OAuth objects.

Global Pi uses the Extension Host's `~/.pi/agent`, or `PI_CODING_AGENT_DIR` when set.
Project Pi uses `.pi` in the first workspace folder, even in multi-root workspaces.
Remote windows use the remote Extension Host's paths.
Native controls require a trusted, file-backed workspace, including for Global Pi.

The first explicit override save creates only the required `settings.json` or `mcp.json` and missing Pi directories.
Opening the form or resetting an absent override creates nothing.
Project overrides stay **inactive** while project-resource approval is off.
Use **Review project approval setting** to inspect `pi.approveProjectResources` in VS Code Settings.
Opening that setting does not change approval, trust, or runtime state; editing Pi files does not activate or approve project resources.

**Save** changes files only, not running sessions.
Choose **Restart Pi…** and confirm to use the current launch policy.
Cancellation or failure retains saved files and drafts; failure reports runtime uncertainty and requires inspection before retry.
Resumed-session values and VS Code launch overrides can still take precedence after restart.

- **Pi: Open Native Pi Settings** opens native dialogs for Global Pi or Project Pi `settings.json` overrides.
- **Pi: Native Runtime Controls (Global Save)** changes queue grouping, auto-compaction, or auto-retry for idle foreground Pi and requests a **Global Pi** save.
  An acknowledgment does not verify disk persistence; retry state has no public read in Pi 1.3.0.
- **Pi: Manage Native MCP Configuration** lets you add, edit, or remove servers without connecting to them.
  The explicit approved CLI diagnostic connects all enabled file-configured servers separately from the current session.
  Interactive management and authentication stay in Pi's controlled terminal after native `/mcp` ownership is verified.
- **Pi: Apply Saved Native Configuration (Reload Resources)** reloads resources but does not apply startup model preferences.
  A failed apply retains the saved file and reports that active state is not verified.

Opening the form or native dialogs does not start Pi or connect to servers.
Saving does not install packages, connect servers, or approve project resources.
Common edits require a trusted file-backed workspace, bounded regular canonical files and fresh revisions; unrelated members remain unchanged.
Both existing `settings.json` and `mcp.json` files have an explicit advanced native editor action with a warning.
It uses normal VS Code Save and backups, not the bounded control workflow.
For an absent file, save an override through the common controls first.
See [Native configuration contract](native-configuration.md) for persistence, CLI trust differences, safe-write limits and upstream API gaps.
Native MCP tools can already be inherited from Pi; this management surface does not replace Pi's MCP client or add a permission policy.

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

Key operational limits:

- Persistent Pi responses are limited to 64 MiB per RPC line, bridge messages to 1 MiB, and one-shot Pi output to 5 MiB.
- Attachments allow 8 items and 400,000 total text characters, including up to 5 images of 5 MiB each.
- Each Git review supports up to 100 text files, 100 KB per side, 400 KB of retained text, a 200 KB diff, and a 45-second capture deadline.
  Unsupported files remain explicitly not reviewed.
- Semantic lookups return at most 50 locations with a five-second provider deadline.
  Attachments include at most 20 excerpts of 4,000 characters each, within the existing attachment limits.
  Language providers can activate third-party extensions and require workspace trust.
- Workspace diagnostic repair selects at most 100 errors/warnings in 20 files, 100,000 characters per file and 400,000 serialized characters per request/response.
  Existing dirty buffers are included; other document text must match safely captured disk bytes.
  Unknown paths, symlinks, stale/read-only targets and unverifiable text encodings are rejected.
  One workspace edit supports native Undo.
- Failed-test repair accepts an executable and argument array, not a shell expression.
  Runs stop after 60 seconds, output is capped at 256 KiB, and repair is limited to two attempts.
  Apply asks for save/rerun approval and revalidates the source before changing its buffer; cancellation or rejected workspace aliases leave no repair to save later.
- Checkpoints keep up to 20 requests in memory and restore only deterministically observed edits to captured regular text files.
  Overlapping interactive requests and later operations from another owner conservatively invalidate restoration, without dropping failed-restore snapshots.
  Direct-shell effects are non-restorable.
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

The bridge provides `vscode_context`, `vscode_code_context`, `vscode_open_file`, and `vscode_notify` for sidebar sessions, concurrent editor sessions, and sidebar **Open in Terminal** handoffs.
Each additional session uses its own authenticated bridge.
Only Primary sets the bridge environment for future integrated terminals.
The additional `vscode_annotate` tool is restricted to the **Primary** Sidebar session and requires separate private authorization.

A new ordinary integrated terminal inherits the authenticated bridge environment and bridge path, but plain `pi` does not load the bridge.
The following commands require a separately available external Pi; the bundled runtime does not add `pi` to PATH.
Load the bridge explicitly when you need these tools:

```bash
pi --extension "$PI_VSCODE_BRIDGE_EXTENSION"
```

In PowerShell, use `pi --extension $env:PI_VSCODE_BRIDGE_EXTENSION`.

Other Pi extensions can use `pi.events` to send an allowlisted `vscode:request` and receive a correlated `vscode:response` or `vscode:event`.

Session replacement or resource reload cancels pending requests without replay.
Intentional cleanup does not emit `vscode:disconnected`; active connection failures do.

`vscode_code_context` uses one-based line and column input and returns zero-based ranges.
It provides metadata only; read the file separately for source text.
The tool is not loaded by independent background/worktree agents.

VS Code extensions in the same Extension Host can activate `narumi.narumi-pi` and call its exported `broadcast(event, data)` API.
Broadcast targets Primary's existing integration, not the selected auxiliary conversation.
