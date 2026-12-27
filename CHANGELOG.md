# Changelog

## 0.13.0

### Minor Changes

- [#177](https://github.com/narumiruna/pi-vscode/pull/177) [`a282a65`](https://github.com/narumiruna/pi-vscode/commit/a282a65fae083ffb32f4ccd2e33b79452b3b9d14) Thanks [@narumiruna](https://github.com/narumiruna)! - Use the last selected Sidebar conversation or Pi editor tab for Ask Pi and other session commands.
  You can close any Sidebar conversation, including the first one.
  Switching conversations keeps active requests, proposals and terminal recovery with their original session.

### Patch Changes

- [#177](https://github.com/narumiruna/pi-vscode/pull/177) [`0a14629`](https://github.com/narumiruna/pi-vscode/commit/0a146298c7300b5a2cdeaaf9ef226510fd9c372d) Thanks [@narumiruna](https://github.com/narumiruna)! - Show the session name or first user message in the Sidebar and Switch Session picker instead of a numbered label.

## 0.12.4

### Patch Changes

- [#175](https://github.com/narumiruna/pi-vscode/pull/175) [`5761dce`](https://github.com/narumiruna/pi-vscode/commit/5761dce78fa16351919b16b03c84056561cfdbf6) Thanks [@narumiruna](https://github.com/narumiruna)! - Fix Pi startup and reconnect failures in projects where Pi has not yet created the session directory.

## 0.12.3

### Patch Changes

- [#172](https://github.com/narumiruna/pi-vscode/pull/172) [`fafa34a`](https://github.com/narumiruna/pi-vscode/commit/fafa34ad0f5c57c20a5990fe03c88bfc8127f436) Thanks [@narumiruna](https://github.com/narumiruna)! - Stop pending previews and edits when a proposal is cleared during validation.
  Require every selected diff to open successfully before applying the previewed changes.

- [#171](https://github.com/narumiruna/pi-vscode/pull/171) [`11ab738`](https://github.com/narumiruna/pi-vscode/commit/11ab738b2c3f593ae54e06ec15237c105e4b259b) Thanks [@narumiruna](https://github.com/narumiruna)! - Recheck Git snapshots before sending review requests to Pi.
  Reject stale requests and findings when the Primary Pi client restarts, even if the session ID stays the same.

- [#165](https://github.com/narumiruna/pi-vscode/pull/165) [`fcffa94`](https://github.com/narumiruna/pi-vscode/commit/fcffa94ded07dfd2e543c9a688f60be83c77b61a) Thanks [@narumiruna](https://github.com/narumiruna)! - Update bundled Pi to 1.10.0 and use patched versions of `minimatch` and `semver`.
  Keep VS Code 1.146.0 support and the existing Pi 1.3.0 and 1.5.2 helper and direct-shell contracts.
  Update the Markdown and diagram renderers.

- [#173](https://github.com/narumiruna/pi-vscode/pull/173) [`33ed9ad`](https://github.com/narumiruna/pi-vscode/commit/33ed9ad06727b0b2cf30775a50e1773d61c7454d) Thanks [@narumiruna](https://github.com/narumiruna)! - Return focus to the composer when Ask About Selection adds another reference to the same conversation.
  Prevent queued instructions from reaching a replacement request.
  Recheck the workspace and session after reserving a writer so that a stale selection cannot start or switch Pi.

## 0.12.2

### Patch Changes

- c68e713: Fix Sidebar prompt submission and checkpoint results on Windows when the workspace path uses a lowercase drive letter.

## 0.12.1

### Patch Changes

- 74b5021: Use icon-only **Stop** and **Steer** controls while Pi responds.
  Keep **Follow-up** available by keyboard and show its shortcut in **Submission help**.

## 0.12.0

### Minor Changes

- 79ed145: Add **Pi: New Worktree in New Window** to the Pi Sidebar and Command Palette.
  In a trusted local Git workspace, Pi generates a branch name and creates a worktree through VS Code’s built-in Git extension.
  Pi opens the worktree in a new window without switching the original workspace.

### Patch Changes

- 5352eef: Open new and saved Sidebar sessions without asking for confirmation.
  Sessions still share workspace files.
  Opening a separate editor session still requires confirmation.

## 0.11.3

### Patch Changes

- 5971bbb: Keep the Extension Host responsive while Pi captures a workspace checkpoint for an ordinary request.
  **Stop** cancels a pending capture before Pi sends the prompt.
- 48d9add: Refresh saved sessions in the background and verify large request checkpoints without blocking the Extension Host.
  Return cached inline completions immediately and narrow file searches before applying the result limit.
  Reuse history windows when possible, load Mermaid on demand, and preserve unchanged code and diagram blocks during streaming.
- 9f9c58c: Show status icons before session titles in the Pi Sidebar.
  The **Running** ring rotates unless reduced motion is enabled.
  Tooltips and screen readers still provide the status name.
- 0fd6fbf: Update only the active reply while text streams in Sidebar and editor conversations.
  Keep earlier messages in place to reduce rendering work and webview traffic.

## 0.11.2

### Patch Changes

- db7fa5c: Remove the duplicate π icon from reply headings but keep the **Pi** label.

## 0.11.1

### Patch Changes

- f1bae0a: Show the `/skill:` command and its arguments instead of expanded XML in titles for unnamed saved sessions.

## 0.11.0

### Minor Changes

- 1fab7f6: Open up to eight editor sessions alongside the Sidebar with **Pi: New Concurrent Session** or **+** in the Pi view title.
  Confirm that sessions share workspace files without isolation.
  - **Panels:** Each has its own RPC process, transcript, draft, attachments, queue, model, thinking level, and **Stop** control.
    Hiding a panel keeps it running.
    Closing it stops only its runtime and preserves saved sessions.
    Reloading the window does not reopen panels or restart their runtimes.
  - **Sidebar workflows:** Global workflows, terminal handoff and recovery, restart, and annotations remain Sidebar-only.
    Shared draft recovery still requires consent.
    Security and storage limits are unchanged.
  - **Workspace identity:** Bind aliases and reconnects to the selected workspace.
    Reject startup, reconnects, and ordinary prompts if the original folder or canonical root changes.
  - **Cleanup:** Allow only one writer per session file in a window.
    Wait for all detached cleanup to finish before releasing slots.
    If cleanup is unverified, hold the slot and writer claim and block exclusive operations until window reload.
    Ordinary agents can still share the workspace, but checkpoint attribution is uncertain.
    Block checkpoint restoration after conflicting activity.
  - **Recovery:** Preserve accepted queue entries after prompt failures.
    Keep separate snapshots of queued instructions and attachments during uncertain recovery, even for identical messages.
    Track draft ownership in memory so late acknowledgements cannot clear another view’s draft.
- 859543d: Keep independent Sidebar conversations running while switching sessions or starting new work.
  - **Session limits:** Sidebar conversations and editor panels share eight slots in addition to Primary.
    Require confirmation that sessions share files.
    **Close Session** asks before closing an auxiliary Sidebar session without deleting it.
  - **Conversation state:** Retain each conversation’s transcript, draft, attachments, queue, model, thinking level, **Stop** control, and session-bound input dialogs.
    Keep auxiliary activity, unread status, transcripts, and restore references in memory only.
    Reload does not restore auxiliary sessions or replay queues.
  - **Activity:** The host tracks activity and unread results.
    Wait for history and final shell output before marking results as read.
    The visible conversation must follow the latest output and display the exact result.
    Resend retained images on selection and restore them when the renderer is ready.
  - **Navigation:** Keep rows usable after cancelled or rejected navigation.
    Initialize native session discovery on cold starts and use the latest scan for the selected session.
    Keep the native cycling order after loading saved sessions and skip editor-owned sessions.
    Native selection reveals hidden Sidebar conversations.
    Browsing **Sessions** preserves checkpoints.
  - **Local actions:** Handle `/new` and `/resume` locally while busy without queuing them.
    Open settings and details before checking request eligibility.
  - **Drafts:** Bind composer updates and sends to their session so late reports cannot move text into a replacement session.
    Keep host checks for stale draft context across view recreation and background submission.
    Track accepted submissions after renderer disposal and clear restored text only on exact host confirmation.
  - **Safeguards:** Keep global integrations on Primary.
    Retain single-writer checks, exclusive mutation locks, checkpoint protections, and restrictions after unverified cleanup.
    Draft recovery still requires consent and respects storage limits.
- e1f9034: Update bundled Pi to 1.5.2 and refresh renderer and development dependencies.
  Require VS Code 1.146.0 to match the updated API declarations.
  Restrict isolated helpers and direct-shell discovery to the verified Pi 1.3.0 and 1.5.2 contracts.

## 0.10.1

### Patch Changes

- 1ff925b: Use the available Sidebar height for recent sessions instead of limiting the list to three entries.
  Keep the composer and **View all** search accessible while the list scrolls.

## 0.10.0

### Minor Changes

- 46f79ae: Add Sidebar slash shortcuts for sessions, models, thinking levels, settings, and command or skill discovery.
  Show local suggestions before Pi connects and label loaded resource types.
  Preserve newer drafts when a picker result arrives late.

## 0.9.4

### Patch Changes

- cb7f179: Raise the persistent Pi RPC line limit from 5 MiB to 64 MiB for large active-branch histories.
  Reject larger frames with safe diagnostics.
  On fatal errors, stop decoding immediately and release retained input.
  During bounded cleanup, ignore stdout and block new commands and dialog replies.
  History failures preserve session references and files without starting a session or replaying requests.
  Transcript, bridge, one-shot output, attachment, and session transfer limits are unchanged.

## 0.9.3

### Patch Changes

- e2d893f: Start a new session automatically if the remembered session file is missing.
  Show a recovery notice in the Sidebar instead of asking for confirmation.
  Leave existing session files unchanged.
- 4bc355d: Use **Ask Pi** or **Ctrl+Alt+A** (**Cmd+Alt+A** on macOS) to add editor selections as removable message references.
  Keep the current session and draft, preserve multiple selection ranges, and send only on explicit submission.
  Other selection-menu presets use the same composer with **Send** and **Cancel**.
  Retain read-only generation, source and session checks, and Preview/Apply.

## 0.9.2

### Patch Changes

- 38db7c9: Show inherited values as read-only in **Pi Configuration**.
  Keep **Save** actions in place and allow users to discard local drafts or remove overrides at the selected scope.
  Group **Model**, **Behavior**, and **MCP** controls, retain manual provider and model ID entry, and move native management dialogs to **Advanced**.
  Add a fixed Settings link for project approval and a separate restart action that requires confirmation.
  Saving does not apply changes automatically.
  Cancellation or failure preserves saved files and drafts.
- a727ada: Add searchable session switching and shortcuts for the previous and next sessions.
  Keep the cycling order stable and check each transition before switching.
- 687b247: Move **Extension Settings** and **Pi Configuration** into the Pi view title’s overflow menu and remove the standalone settings button.
  Rename the link in **Pi Configuration** to **Open Extension Settings**.
  Command IDs, configuration scopes, and save behavior are unchanged.

## 0.9.1

### Patch Changes

- 3ad1f9a: Fix startup after an upgrade or reload when an older version remembered a session path before Pi wrote the file.
  Remember only saved sessions and offer explicit recovery if the file is missing.
  Leave existing session files and external executable overrides unchanged.

## 0.9.0

### Minor Changes

- bf9a978: Bundle Pi 1.3.0 as the default runtime.
  No separate Pi or Node.js installation is required.
  Reuse the workspace Extension Host’s existing Pi configuration, credentials, resources, and sessions.
  Preserve nonempty `pi.executablePath` overrides, including a saved `pi` command.
  Resetting an override uses the next effective override or bundled Pi.
  Extension releases update bundled Pi.
  If bundled files are missing or invalid, startup fails without searching `PATH`.

### Patch Changes

- bc1cb13: Open native VS Code Settings from **Pi: Open Settings** or the Sidebar gear.
  Group the 11 existing settings under **General**, **Permissions**, and **Editor**.
  Move Pi file controls to a single **Pi Configuration** panel, available through **Pi: Open Pi Configuration**.
  Show **Save** only for rows with drafts or unresolved operations.
  Put **Reset override** and **Reload row** in a compact menu with explicit recovery for stale drafts.
  Require explicit, guarded file saves separate from runtime **Apply**, restart, project approval, and MCP connections.
  Existing native settings and MCP management commands are unchanged.
- 5b1bfd3: Add a scoped **Pi Configuration** form for eight common native settings and controls for MCP enablement and exposure.
  Label inactive projects, require explicit saves and resets, and guard file writes.
  Validate the data sent to the browser and exclude native snapshots and sensitive MCP fields.
  Saving does not apply runtime changes, restart Pi, or check connections.

## 0.8.1

### Patch Changes

- a6940af: Show tool calls between assistant responses in conversation order instead of in a separate activity group.
  Collapse calls initially and preserve manual choices during updates.
  Restore retained calls from Pi history without caching tool payloads in VS Code workspace storage.
  Use **Earlier** to reach answers when inline calls fill the history window.
- ef5af91: Show temporary Pi explanations in read-only comments below code and in the **Comments** panel.
  Keep whole-line highlights and hovers.
  Group threads by the last line of each range, with **Pi annotation** as the label and **Pi** as the author.
  In **Pi Settings → Editor**, set `pi.annotations.initialState` to collapse or expand new and replacement annotations.
  The default is collapsed.
  Existing threads and shared Comments settings are unchanged.
  VS Code may open the panel and change the layout or scroll position.
  Comments settings can hide the widgets.
  Authorization, stale-content checks, limits, results, and clearing rules, including thread disposal, are unchanged.
- 851c16a: Rename **Pi Files** to **Pi Configuration** in Pi Settings.
  Clarify that this category edits Pi settings and MCP configuration at **Global Pi** or **Project Pi** scope.
  Restore the selected category even if it was saved under the old name.
- 0ec9bd0: Add **Pi Files** to Pi Settings with **Global Pi** and **Project Pi** editors for `settings.json` and `mcp.json`.
  Create missing files only when the user saves an override.
  Keep native configuration in host dialogs, allow edits to inactive project MCP entries, and add an advanced MCP file editor.
  Saving does not restart Pi or connect to servers.
- 3c5f308: Show safe operational diagnostics in **Output → Pi**.
  Replace the modal dialog with **Show Output** and keep results and recovery instructions in the Sidebar.
- 5d073ae: Preserve scroll position, text selection, and completed rich content as messages arrive.
  Use the VS Code clipboard for tool **Copy** buttons and keep text pasted with images.
  Retain drafts until Pi accepts them, preserve IME commits, and prevent late send acknowledgements from taking focus from the transcript.
  Attach message elements before rendering diagrams so later messages do not discard pending diagrams.

## 0.8.0

### Minor Changes

- c857c44: **Permission change:** Pi and installed extensions now control tool and shell permissions.
  **Without a permission policy, tools and commands can run without confirmation.**
  Sidebar and controlled-terminal `!` and `!!` commands no longer require separate pi-vscode approval.
  - Remove `pi.agent.confirmToolCalls`, `PI_VSCODE_PERMISSION_MODE`, the packaged `pi-permission-gate`, and the shell approval handshake.
  - Keep Pi-requested dialogs, Workspace Trust, project-resource approvals, read-only proposal enforcement, Preview/Apply, stale-content checks, and other workflow confirmations.
  - Check direct-shell compatibility with Pi 1.3.0 through read-only sentinel version metadata without running a probe.
    Earlier validation records remain historical evidence.

### Patch Changes

- c2c20ae: Simplify the Marketplace overview with installation steps, feature-specific Pi requirements, edit-permission limits, and offline Sidebar screenshots.
  Link to detailed usage and development guides.
- 6e4b4c0: Collapse completed tool calls while Pi works, preserving manual choices.

## 0.7.1

### Patch Changes

- 78dc255: Move search limits for unloaded history from a persistent notice to the expanded **Find text** controls.
  Keep loading, position, truncation, error, and recovery messages in their existing locations.

## 0.7.0

### Minor Changes

- e3c1089: Require VS Code 1.140.0 or newer and update `@types/vscode` to 1.140.0.
  Versions 1.106–1.139 are no longer supported.

### Patch Changes

- d7c909b: Fix a Pi 1.3.0 crash when starting a Sidebar conversation.
  Dispose of outgoing bridge callbacks before the session API becomes invalid and cancel pending event-bus requests without replay.

## 0.6.3

### Patch Changes

- 56810c9: Keep one fixed status area above the composer in **Sessions** and conversations.
  Reserve a blank line when idle instead of showing **Ready** or a dot.
  Let long messages and recovery buttons wrap.
  Prioritize problems, submission blockers, progress, then results other than **Ready**.
  Keep empty-input help accessible without a visible hint or duplicate screen-reader announcements.
  Preserve **Stop**, recovery checks, separate safety notices, and the positions of tools, background cards, and extension widgets.

## 0.6.2

### Patch Changes

- b49a473: Simplify the Sidebar composer with one button for the model and thinking level and an attachment icon.
  Move help, text draft recovery, session details, context usage, and extension status into **Conversation details**.
  Hide idle hints and **Ready** while keeping blockers, recovery controls, and foreground progress visible.

## 0.6.1

### Patch Changes

- 27cdc11: Move conversation search and history navigation to accessible header icons.
  Move **Word wrap** to **More… → Conversation display** and show its **On** or **Off** state.
  Remove the transcript toolbar and collapse search details until requested.
  Source text and history limits are unchanged.

## 0.6.0

### Minor Changes

- 3b1ba05: Add the foreground-only `vscode_annotate` tool for temporary highlights and plain-text explanations in open code and text documents.
  Add **Clear Annotations** and invalidate annotations on edits and session changes without modifying files or moving editor focus.

## 0.5.3

### Patch Changes

- 68a1d8d: Fix **Ask About Selection** opening **Sessions** instead of the active conversation when the Sidebar first loads.
  Retain the latest host navigation until the webview is ready without delaying or repeating the Pi request.

## 0.5.2

### Patch Changes

- ca87a42: Show submission blockers beside the composer.
  Add navigation to the latest output, capability-based file hints, and stable, accessible message headings.
  Group native session actions and add a code-wrapping toggle.
  Search conversations locally within set limits and browse earlier or latest history without model calls or changes to permission and edit checks.
- ca87a42: Add opt-in recovery for workspace text drafts with storage limits and explicit **Restore** and **Discard** actions.
  Exclude attachments and extension dialogs from storage.
  Recovery never sends requests or replaces newer composer text.
- b6a8a86: Keep the **Sessions** composer available after Pi accepts local reload and compaction commands.
  Resume saving newer draft text after acceptance or rejection.
  Exclude the decorative Pi mark from screen-reader heading navigation.
  Document verified draft storage paths for desktop profiles and web-remote browsers.

## 0.5.1

### Patch Changes

- e78c52c: Reduce CPU use when processing fragmented RPC and bridge frames.
  Skip rebuilding hidden session lists during streaming.
  Frame limits, session controls, and security checks are unchanged.
- 1ab54de: Fix the black Pi editor-title button on dark themes.
  Use separate light and dark SVG icons with explicit foreground colors.

## 0.5.0

### Minor Changes

- a58195d: Add direct shell commands from the idle composer with approval and the verified Pi 1.3.0 public contract.
  Limit output, display it as inert text, label context and history, and support shell-specific cancellation.
  Mark shell activity as non-restorable in checkpoints.
  Reject attachments, queues, stale approvals, and conflicting operations.
  If completion is uncertain, disconnect without replay.
- d0896c8: Add approved resource reload, controlled restart, and bounded session-tree browsing with fork, clone, and navigation without summaries.
  Allow explicit terminal handoff without changing policy.
  Reject stale or conflicting controls and disconnect without replay if the outcome is uncertain.
  Document the RPC and TUI compatibility limits.
- 39e3286: Add isolated Pi 1.3.0 provider authentication, validated same-workspace JSONL import, active-branch export, and reviewed sharing through non-public GitHub gists.
  Credentials stay in Pi and `gh`.
  HTML export still includes the full tree.
  Block Radius sharing until a public transport is available.
- f298d62: Suggest local workspace files in the Sidebar composer.
  Select an `@` result to capture an attachment for inspection, or press **Tab** on a visible suggestion to insert the path without reading the file.
  Completion uses a bounded, cancellable workspace search without model requests.
- f3d36f0: Add separate native Pi settings and MCP controls with scoped, revision-checked edits, explicit runtime and global save controls, and approved, bounded MCP CLI diagnostics.
  Passive views start no processes.
  Keep authentication in Pi’s controlled terminal and distinguish saved settings from active settings.
  Document public API limits on live scoped models and authoritative MCP state.
- d4c4aa4: Show bounded Pi extension status text and keyed text-array widgets above or below the composer.
  Keep both separate from host status, warnings, and **Stop**.
  Clear both when the foreground runtime or session changes.
- 9b3b6d6: Show provider-visible thinking in collapsed **Thinking** sections during Sidebar streaming and history refresh.
  Label redacted content and exclude signatures.
  Limit thinking content and keep it separate from answers, proposals, and VS Code workspace storage.

### Patch Changes

- 1a52a31: Support native multiline Pi extension editors with a privacy confirmation for non-secret input on each use and dedicated **Submit** and **Cancel** commands.
  Bind replies to the originating process and session, limit requests, and enforce local deadlines.
  Keep timed confirmations available for review in read-only native documents.
- adbb5fb: Fix session transfers when temporary directories use path aliases.
  Validate large images within the supported limits without regular expression stack errors.
  Let native settings and MCP controls ignore unrelated missing files while retaining configuration editor checks.
- 2c5d2d9: Align native settings labels and internal Bash, authentication helper, and session transfer names with Pi core terminology.
  Distinguish extension views and controllers from SDK types.
  Preserve command IDs, settings, stored keys, and protocol fields.

## 0.4.0

### Minor Changes

- 92911ff: Add a **Pi Settings** editor tab with **General**, **Permissions**, and **Editor** categories.
  Open it from the Command Palette or the Pi view title gear without starting Pi.
  Show inherited values, support explicit User and Workspace saves and scoped resets, and check for external changes.
  Launch settings do not affect running sessions.
  Align VS Code types with the 1.106.0 minimum to retain VSIX compatibility checks.

### Patch Changes

- 3f7704c: Allow users to retry failed automatic settings saves.
  Report a full settings queue so rejected saves and resets do not leave rows disabled.
- e356b3a: Launch standard Windows npm Node shims without a shell.
  Preserve literal arguments and use the child process’s final `PATH` and working directory.
  Reject unsupported batch wrappers.
  Report uncertainty after bounded cleanup rather than assuming that shell exit means Pi stopped.
  Keep foreground cleanup warnings visible during session deletion and failed startup cleanup.
- 6b83219: Add Marketplace keywords for editing, reviews, diagnostics, documentation, and tests.
  Replace the **Programming Languages** and **Machine Learning** categories with **Testing**.
- 7912c8a: Clarify Sidebar attachments, model and thinking settings, runtime notices, and actions during a request.
  Add visible **Next** and **After this** controls, contextual submission help, copyable session details, full-image thumbnails, and responsive reading and composer layouts.

## 0.3.1

### Patch Changes

- 3df5fa3: Remove unused prompt and file-version code, reuse transcript transformations, and simplify background startup without changing behavior.

## 0.3.0

### Minor Changes

- f681af5: **Breaking change:** Rename the `picode` prefix to `pi` for settings, commands, views, storage keys, and virtual document schemes.
  Remove the `piCodingAgent` settings fallback.
  Rename bridge and permission environment variables and prompt markers to `PI_VSCODE_*`, and rename bundled Pi resources.

  **Upgrade:** Update settings, custom keybindings, and bridge consumers.
  Reload VS Code and open a new integrated terminal.

  Cached extension state does not migrate.
  Persistent Pi session files, the package name, and the extension ID are unchanged.
  Old transcript markers remain plain text.
  Cleanup still supports the exact legacy global bridge paths.

### Patch Changes

- a22d44d: Avoid repeated prefix scans for escaped math delimiters.
  Preserve Markdown formatting after unmatched currency amounts.
- 9e31170: Keep the compact thinking picker and **Send** button inside narrow Sidebar composers.

## 0.2.0

### Minor Changes

- 04ca99b: Render Markdown tables and task lists, highlighted code, LaTeX math, and bounded Mermaid flowcharts and sequence diagrams in the session panel.
  Use bundled offline assets and fall back safely to source text.
- af34e2f: Add slash-command suggestions to the chat composer.
  Run extension commands, prompt templates, skills, and `/compact` without prompt wrappers.
  Treat handled commands as successful requests without an assistant response.
  Disable **Retry** after completion, finish change tracking, and keep history recovery separate from command execution.

## 0.1.0

### Minor Changes

- 14061fc: Add trusted language-provider context attachments and the foreground-only `vscode_code_context` bridge tool.
  - **Git review:** Review immutable snapshots of staged, unstaged, working-tree, and branch changes.
    Show captured findings in **Problems** with guarded **Ask** and **Fix** actions.
    Preserve staged-review commands and VS Code 1.106 compatibility.
  - **Diagnostic repair:** Review bounded multi-file proposals, select hunks, and inspect native diffs before applying one explicit workspace edit.
    Report observed diagnostic changes after the edit.
  - **Semantic context:** Preserve checkpoint attribution and sort results by numeric source position before applying result and excerpt limits.
    Semantic context and diagnostic repair support workspace-root aliases but reject nested symlink targets and retargeted repair roots.
  - **File checks:** Preserve aliased editor buffers when fixing findings and reject content changes during write checks.
    Before reading worktree snapshots, reject changed parent directories and recheck canonical path containment and open-file bounds.

### Patch Changes

- 5de3da6: Add Changesets versioning and release metadata, including these pending changes:

  **Sessions and navigation**
  - Move **Pi Chat** to the Secondary Sidebar by default and add a Pi button to the editor title toolbar.
    Secondary Sidebar contributions require VS Code 1.106 or newer.
  - Add a workspace **Sessions** list with quick switching, searchable **View all**, a new-session composer, and a conversation view with **Back to Sessions**.
  - Move connection, session, and context status below the composer.
    View and change the thinking level in the Chat header using levels the model supports.
  - Add **Delete Session** to move the current saved session to Trash and start a new session after confirmation.
    If Trash is unavailable, preserve remote conversations unless the user confirms permanent deletion in a second dialog.

  **Conversation and attachments**
  - Fit Pi Chat into narrow Sidebars with a compact header, native Quick Pick actions, and attachment chips.
    Add reconnect, cancellation, and history recovery controls.
    Serialize submissions and preserve drafts across retries.
  - Place foreground tool activity after its response in the conversation.
    Compact the empty composer, normalize inline-code sizing, and consolidate cancellation, status, and error controls.
  - Paste images with **Ctrl/Cmd+V**.
    The client and Extension Host check MIME type, Base64 data, count, size, and model support.
    Wait for pasted images to load before submission.
  - Show compact, labeled thumbnails with preview and removal actions.
    Use responsive grids and a keyboard-accessible modal preview.
    Preserve scroll position while images decode.
  - Keep context chips and validated thumbnails on the original user message across history refresh and session restore.
    Label images whose bytes are unavailable.
  - Limit one-shot transcript image delivery and process history newest first within an aggregate limit.
    Remember browser rejections without persisting Base64 payloads.
  - Inspect, edit, redact, explicitly refresh, or pin attachments in memory.
    Show heuristic estimates and consume drafts and attachments only at the submitted revision.
    Preserve edits and attachments added while a background or worktree agent starts.

  **Review, repair, and debugging**
  - Add confirmed read-only staged Git review with navigation to immutable findings, stale-index detection, and explicit reports of skipped files.
  - Offer **Fix with Pi** for red and yellow diagnostics through the lightbulb menu, editor toolbar, and **Ctrl/Cmd+I**.
    Show contextual diff previews.
    Away from diagnostics, **Ctrl/Cmd+I** uses **Pi Inline Edit** on the selection or current line.
  - Route editor context-menu questions and edits through the persistent Pi Chat session for follow-up.
    Use absolute editor-resource context in multi-root workspaces.
  - Add in-chat proposal cards with structurally enforced read-only generation, live previews, and mandatory **Preview** before **Apply**.
    Reject stale document versions and serialize **Apply** across live proposals.
    Release terminal callbacks and limit terminal history.
  - Select hunks deterministically and bind **Preview** to the selected revision.
    Apply the selection once without applying the remainder.
  - Record the origin and base of isolated tasks.
    Preview committed, uncommitted, and untracked results before importing selected text files.
    Check paths, stale content, and dirty buffers, and report partial imports with recovery options.
  - Add approved process-based failed-test repair with evidence inspection and redaction, read-only proposals, and up to two approved reruns.
  - Capture bounded request checkpoints before sending prompts instead of waiting for tool notifications.
    Report coverage conservatively and check dependencies, dirty buffers, and stale content before restoring earlier checkpoints.
  - Add explicit, bounded Node.js debug snapshots with variable selection, redaction, and read-only questions.
    Invalidate snapshots when the pause or frame changes.
    Do not evaluate expressions or request variables recursively.

  **Requests and queues**
  - Serialize foreground requests and session operations.
    Bind resumed sessions to their working directory, limit subprocess cleanup time, and explicitly disable unapproved project resources.
  - Capture the authoritative reply from each request’s event stream across compaction.
    Lock session actions through post-processing and honor cancellation before delayed startup submits a prompt.
  - Add keyboard-only **Steer** and **Follow Up** bound to the session and policy.
    Limit queue feedback, clear the queue before aborting, and recover uncertain drafts without replay.
  - Show pending steering and follow-up text.
    Move each confirmed delivery into the transcript when Pi starts its user message, preserving duplicate order and attachment labels.

  **Bridge, installation, and development**
  - Bundle the authenticated local Pi bridge in the VSIX with bounded framing that rejects invalid input.
    Add tools to read editor context, open files, and show requested notifications.
  - Load the bridge per process in foreground chat and Pi terminal handoffs.
    Expose its path for explicit use in ordinary terminals.
    Exclude bridge-only tools and credentials from independent background profiles.
  - Support authenticated requests and events, including `pi.events`.
    Export a same-host VS Code API for broadcasting bounded events to connected Pi sessions.
  - Install only the VSIX.
    Remove the exact legacy global bridge files during installer or extension activation upgrades.
    Do not create Pi configuration files on clean installs.
  - Compile against the exact VS Code 1.106 declarations.
    Record automated checks and deferred interactive and remote validation in `docs/workflow-validation.md`.
  - Add a `just dev` recipe to compile and launch the Extension Development Host.
- 3aa3fac: Restore diagnostic repair for VS Code encoding aliases that the runtime can decode, including Shift JIS, EUC-JP/KR, KOI8-R/U, Mac Roman, and Big5.
  Require strict decoding and an exact match with the safely captured snapshot.
  Reject unsupported codecs.
- 0da5577: Prevent diagnostic repair from sending file contents read through a symlink that changed during capture.
  Verify newly loaded and clean documents against safely captured disk bytes.
  Preserve dirty buffers, workspace aliases, and native Preview/Apply/Undo.
- a5bc72a: Fix failed-test repair in workspaces opened through filesystem aliases, including macOS temporary paths.
  Preserve the selected editor URI and reject aliases that change targets during evidence capture, **Preview**, or **Apply**.
  Obtain save and rerun approval and revalidate before applying the repair so cancellation or a rejected alias leaves no unsaved repair.

## Earlier release notes

These notes use a separate version sequence, so some numbers also appear above.

### 1.0.0

- Add a packaged Pi permission gate for individual tools with off, dangerous, and all-mutating policies.
- Add **Pi: Suggest Next Edit** with a whole-file diff, stale-content checks, and explicit approval before applying edits.
- Add safe Markdown rendering for headings, lists, emphasis, inline code, and fenced code blocks.
- Add a complete reference-extension feature matrix, security guidance, onboarding, and troubleshooting.
- Complete packaged-extension, real Pi, concurrent-session, worktree, security, and clean-install audits.

### 0.7.0

- Add a picker for extension commands, prompt templates, and skills discovered by Pi.
- Add bounded PNG, JPEG, GIF, and WebP attachments through Pi’s native RPC image transport.
- Let users attach selected terminal text as context.
- Export Pi sessions as HTML and open the exported files.
- Document project trust, `AGENTS.md`, skills, prompts, extensions, and MCP through Pi extensions.

### 0.6.0

- Capture bounded checkpoints before and after Pi’s edit and write tools change files.
- Add **Diff**, **Open**, **Revert**, and **Source Control** actions for changed files, with stale-content checks before reverting.
- Run multiple independent background Agent tasks with streaming, cancellation, and resumable Pi sessions.
- Add optional detached Git worktree isolation with open and cleanup controls.
- Hand off plans from **Plan** to **Agent** mode.
- Add **Background** and **Worktree** actions to the foreground composer.

### 0.5.0

- Add inline Pi ghost-text completions with cancellation, debouncing, and caching.
- Add **Inline Edit**, **Explain**, **Fix**, **Review**, **Document**, and **Generate Tests** commands.
- Preview all generated edits in a VS Code diff and require explicit **Apply** confirmation.
- Add bounded context attachments for the current file, selected code, diagnostics, and files chosen in the picker.
- Add editor keybindings and inline-completion configuration.

### 0.4.0

- Replace one-shot Sidebar requests with a persistent streaming Pi RPC runtime.
- Add **Ask**, **Edit**, **Plan**, and **Agent** modes with explicit tool policies.
- Stream assistant text, thinking status, retries, compaction, and tool activity.
- Add controls for models, thinking levels, session names, new and resumed sessions, compaction, and the terminal.
- Restore Pi session messages and recover from stale saved sessions or unexpected process exits.
- Bridge Pi extension UI requests to native VS Code dialogs and notifications.

### 0.3.0

- Add a dedicated Pi conversation view in the VS Code Activity Bar.
- Persist bounded conversation history in workspace state.
- Add controls to attach the current selection, cancel a request, or start a new chat.
- Protect the webview with a restrictive content security policy and text-only rendering.

### 0.2.0

- Add the native `@pi` VS Code Chat participant.
- Add `/explain`, `/review`, and `/fix` chat commands.
- Include bounded conversation history and file or selection references in chat requests.
- Add **Pi: Open Chat** and Husky pre-commit checks.

### 0.1.0

- Add an editor context menu for asking Pi about selected code.
- Add a command to safely replace selected code with Pi-generated edits.
- Add Pi executable, provider, model, and thinking-level settings.
