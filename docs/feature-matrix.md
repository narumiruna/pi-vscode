# Pi Feature Matrix

Compare the four reference extensions’ advertised capabilities with current Pi workflows and their external service requirements.
Follow capability links for [workflow details and evidence](#workflow-details-and-evidence).

- **Pi workflows:** [Runtime and sessions](#runtime-and-sessions) · [Composer and transcript](#composer-and-transcript) · [Context and edits](#context-and-edits) · [Settings and integrations](#settings-and-integrations)
- **Comparisons:** [Codex](#codex-workflows) · [GitHub Copilot](#github-copilot-workflows) · [Claude Code](#claude-code-workflows) · [Sharing and hosted services](#sharing-and-hosted-services)

**Minimum VS Code version: 1.146.0.**
Older results are historical, not a compatibility guarantee.

**Permissions:** Pi and installed extensions control tool and shell permissions.
Without a policy, tools and commands can run without confirmation.
See [workflow safeguards](#claude-code-permission-prompts).

[Pi terminology](pi-terminology.md) maps core API names to extension-only views and adapters.
Public command IDs, settings, stored keys and protocol fields remain stable.
Use `pi.*` commands and settings.
Old identifiers and cached state are not migrated.
Persistent Pi session files and exact legacy global bridge cleanup paths are unchanged.

## Runtime and sessions

| Capability | Current Pi workflow |
| --- | --- |
| [Bundled default Pi runtime](#bundled-default-pi-runtime) | Pi 1.10.0 on the workspace Extension Host, shared Pi stores, scoped external override and reset |
| [Windows Pi process launches](#windows-pi-process-launches) | Use bundled Pi or select a native executable or standard npm Node shim for external Pi |
| [Pi terminal compatibility and ownership](#pi-terminal-compatibility-and-ownership) | Contextual compatibility help and policy-equivalent terminal handoff |
| [Approved Pi resource reload and restart](#approved-pi-resource-reload-and-restart) | Local `/reload`, Reload Pi Resources, and separately confirmed Restart Pi with current launch policy |
| [Open a worktree in a new window](#open-a-worktree-in-a-new-window) | **Pi: New Worktree in New Window** creates a branch from HEAD and opens its worktree |
| [Space-filling Sessions list](#sessions-list-and-actions) | Recent sessions use the available height above the composer, with internal scrolling and View all search |
| [Session titles](user-guide.md#switch-sessions) | Live and saved sessions show the session name or first user message, with `/skill:` commands instead of expanded instructions |
| [Quick session switching](#concurrent-sidebar-sessions) | Select live or saved sessions during work with **Switch Session**, **View all**, **Previous** or **Next** |
| [Concurrent Sidebar requests](#concurrent-sidebar-sessions) | Run ordinary requests in separate conversations without stopping either |
| [New/resumed Sidebar conversation during work](#shared-capacity-and-ownership) | Use **New Session**, **Resume Session** or the Sessions composer without replacing the running conversation |
| [Sessions activity](#activity-and-unread-results) | [Status icons](user-guide.md#concurrent-sidebar-sessions) distinguish activity from cleanup and delivery warnings |
| [Unread Sidebar results](#activity-and-unread-results) | Follow the latest output to mark a result as read; selecting the conversation is not enough |
| [Concurrent interactive editor sessions](#concurrent-interactive-editor-sessions) | **Pi: New Concurrent Session** and the Pi view-title **+** open panels that share capacity with the Sidebar |
| [Grouped native session actions](#sessions-list-and-actions) | Search **More…** for grouped actions, including **Conversation display → Word wrap** and **Conversation details** |
| [Theme-aware Pi editor button](#sessions-list-and-actions) | The editor-title Open Sessions action uses separate light and dark Pi icons |
| [Pi session branches](#pi-session-branches) | Browse a bounded tree, fork at a selected user entry, clone the active branch or navigate without a summary |

## Composer and transcript

| Capability | Current Pi workflow |
| --- | --- |
| [Fixed primary composer status](#fixed-primary-composer-status) | A permanent status area reserves idle space and wraps instructions and controls |
| [Visible submission blockers](#visible-submission-blockers) | Blockers share primary status; empty input uses only a tooltip and accessible description |
| [Latest-output navigation](#latest-output-navigation) | Keyboard-accessible **Jump to latest**, bounded **New output** indicator and preserved reading position |
| [Panel clipboard and send feedback](#panel-clipboard-and-send-feedback) | Tool input/output **Copy** uses the VS Code clipboard; mixed text/image paste keeps text; drafts clear only after acceptance |
| [Text draft recovery](#text-draft-recovery) | Opt in through **More → Conversation details** to restore or discard text, or disable recovery and discard all drafts |
| [Discoverable file context and accessible messages](#discoverable-file-context-and-accessible-messages) | Submission help and the input description explain snapshots and path insertion; messages have accessible headings |
| [Sidebar slash commands](#sidebar-slash-commands) | Local session, model, thinking and settings shortcuts before connection; explicit command and skill discovery |
| [In-flight instructions](#in-flight-instructions) | **Steer**, keyboard-only **Follow-up**, **Stop** and draft recovery; see **Submission help** |
| [Direct shell](#direct-shell) | Run `!command` or `!!command` in an idle session with plain-text results, **Stop** and a finite deadline |
| [Transcript code wrapping](#transcript-code-wrapping) | **More… → Conversation display → Word wrap** shows On/Off, defaults to off and applies only to the current view |
| [Bounded conversation search/history](#bounded-conversation-searchhistory) | Find literal text in the current window or navigate to **Earlier history** or **Latest history** |
| [Thinking blocks](#thinking-blocks) | Collapsed plain-text **Thinking** sections during streaming and Pi history refresh, including thinking-only and redacted responses |
| [Rich panel responses](#rich-panel-responses) | Markdown tables, nested and task lists, quotes, links, strikethrough, highlighted code, KaTeX math and Mermaid flowchart/sequence SVG |

## Context and edits

| Capability | Current Pi workflow |
| --- | --- |
| [Composer file completion](#composer-file-completion) | Select a local `@` suggestion to capture a snapshot for inspection, or use Tab on a path-only suggestion to insert the path without reading the file |
| [Context inspection](#context-inspection) | Attachment-only text counts, image counts and exact snapshots in **Attach → View attachments**; explicit edit, redact and refresh actions; bounded memory-only pins |
| [Image-aware chat](#image-aware-chat) | Select or paste (Ctrl/Cmd+V) PNG, JPEG, GIF or WebP images with a supported model |
| [Semantic code context](#semantic-code-context) | Attach provider-backed definitions, references, callers, callees and symbols; query metadata through `vscode_code_context` |
| [Temporary passage annotations](#temporary-passage-annotations) | Current-session whole-line highlights, literal hovers and read-only native comments; collapsed by default, with an initial-state setting |
| [Debug-context questions](#debug-context-questions) | Explicit bounded capture from paused Node.js, variable selection, inspection, redaction and read-only questions |
| [Git change review](#git-change-review) | Confirm immutable staged, unstaged, working-tree or merge-base-to-HEAD snapshots and navigate findings in **Problems** |
| [Workspace diagnostic repair](#workspace-diagnostic-repair) | Select errors or warnings, inspect full file snapshots, preview selected hunks across files and **Apply** once |
| [Failed-test repair](#failed-test-repair) | Use an explicit process command or a supplied failure log, review a read-only proposal and approve save/rerun |
| [Selective application](#selective-application) | Choose deterministic hunks, preview the combined selection and **Apply** once |
| [Request checkpoints](#request-checkpoints) | Bounded pre-prompt snapshots, coverage report, preview and guarded restore |

## Settings and integrations

| Capability | Current Pi workflow |
| --- | --- |
| [Pi Settings](#pi-settings) | Pi view title **⋯** → **Extension Settings** for VS Code or **Pi Configuration** for Pi files |
| [Native Pi settings](#native-pi-settings) | Eight inline common settings at Global Pi or Project Pi scope; native management through the Command Palette |
| [Native runtime settings](#native-runtime-settings) | Set steering mode, follow-up mode, auto-compaction and auto-retry explicitly while the foreground session is idle |
| [Provider authentication](#provider-authentication) | Separate sign-in and sign-out commands, masked input and explicit host and store approval; Pi 1.3.0, 1.5.2, or 1.10.0 only |
| [Native MCP management](#native-mcp-management) | Edit server settings, run a separate CLI diagnostic or authenticate in the controlled terminal |
| [Native MCP and external tools](#native-mcp-and-external-tools) | Pi's built-in MCP and tools supplied by installed Pi extensions, including third-party MCP bridges |
| [Bridge lifecycle safety](#bridge-lifecycle-safety) | New sessions and resource reloads cancel pending requests from the previous session |
| [Native Pi extension dialogs](#native-pi-extension-dialogs) | Single-line input, explicit acceptance of non-secret multiline text and full read-only review before timed confirmation |
| [Pi extension status and text widgets](#pi-extension-status-and-text-widgets) | Text-only status in **More → Conversation details** and widgets above or below the editor, separate from host controls |
| [Operation diagnostics](#operation-diagnostics) | Shared **Output → Pi** log, explicit **Show Output**, short results and instructions for uncertain outcomes in the Sidebar |

## Codex workflows

| Codex capability | Current Pi workflow |
| --- | --- |
| [Side-by-side chat panel](#codex-side-by-side-chat-panel) | Quiet idle composer, attachment and model/thinking controls, fixed primary status, separate **Stop** and blocking notices |
| [Context from open files and selections](#codex-context-from-open-files-and-selections) | Selection, current file, file picker, diagnostics, terminal text, and image attachments |
| Edit and preview changes | Review editor proposals in the selected Pi conversation and **Preview** the diff before **Apply** |
| Cloud delegation | Local background and detached-worktree Pi agents stream updates independently; Codex Cloud requires OpenAI’s service |
| [Cloud task review locally](#codex-cloud-task-review-locally) | Inspect actual isolated-task results and explicitly import selected files into the originating worktree |

## GitHub Copilot workflows

| GitHub Copilot capability | Current Pi workflow |
| --- | --- |
| Inline completion | Manual or opt-in automatic VS Code ghost-text completion |
| Next edit suggestion | `Pi: Suggest Next Edit` predicts one focused whole-file change and opens a diff preview; Copilot’s proprietary ranking model requires GitHub’s service |
| Chat | Dedicated Pi view plus native `@pi` Chat participant and slash commands |
| Inline chat | `Pi: Inline Edit` targets the selection or current line, routes to persistent Pi Chat, retains follow-up context and previews edits |
| Ask/Edit/Plan/Agent modes | Default and extension-contributed Pi tools without extension-defined modes or fixed allowlists |
| Autonomous multi-step agent | Persistent Pi RPC uses Pi’s default coding tools to read, edit, run commands, test, retry and self-correct |
| Central session management | Use the Pi conversation view to create, name, resume, compact, export, hand off to the terminal and manage foreground and background sessions |
| Plan-to-implementation handoff | Plan and build welcome actions draft ordinary prompts in the same Pi-default session without a mode change or restart |
| [Change review and revert](#copilot-change-review-and-revert) | Chronological tool calls, changed-file cards, request history, Source Control, diff, open and revert with stale/dirty checks |
| Custom instructions | Global/project AGENTS.md and Pi system/settings resources use normal Pi discovery and explicit project trust |
| Skills and custom agents | Discover Pi skills, prompt templates, extension commands, contributed tools and background agents via `/skills`, `/commands`, `/skill:` suggestions and **Commands and Skills**; no fixed tool allowlist |

**Inline chat shortcut:** `Ctrl/Cmd+I` runs Quick Fix (`pi.quickFix`), with an Inline Edit fallback only when no relevant diagnostic exists.

## Claude Code workflows

| Claude Code capability | Current Pi workflow |
| --- | --- |
| Editor awareness | Current file, selection, diagnostics, files, images, terminal context and Pi editor tools through an authenticated loopback bridge |
| Autonomous file/terminal work | Foreground and background sessions use Pi's default edit/write/bash tools |
| [Permission prompts](#claude-code-permission-prompts) | Pi and installed extensions own permissions; pi-vscode adds no built-in tool or shell confirmation policy |
| Subagents | Independent foreground, background and worktree sessions |
| [Custom slash commands](#sidebar-slash-commands) | Pi extension commands, prompt templates and skills |
| [Terminal-style interface](#pi-terminal-compatibility-and-ownership) | Open the current Pi session in an integrated terminal |
| [Subscription/model choice](#provider-authentication) | Pi authentication, subscription OAuth, API keys, model catalog and thinking levels; subscriptions depend on the provider |

## Sharing and hosted services

| Capability | Current Pi workflow |
| --- | --- |
| [Session export/import](#session-exportimport) | Full-tree HTML export, active-branch JSONL export and same-workspace v3 tree import as a retained copy |
| [Reviewed session sharing](#reviewed-session-sharing) | Inspect and redact active-branch JSONL, choose a destination and approve a non-public GitHub gist upload through `gh` |
| Hosted pull-request agent | Foreground and worktree sessions can use installed `git` and `gh` for branches, commits, pushes and PRs; GitHub credentials and hosted repository access required |
| Cross-machine cloud synchronization | Session export and Git or remote-provider workflows need external storage or a hosted agent for sync; no local vendor-neutral sync service |

## Workflow details and evidence

Results apply only to the versions, platforms and workflows tested.
“Minimum/current” refers to the VS Code versions tested at the time.
Unless noted, checks predate [fixed primary status](#fixed-primary-composer-status) and do not verify placement, reserved idle space or single-region announcements.

### Bundled default Pi runtime

An unset, empty or whitespace-only `pi.executablePath` selects bundled Pi without looking up system Pi or Node.js.
A nonempty command or path, including a saved `pi`, selects external Pi without rewriting configuration.
Reset removes only the selected override; another scope can still supply the effective value.
The choice applies to extension launches, helpers and controlled terminal handoff, not ordinary terminals.
Opening settings does not start or validate Pi.
Launch failures have no PATH fallback or operation replay.

**Updates and compatibility**

- Extension releases update bundled Pi.
  Bundled Pi blocks CLI `update` even with a custom `npmCommand`; external updates are unchanged.
  Pi 1.10.0 has no built-in TUI `/update` route.
- User-installed extensions must support Pi 1.10.0 for bundled launches.
  Broader external runtime compatibility is unverified.
- Isolated helpers and direct-shell discovery accept exactly Pi 1.3.0, 1.5.2 or 1.10.0, not version ranges.

Pi reuses its usual stores, credentials, sessions, resources and provider environment without migration or new isolation.
Helpers keep their disposable directories and environment allowlist.
Canonical resource metadata, safety, approval, isolation, trust, tool permissions, Preview/Apply and ownership rules are unchanged.

**Session startup and recovery on reload**

A new session can connect before Pi creates its directory.
The extension reserves the path without creating a directory or an empty session file.
Reload remembers only paths with a readable saved header and matching workspace.
Unsaved state clears the previous restore reference.

- If a legacy restore file is absent, Pi starts a new session without confirmation and shows a short Sidebar notice.
  Only the restore reference is cleared; existing session files and executable overrides stay intact.
- Invalid headers, missing header workspaces, permission failures and invalid bundled assets do not use this recovery path.
  Bundled Pi fails for those errors; external Pi retains its earlier automatic fresh-session fallback for other restore errors.

**Evidence and packaging:** Offline regressions cover automatic bundled and external recovery, Sidebar warnings, preserved session files, changed startup origins and storage failures.
See [Pi 1.10.0 regression checks](bundled-runtime-validation.md#pi-1100-regression-checks) for SDK and extracted-runtime evidence.
Earlier Pi 1.3.0 and VS Code 1.140.0 / 1.143.0 results do not establish reruns with the updated dependencies.

The universal package excludes the unused GPL Doom example.
Bundled native assets for Linux, Windows and macOS arm64/x64 do not prove that all targets work.
See [Bundled runtime validation](bundled-runtime-validation.md) for discovery evidence, final checks, licensing and outstanding platform, remote and provider checks.

### Open a worktree in a new window

Start with a trusted, local desktop workspace and a repository that Source Control discovered.
**Pi: New Worktree in New Window** uses VS Code’s built-in Git extension to create a named branch from the selected repository’s HEAD.
It opens the worktree in a new window without moving sessions or uncommitted changes.
Closing the window does not remove the worktree.
See [the worktree instructions](user-guide.md#open-a-worktree-in-a-new-window) for recovery and shared-folder limits.

### Sessions list and actions

See [Native session actions](composer-ux.md#native-session-actions) for picker behavior and safeguards.

- Offline checks cover entries beyond the former three-row limit, responsive height, scrolling, search and composer access.
- Native action checks cover grouping, description filtering, cancellation, stale actions and host safeguards.
- Manifest tests check theme mappings, explicit colors and matching shapes for the **Open Sessions** editor button.

### Concurrent Sidebar sessions

During an ordinary request, select a live conversation, open a saved one or start a new one without interrupting work.
Opening an unloaded conversation starts a separate runtime.
Additional Sidebar sessions open without confirmation and share workspace files without worktree isolation.
Native Switch and Previous/Next reveal the selected conversation even when the Sidebar is hidden.
Selecting an editor-owned file reveals its existing panel instead of starting a second writer.
The next cycle command continues from that panel’s position without changing the Sidebar binding.

Each conversation keeps its own transcript, drafts, attachments, queue, model and thinking settings, proposals, checkpoints and Stop action.
Switching conversations does not redirect accepted work or native dialogs.
Check the source conversation shown in each dialog.

Cold first sends and Sessions-composer promotion clear only the accepted draft, never newer text, even when the recovery owner changes.
After Pi replaces a session, verify the session and clear any blocked composer text before sending or starting background work.
Local command failure, delayed acceptance, invalid arguments and session details do not allocate or redirect a conversation.

#### Activity and unread results

| Host-owned status | Meaning |
| --- | --- |
| Idle | No request outcome owned by this window; saved history does not imply success. |
| Running | Accepted startup or submission, a request, tool use, retry, compaction, queue draining or settlement is active. |
| Waiting for input | A live input, selection, editor or approval request bound to the source conversation needs a response. |
| Completed | The request settled successfully, including queue reconciliation; this does not certify the answer or edits. |
| Failed | A startup or request failure or an unexpected disconnect prevented settlement. |
| Stopped | Explicit cancellation settled. |

Only the **Running** icon rotates, and it stays still with reduced motion enabled.
The unread dot, connection warnings, delivery uncertainty and cleanup warnings are separate from the status icons.

Only a settled result or actionable failure counts as unread, not progress updates.
To mark a result as read, display it in the visible conversation while following the latest output.
Selecting a row, viewing earlier history or reading an earlier result does not clear a newer result.
The transcript’s [New output and Jump to latest](#latest-output-navigation) controls are separate.

#### Shared capacity and ownership

The Sidebar and editor panels share **nine interactive session slots**.
These include retained idle sessions and quarantined entries awaiting cleanup.
Capacity rejection preserves work and drafts.
Discovery reads up to 100 saved sessions within a 64 MiB budget.
Live sessions remain selectable.

New commands use the last selected Sidebar conversation or Pi editor tab.
This includes editor actions, review, repair, debugging, restart, terminal handoff, transfer and sharing.
Terminal recovery follows the original owner.
The integrated terminal bridge, settings and credentials belong to the window or Pi store, not one conversation.

Ordinary requests can overlap, but direct shell, session or resource changes, Apply, import and checkpoint restore require exclusive workspace access.
Overlapping requests can invalidate checkpoints in the same workspace.

- **Close Session** asks for confirmation before stopping a Sidebar session’s work or discarding unsent memory-only state.
  It retains saved Pi history and cannot discard protected failed-restore data.
- If cleanup is uncertain, the slot and session file stay reserved and exclusive operations in that workspace remain blocked until reload.
- Hiding or reopening the Sidebar does not stop work; deactivating the extension does.
- Only the selected Sidebar session updates the workspace restore reference and transcript cache.
  Reload does not restore other sessions, activity or unread markers, restart requests or replay queues.

#### Sidebar concurrency validation

[Development scenarios](development.md#sidebar-concurrency-validation) cover concurrency and command routing.
The `selection` native UI fixture verifies that **Ask Pi** and **Explain Selection** use a newly selected conversation.
It sends the captured selection through fixture Pi and checks that the first conversation's history does not change.

The historical results below predate routing commands to the selected conversation.
On 2026-11-17, checks used Node.js 26.8.2 and network-disabled `bwrap` copies with isolated stores and profiles, not a live provider.

| Initial full-workflow gate | Result on 2026-11-17 |
| --- | --- |
| Compile and full `npm test` | Passed: 114 files, 1,940 tests passed, three existing skips. |
| Documented Biome 2.5.13 check | Passed with warnings/information; no errors. |
| Full rich-content, thinking-picker, and settings browser suites | Passed; thinking picker covers 864 layout cases. |
| VS Code 1.146.0 native Extension Host, Restricted Mode, and full UI | Passed with deterministic RPC fixtures and a private virtual input seat. |
| Stable native Extension Host, Restricted Mode and full UI | Passed; stable independently resolved to 1.146.0, commit `69047191fc427f2f92828279aae1d90d8eeda7ab`. |

Offline launchers used that verified cached artifact.
Full native UI runs covered A running → saved B cold startup → fresh C → retained A, separate drafts, hidden B unread results, inactive B native input replies and B-only Stop while A completed.
Selecting a retained session issued zero RPC `switch_session` calls.
Native fixtures also covered settings, read-only review, Preview/Apply/Undo, queues, terminal ownership across reload and explicit text-only draft recovery.
Fixture corrections wait for file-watcher and editor updates and current pickers without retrying writes or changing production guards.
Native concurrency runs produce `pi-sidebar-concurrency-before.png` and `pi-sidebar-concurrency-sessions.png` in the test temporary directory for visual review.

The single-document Sidebar browser fixture verified eight entry bindings, six activity labels, independent Stop, delayed image origins, drafts, reading position, stable focus and guarded acknowledgements.
It reported no CSP, page, console or unexpected-network errors.

#### Review fixes and follow-up checks

The 2026-11-18 fixes restored row navigation after cancellation, rejected admission, no-op selection or editor reveal without changing the Sidebar conversation.
The review-fix run passed all 115 unit files with 2,005 tests and three existing skips, the documented Biome check with no errors and the full rich-content, thinking-picker and settings browser suites.
**The initial native checks were not rerun for these fixes.**

- **Ownership:** 71 tests passed after the fixes, covering cancelled submissions, promoted draft ownership, transactional construction, uncertain cleanup, unchanged-binding navigation and shared image eviction.
  Twelve direct-shell lifecycle regressions verify owned settlement and unread results without weakening exclusive admission.
- **Session replacement:** Fourteen composer-context tests cover the blocked-text guard, including view changes, late acceptance, approval races, first file assignment and delayed text or empty reports.
  The browser fixture keeps old nonempty input blocked until cleared, even when new host metadata reports an empty unblocked composer.
- **Acceptance:** Six lifecycle tests cover detached Primary/auxiliary delivery, newer and blocked text, inactive owners and acceptance after reconstruction.
  The browser fixture also checks restored-composer acceptance without a local submission token and rejects old tokens, mismatched host revisions and repeated acceptance over newer text.
- **Browser:** Additional checks verified row unlocking after an unchanged-binding reply, image recovery after B evicted A’s payload at the 100-image limit and same-revision acknowledgement after loading finished.
  There were no CSP, page, console or unexpected-network errors.
- **Mock host:** Nineteen further cases verified stable saved-to-live cycle positions, Primary checkpoint restoration after display-only Sessions browsing, admitted safety activation before prompts and local settings at full capacity.

#### External handoff

These checks remain open for Sidebar concurrency:

- **macOS and Windows maintainers:** In disposable native profiles, repeat the concurrency, source-bound input, shortcut, Stop and cleanup fixtures.
  Check for equivalent UI routing and process lifecycle, including platform input and descendant cleanup.
  Do not infer platform validation from Linux/WSL; preserve Windows cleanup warnings.
- **Remote maintainers:** Repeat the fixtures in an authorized Remote SSH/WSL/container workspace with disposable stores.
  Check that processes and discovery stay on the workspace Extension Host.
  Local Linux under WSL is not Remote WSL evidence.
- **Accessibility and product reviewers:** Review the generated before/workflow captures and keyboard and focus evidence with real assistive technology.
  Check that users can distinguish activity from unread results without lost focus or excessive announcements.
  In an isolated VS Code profile with a desktop screen reader, use two fixture sessions in different states, one unread.
  Focus each row with the keyboard and confirm that it announces the title, status and any unread result without confusing repetition.
  Browser checks verify accessible names, not speech on specific platforms or screen readers; native keyboard checks do not establish usability or screen-reader acceptance.
- **Account owner:** Obtain separate authorization before live-provider or account validation.
  Deterministic fixtures do not verify provider behavior or external service effects.

No packaging or distribution change was needed.
No login, live calls, uploads, existing-profile installation or publication took place.
VSIX, installation, publication and live-provider validation are not claimed.

### Concurrent interactive editor sessions

An editor session requires a trusted, file-backed workspace and confirmation that concurrent sessions share files without isolation.
Settings and reconnect use the original workspace folder.
If the folder disappears or points to another root, startup and prompt submission fail rather than use another folder.

Editor panels count toward the [shared session limit](#concurrent-sidebar-sessions).
Each panel has its own conversation, draft, attachments, queue, model and thinking controls, and Stop.
Pi credentials, configuration and session storage remain shared; separate runtimes are not a sandbox.

- Hiding a panel or switching tabs does not stop work.
- Closing a panel shuts down only its runtime and retains saved Pi session files.
  After verified writer cleanup, the slot becomes available and the saved session can resume in the Sidebar.
- If cleanup is uncertain, the slot and session file stay reserved and exclusive workspace operations stay blocked until reload.
  Ordinary requests can continue, but checkpoint attribution in that workspace is unverified.
  Inspect and stop residual processes before reloading; no request is retried automatically.
- Panels do not reopen or restart after reload; cached transcripts are memory-only.

Focusing a panel selects it for [new commands](#shared-capacity-and-ownership).
Sidebar navigation still operates on the Sidebar list.

Only one session in this window can write to a given Pi session file.
Other windows and external processes are not locked.
Active background tasks retain the existing exclusive gate in their canonical workspace.

#### Earlier editor-session validation

These results predate Sidebar concurrency and shared admission across both surfaces.

**Offline checks:** The full unit suite and host/browser compilation passed with locked dependencies and one test worker.
The documented `biome check src resources` passed with warnings and no errors.

- Host regressions covered simultaneous requests, separate transcript and Stop routing, close/startup races, capacity and cleanup quarantine, single-writer reservations, deletion races, shared drafts and origin-bound dialogs.
- `npm run test:rich-content` passed with two independent Chromium documents using the bundled renderer.
  The fixture verified initial detail mode, hidden Sessions navigation, separate drafts, interleaved streams and per-document Stop without CSP violations, page errors or external requests.
- Post-review host regressions covered opened workspace aliases, multi-root reconnect, accepted queue recovery, already-detached stop completion, late capacity warnings and blocking exclusive operations after unverified cleanup.
  Queue recovery tests included equal text with distinct image snapshots in the steering and follow-up queues, with both reported and unreported pending records.

**macOS native checks:** A one-off VS Code 1.146.0 screenshot check used a disposable development profile and deterministic RPC fixture without installation or model calls.
It verified native session-opening confirmation, two split editor panels with distinct session IDs and active requests, separate drafts and Stop in one panel while the other kept working.
A post-review check on the same version opened the workspace through a directory symlink and verified two native panels, distinct session IDs, concurrent requests and independent Stop with the same offline fixture.

These focused checks were not a complete native UI suite.
The alias fixture selects a junction on Windows; this run tested only a macOS symlink.
Remote, other platforms, reload and live-provider behavior remain unverified for this change.

### Fixed primary composer status

Status stays above the input in Sessions and conversations, outside the scrolling transcript.
Idle reserves one line; longer messages and controls can wrap.
Priority: problems → submission blockers → progress → non-Ready results → quiet idle.
Tool output, background/workflow cards and requested extension-widget placements are unchanged.

**Evidence:** Fixed-status unit and browser checks and full Linux native UI suites passed on VS Code 1.106.0 / 1.142.0.
See [Composer behavior and validation](composer-ux.md) for geometry, reading position and coverage limits.

### Visible submission blockers

Empty input does not replace progress.
The input and Send/Steer button have accessible descriptions separate from the primary status announcement.
Host authorization is unchanged.
See [Submission blocker order](composer-ux.md#submission-blocker-order).

**Evidence:** Unit, browser and Linux native UI checks passed for placement and descriptions.
Real screen-reader announcements remain unverified.

### Latest-output navigation

New output preserves the reading position and selected text.
Retained reading anchors survive history trimming.

**Evidence:** Unit and offline Chromium regressions cover appends, batched history diagrams, delayed Mermaid layout and acceptance focus.
Native and remote checks were not rerun.

### Panel clipboard and send feedback

You can copy up to 8,000 characters of tool input or output at a time.
Disabled or read-only composers reject image paste.
Acceptance preserves newer drafts and transcript focus.
Enter during an IME commit does not send the draft.

**Evidence:** Unit regressions cover these paths.
Native OS and remote clipboard behavior and live-provider timing were not checked.

### Operation diagnostics

Log files can outlive a window; review them before sharing.
Diagnostics exclude raw conversation data, errors and stdio.
They do not open Output automatically or send telemetry.

**Unverified:** Routing and focus require separate checks on Windows, macOS and Remote SSH/WSL/container hosts.

### Text draft recovery

[Text draft recovery](composer-ux.md#text-draft-ownership-and-storage) stores only text for this workspace, not attachments, and never sends it automatically.
Sidebar and editor sessions share consent, storage limits and Disable/discard-all.
Disabling recovery invalidates pending consent and stale draft bindings across subscribed views.
Accepting a send cannot clear another view’s saved draft, even if the text is identical.

**Multi-view evidence:** Offline regressions cover late acceptance, shared writers, replacement-view recovery offers and the unchanged persistence envelope.

**Earlier storage checks** do not verify multi-view behavior.
Linux desktop checks on VS Code 1.106.0 / 1.142.0 verified active-row placement and Disable in SQLite.
Web-remote client IndexedDB evidence predates this relocation; remote controls were not rerun.

### Discoverable file context and accessible messages

Displaying suggestions does not capture file content.
Select an [`@` suggestion](user-guide.md#attach-files-and-context) to capture the snapshot, then choose **Send** to submit it.
Reply headings keep their numbered accessible names and focus during streaming and history updates.

**Earlier evidence:** Orca checks apply to the previous layout.
This relocation needs separate screen-reader validation; automated accessibility assertions do not verify audible output or human usability.

### Transcript code wrapping

Wrapping affects only transcript code and source fallbacks.
It preserves reading position and bottom following without changing shell cards, widgets, copied text, files or saved settings.

### Bounded conversation search/history

Each window holds up to 100 messages and 250,000 characters of text and thinking combined.
Find text returns at most 1,000 matches.
The view labels omitted long-message text but cannot retrieve it.
See [search and rendering limits](composer-ux.md#search-and-rendering-limits).

Initial loading and request settlement fetch the full active branch without pagination or model calls.
Decoding the full response and parsing JSON synchronously can still increase memory use and pause the Extension Host.

- Persistent Pi RPC rejects lines larger than 64 MiB.
  An oversized history response produces a Sidebar notice and an Output entry without raw data, error text or paths.
- History failures preserve session references and files without starting a new session or replaying the request automatically.
- Bridge frames remain limited to 1 MiB and one-shot Pi output to 5 MiB.

### Sidebar slash commands

Type `/` in either Sidebar composer to see local commands before Pi connects.
This does not start Pi, nor do Settings or Conversation details.
Other runtime controls connect only on explicit submission.

- Use `/skills` for loaded skills or `/commands` for all loaded resource types.
  Selecting a command inserts it without sending it or changing project-resource approval.
- Local names take precedence over duplicate Pi commands.
  Only `/compact` accepts inline arguments; use native controls for other values.
- Attachments and prepared actions block `/new` and `/resume`, but work, queues and dialogs in other conversations do not.
  Other local commands keep their session’s idle and mutation checks.

**Evidence:** Offline checks cover routing, suggestions before connection, skill filtering, cancellation, stale pickers, bounded cold-start handoffs, draft preservation and narrow menus.
Native Extension Host, remote, other-platform and live-provider slash command checks remain unverified.

### Temporary passage annotations

Only the current Sidebar or editor session can use `vscode_annotate`.
Explanations also appear as literal text in the Comments panel.

- Set `pi.annotations.initialState` to `collapsed` (default) or `expanded` in **VS Code Settings → Pi → Editor → Annotation initial state**.
  This affects only new or replaced annotations.
  Redrawing preserves the user’s choice.
- **Clear Annotations** removes decorations and threads locally.
  State is memory-only.
  Edits and close events clear annotations and pending calls, as do session, resource or client transitions.
- Trust, authentication, stale checks, schema, limits and results are unchanged.
  Terminal and background credentials remain insufficient.
  `count` counts annotations, not groups.
  `visible` means a visible editor exists, not that a widget is visible.

Native expansion, replacement or removal can open Comments and change the layout, visible range or scroll position.
Comments visibility settings can hide widgets.
The extension does not write files, open documents or tabs, or write global VS Code comments settings.
It performs no explicit tab, selection, focus, reveal or scroll operations.

**Historical evidence:** Earlier controller/tool regressions and Linux x64 native Extension Host, production `annotations` and separate `annotation-prototype` fixtures passed on VS Code 1.140.0 / 1.143.0 with initially expanded threads.
Before native Settings routing changed, the updated production fixture passed on both versions for default-collapsed display, click-to-open, custom Pi Settings selection/reset and retained state.
Unit tests and standalone Settings and rich-content browser checks passed for that earlier change, not the new native Settings route.
See [Native annotation thread feasibility](annotation-thread-feasibility.md) for commands, coverage and historical failures.
Remote, Windows/macOS, accessibility and live-provider checks remain unverified.

### Native Pi extension dialogs

Only one multiline editor request can be active across Sidebar and editor sessions, with a limit of 100,000 characters.
Use **Submit** or **Cancel**.
Replies go to the requesting session; cancellation never returns partial text.
Save is not Submit, and VS Code can retain untitled hot-exit backups.
This is not a claim of credential-editor or arbitrary TUI component support.

Timed confirmations require full read-only review before Allow; untimed permission dialogs are unchanged.

**Evidence:** Unit and deterministic native UI fixtures cover the dialogs.

### Approved Pi resource reload and restart

Reload requires approval and leaves the launch policy unchanged.
If Pi cannot verify the result, it disconnects without replay.

**Evidence:** The Pi 1.3.0 offline reference fixture passed repeated reload.

### Pi session branches

The tree includes abandoned user forks.
If the session tree changes, reopen it before choosing a branch.
Navigation alone does not persist across restart.
It does not restore files or Git state or generate summaries automatically.

### Pi terminal compatibility and ownership

Handoff stops only the selected conversation's writer.
To return ownership, confirm that Pi and its tools have stopped.
Custom TUI components, renderers and themes remain terminal-only.

**Evidence:** See [Pi control validation](pi-control-validation.md) for unit, browser and isolated Pi reference checks.
[Native parity validation](native-parity-validation.md) records passing minimum/current Linux native, alias and packaged ownership checks.
Real interactive TUI, other-platform and remote behavior remain unverified.

### Windows Pi process launches

Custom batch wrappers are rejected.
Root termination is bounded; Windows descendant cleanup remains unverified.

**Evidence:** Native Windows fixtures cover executable lookup and npm shims.
Foreground deletion and startup-failure tests verify that cleanup warnings reach runtime listeners before the old client is released.

### Git change review

Git review uses the conversation selected when the command starts.
Select that conversation for Ask or Fix actions on its findings.
A changed snapshot or a replacement client invalidates pending work.
Hosted pull-request APIs are out of scope.

**Evidence:** [Workflow tests](../src/test/gitReviewWorkflow.test.ts) run without VS Code.
[Sidebar tests](../src/test/sidebarSessions.test.ts) change the Git index during request preparation and check that no stale prompt reaches Pi.

### Semantic code context

Results are bounded and limited to the same trusted workspace.
This workflow uses no repository index or embeddings.

**Evidence:** Tests cover cancellation and bridge authentication.

### Workspace diagnostic repair

A diagnostic that disappears is not test evidence.

**Evidence:** Tests cover rejection of stale or read-only files, native multi-file edits and Undo.

### Selective application

There is no automatic rebase.

**Evidence:** Tests cover applying the previewed selection in one workspace edit and rejecting stale versions.

### Composer file completion

Search applies configured VS Code exclusions and skips common generated directories.
It does not use `.gitignore`, a Pi API or a model request.
It shows up to 30 results from at most 2,000 paths.
Case variants such as Greek sigma can count toward the path limit without passing the final literal match.

**Evidence:** Offline checks cover the parser, protocol, host and browser.
Native UI fixtures cover dirty snapshots, inspection, failed capture, path insertion and a single explicit Send.
Minimum/current Linux native, workspace-alias and packaged fixtures passed; see [Native parity validation](native-parity-validation.md).

### Context inspection

Estimates exclude Pi history, instructions and future reads.
Image usage is unknown.

**Evidence:** Tests cover changes to attachments while a request is pending.

### Failed-test repair

**Evidence:** A fixture response repaired a real failing Node test, which was then rerun.
Two attempts, one source file; no private Test Explorer API.

### Request checkpoints

Checkpoints are memory-only and cannot roll back file creations, deletions or shell effects.
Exclusive workspace operations must wait for checkpoint processing to finish or be cancelled.
Stop cancels capture before prompt dispatch without aborting an idle Pi client.
Stale matches remain available for inspection, not Revert.

Overlapping agent leases invalidate current attribution.
Later operations by another owner invalidate historical restoration.
Invalidation retains failed-restore snapshots within existing storage and lifecycle limits; it does not establish attribution for external writers.

**Evidence:** Offline tests cover capture limits, editor changes, concurrent ownership, worker failure and Stop followed by a successful request.

### Direct shell

Direct shell supports only Pi 1.3.0, 1.5.2 or 1.10.0.
Read-only proposal enforcement remains active.
`!!` excludes model context, not Pi history or exports.
Direct shell rejects attachments and queues, and its effects cannot be restored.
If abort or final evidence is lost, the client disconnects without replay.

**Historical evidence:** The unit, browser, native and packaged results in [Native parity validation](native-parity-validation.md) do not validate the [permission change](#claude-code-permission-prompts).
Interactive TUI, remote and other-platform checks remain unverified.

### In-flight instructions

Queue ordinary text, text context or images.
After checking the resource, the host rejects **Steering** and **Follow-up** if the original request has stopped or changed.
Queued items enter the transcript only when Pi reports delivery.
Unsupported or uncertain delivery disconnects without replay.
Pi queue grouping settings remain native.

**Evidence:** Deterministic fixtures cover RPC, request lifecycle, attachments and keyboard controls.

### Debug-context questions

Only checked js-debug read paths are covered; no evaluate or recursive capture.

**Evidence:** Tests use a simulated debug adapter and check when captures become invalid.

### Pi Settings

Opening either settings view does not start Pi.

- **Pi: Extension Settings** opens native VS Code Settings filtered to this extension.
  VS Code manages scope, validation, save-on-edit and Reset.
  The former custom page’s limits of 4,096 characters per string, 100 items per list and 16 KiB per serialized list do not apply.
  Native Settings editability does not authorize runtime actions.
  Host checks block untrusted launches and resource activation independently of edits to `pi.approveProjectResources`.
- **Pi: Pi Configuration** edits [Pi files](#native-pi-settings), not the running session.
  **Advanced** contains **Open Pi settings dialog…** and **Manage MCP servers…**, which open the existing native dialogs.

#### Editing Pi Configuration

1. Under **Save to**, choose **Global Pi** or **Project Pi**.
2. For an inherited, read-only value, choose **Set global override** or **Set project override**.
   This opens a draft without writing the file.
3. Choose **Save** for each row, including MCP metadata.
   You can save an override equal to the inherited value.
   **Discard changes** removes only the draft.
   To remove only the saved value at that scope, use **Remove global override** or **Remove project override** in the row menu.

There is no Save All or Reset All.
Failed saves and scope changes preserve drafts by scope and key.
A stale draft requires an explicit **Reload row**.
The secondary **Reload saved values** action reads saved values and preserves unrelated drafts without reloading Pi resources.

**Storage and safeguards:** The panel receives validated common settings and safe MCP metadata, not raw files, unlisted settings, MCP transports or credentials.
Only validated common-setting drafts within the storage limit can be recovered; MCP data is excluded.
Native file operations still require trust, canonical paths, dirty-buffer checks, member-level patches and revision checks.

**Runtime effects:** Saving only changes files; it does not update or restart running sessions, approve resources or connect servers.
Project overrides are inactive without approval.
**Review project approval setting** opens `pi.approveProjectResources` without granting approval.
Neither saved values nor drafts establish what a running session uses.
Resumed-session values and launch overrides can still take precedence.

**Restart Pi…** requires separate confirmation.
Cancellation or failure retains saved files and drafts; failure leaves runtime state uncertain.

#### Earlier settings checks

**Inline form:** Offline model/host tests and the settings browser fixture covered inline controls, native scopes, inheritance, reset, stale drafts, bounds, secret exclusion, keyboard focus, themes and layout.
The macOS arm64 Extension Host fixture exercised the production form protocol and cold operation owner on VS Code 1.140.0 and 1.143.0.
These checks predate the native Settings route and compact Pi Configuration layout.

**Native Settings route and compact layout:** These results predate the configuration usability change and do not verify its revised controls or host routes.
They used disposable local profiles and fixture responses, not a live provider or external MCP server.

- The offline suite passed 99 test files on macOS arm64, with 1,466 tests passed and three skipped.
- The standalone Settings browser fixture passed explicit saves, menus, stale recovery and focus, bounded draft migration, secret exclusion, CSP and 24 width/theme combinations.
  Rich-content checks also passed.
- Native Extension Host checks passed on VS Code 1.140.0 and 1.143.0, including separate Restricted Mode runs that rejected process launches.
  Focused native UI checks passed on both versions for all 11 controls, native array edits, category labels, User/Workspace save-on-edit and scoped Reset.
  They also covered the separate Pi Configuration singleton, three native themes, draft recovery, keyboard actions, explicit file Save and Reset, and focus return.
- A local VSIX package and extracted bundled-runtime smoke check passed with one test worker.
  The first concurrent package attempt hit an existing RPC fixture timeout.
- Virtual-workspace rejection had unit coverage, not a native virtual-window run.
  The run excluded full Linux UI and annotation suites, Windows native behavior, actual remote-user targets, Remote SSH/WSL/container, screen readers, live providers and external MCP servers.

**Upstream overflow menu:** These results do not validate the merged source.

- Linux x64 unit checks passed 1,494 tests with three skipped across 99 files.
  Settings browser and rich-content checks passed.
- Focused native UI checks passed on VS Code 1.140.0 and 1.143.0 for the ordered direct menu entries, keyboard opening/Escape, both destinations, the cross-link and no standalone gear.
  Both commands declare gear icons, but the tested native overflow menus rendered text labels without icons.
- Passive settings routes did not start Pi.
  Menu checks followed one fixture Sidebar startup and added no process or model request.
- The run excluded remote, native virtual-workspace, Windows/macOS, real screen-reader, live-provider and installed-package UI checks.

#### Merged configuration and overflow-menu checks

Linux checks passed again after merging `origin/main` (`37758e4`), including adjacent ordered menu entries, the renamed cross-link, keyboard opening/Escape and no extra process or model request after fixture Sidebar startup.

- The rerun passed 102 test files (1,596 tests passed, three skipped), settings and rich-content browser suites, and minimum-version native Extension Host and Restricted Mode checks.
- Focused native Settings UI checks passed on VS Code 1.140.0 and stable 1.143.0 for all 11 native controls and all eight Pi file controls at both scopes.
- The settings browser matrix passed 36 row-menu states and 18 Advanced menu layouts in three themes, including restart feedback recovery, scoped removal, local discard and stale-draft recovery.

See [Current validation](native-configuration.md#current-validation) for commands and local captures, and [External handoff](native-configuration.md#external-handoff) for unverified usability, platform, remote, and screen-reader checks.

### Pi extension status and text widgets

The reference is public Pi 1.3.0 RPC.
There is no snapshot endpoint, terminal component factory, ANSI styling or verified extension identity.
Unsupported runtimes show no extension area.

**Evidence:** Checks cover input limits, rapid updates, client and panel changes and 224 browser layout and keyboard fixtures.
The cleanup passed Linux native checks on VS Code 1.106.0 / 1.142.0.
Earlier workspace-alias and packaged-install checks predate this relocation; see [Native parity validation](native-parity-validation.md).

### Thinking blocks

Public Pi 1.3.0 shapes are the reference, not a new minimum.
Missing thinking is not an error; hidden reasoning and opaque signatures are not displayed.

**Evidence:** Fixtures cover streaming updates, lifecycle, limits, exclusion from persisted transcripts, keyboard controls, themes, focus and scrolling.
Minimum/current Linux native, workspace-alias and packaged fixtures passed, including history recovery after reload; see [Native parity validation](native-parity-validation.md).

### Rich panel responses

If Mermaid fails to load, the diagram source remains visible.
Rendering remains bounded, with no raw HTML, full TeX documents, arbitrary Mermaid configuration, or terminal-renderer parity.

**Evidence:** Coverage includes renderer tests, headless CSP, lifecycle and layout checks and VS Code 1.106.0 native UI fixtures.

### Codex side-by-side chat panel

Blocking errors and cleanup warnings keep a separate non-dismissible notice and diagnostic action.

**Evidence:** See the [fixed-status checks](#fixed-primary-composer-status).
Windows/macOS client, remote and real assistive-technology checks were not rerun.

### Codex context from open files and selections

Ask About Selection, the Ask Pi code action and Ctrl+Alt+A (Cmd+Alt+A on macOS) stage an unsent reference in the current Sidebar or Pi editor composer.
Each invocation returns focus to the composer, even when the same conversation is already visible.
Staging preserves the session, history and draft.
Attachment count, size and total limits apply.
Different ranges on the same line stay distinct; capturing the same range again replaces its snapshot.

**Ordinary Ask:** Add or remove references, describe the work and choose **Send**.
During a request, ordinary Ask references enter the queue only on explicit submission.

**Prepared actions:** Modify, Explain, Fix, Review, Document and Generate Tests prepare a labelled read-only action with a visible default description and **Cancel**.

- Modify requires a user description.
  Other presets combine their fixed request with optional composer details on Send.
- Cancel keeps references and text.
  Changes to required references or the session invalidate the action; a stale action never becomes an ordinary request.
- Prepared read-only actions cannot queue, run shell or slash commands, start background work or submit through the Sessions new-session route.
- No editor action writes files during preparation.
  Preview actions keep read-only generation and the existing native Preview/Apply checks.
  [Clearing a proposal during validation](../src/test/editProposalLifecycle.test.ts) blocks pending diffs and writes.

**Evidence:** Offline command, host and browser regressions cover all menu entries, source changes, ID/reference/session invalidation, cancellation, retry policy, busy submission guards, asynchronous preparation/approval races and rejection of incomplete required references.

The isolated native `selection` fixture passed on Linux VS Code 1.140.0 with fixture Pi only.
It checks first-open staging, draft and focus, keyboard capture, multiple references, removal, every menu preset, explicit read-only Preview/Apply/Undo, session/history retention, busy policy guards and ordinary queue acceptance.
It does not simulate queued execution.
The rich-content browser suite also passed.
Other platforms, remote hosts and live providers were not checked for this change.

### Codex cloud task review locally

Legacy tasks without verified origin cannot import.
Model test claims are not evidence.

**Evidence:** Tests cover Git results, partial failures and task metadata after reload.

### Copilot change review and revert

Each foreground tool call appears at its conversation position, collapsed by default during execution and after completion.
Manual disclosure choices survive output updates and history refresh.
Pi history restores retained calls; VS Code workspace storage does not cache tool payloads.
At most 30 calls share transcript limits.
Oversized entries retain the answer before tool details.

Revert covers only pre-captured regular edit/write files.
Review shell and uncertain effects in Source Control.

### Native Pi settings

Use a trusted, file-backed workspace.

- **Global Pi** uses `~/.pi/agent` or `PI_CODING_AGENT_DIR` on the Extension Host.
- **Project Pi** uses `.pi` in the launch workspace (first workspace folder, no multi-root selection).

Enter Provider ID and Model ID manually because cached model data has no independently verified workspace or session origin.
Enter ordered model patterns one per line.
Startup model patterns require an explicit restart and are not access control.

The first override save creates only the necessary file and missing Pi directories.
Reading settings, changing scopes, discarding drafts and resetting an absent value create nothing.
Existing `settings.json` and `mcp.json` files have an advanced editor with a warning and normal VS Code Save and backups.
For absent files, save a common control first.

### Native runtime settings

Runtime changes also request a Global Pi save.
Acknowledgement does not verify disk persistence.
Pi reports queue modes and compaction, but retry state is unknown.

### Native MCP management

The list shows configured servers, not live connections.
Listing servers reads no auth files and makes no connections.
Full in-panel OAuth and live state remain unsupported.

- Edit enabled state and exposure at the selected scope, including inactive Project entries, without activating them.
  Project metadata overrides preserve inherited transport and credentials.
- Use **Manage MCP servers…** to add servers, edit transports, run diagnostics or open an existing `mcp.json` in the advanced editor.
  Diagnostics omit credentials, environment, headers and commands.
  CLI checks need execution and network approval and can use different saved trust.
- Use Pi for credential entry and the controlled terminal for interactive authentication.
  `/mcp` ownership is checked before terminal guidance.

**Evidence:** Actual Pi local stdio fixtures verify direct/deferred/codemode/hidden/per-tool exposure, resources, replacement/disabled ownership, errors and read-only denial.
See [Native configuration contract](native-configuration.md) and [Native parity validation](native-parity-validation.md).

### Native MCP and external tools

Pi supplies MCP and external tools, not an Extension Host MCP client.
Each server or bridge is a separate dependency.
Server annotations are unverified.
Pi and installed extensions control permissions, including MCP tool permissions.

### Bridge lifecycle safety

Events from an old session cannot reach its replacement.
Current connection failures still report a disconnect.
There is no automatic restart or request replay.

**Evidence:** Offline coverage includes a Pi 1.3.0 reference check.
Native UI, macOS, remote and live-provider behavior require separate checks.

### Claude Code permission prompts

pi-vscode adds no built-in tool confirmations or extra `!` / `!!` approval in the Sidebar or controlled TUI.
Pi-requested dialogs remain unchanged.
Trust and project-resource approvals, read-only enforcement, Preview/Apply, stale checks and other workflow confirmations still apply.

**Historical evidence:** Earlier permission checks do not validate the removal of built-in confirmations.

### Image-aware chat

Submitted images appear as responsive thumbnails with keyboard preview on the user turn that consumed them.
The VS Code transcript cache does not store image bytes.
Missing images appear as labelled placeholders.

### Provider authentication

Authentication uses built-in provider metadata only and generic prompt labels.
An explicit restart refreshes a running Pi.
Sign-out does not revoke provider access or unset environment credentials.

**Evidence:** Fixtures cover fake providers, browser and device flows, manual redirects, cancellation and secret-free diagnostics.
Native dialog fixtures passed on minimum/current Linux, aliases and packaged builds.
This does not verify every provider, live authorization or remote authorization.

### Session export/import

Full-tree JSONL export and legacy migration are not implemented.

**Evidence:** Tests cover tree, reference and image limits, collision-safe writes, stale, cancelled or failed activation, and import destinations for unsaved sessions.
They also check imported history during activation and reject history from replaced clients or active requests.
Native dialogs passed on minimum/current Linux, aliases and packaged builds.
A network-free SDK comparison for an explicit supported Pi 1.3.0, 1.5.2, or 1.10.0 installation is available through `scripts/test-isolated-sdk.mjs`.

### Reviewed session sharing

The payload limit is 2 MiB.
Anyone with the link can read a non-public gist; it is not confidential.
Radius remains blocked pending a public transport.

**Evidence:** Tests check the exact payload and arguments sent to a fixture CLI, returned gist URLs and uncertain completion without replay.
Validation used no private Pi sharing imports or real uploads.
