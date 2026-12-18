# Pi Feature Matrix

This matrix maps the capabilities advertised by the four requested reference extensions to the Pi workflow implemented in this repository.
Vendor-owned hosted services cannot be reproduced by a local extension, so those rows name the external dependency and the available Pi-local alternative.

The minimum supported VS Code version is 1.146.0.
Validation results for older versions are historical evidence, not the current compatibility contract.

[Pi terminology](PI_TERMINOLOGY.md) maps core API names to extension-only views and adapters.
Public command IDs, settings, stored keys and protocol fields remain stable.

The fixed primary status contract is current behavior; validation results elsewhere in this matrix predate that relocation unless explicitly stated.
They do not prove fixed placement, reserved idle geometry, or single-region announcements.
Tool output, background/workflow cards, and requested extension-widget placements are unchanged.

Pi and installed extensions own tool and shell permissions.
pi-vscode adds no built-in tool confirmations or extra `!` / `!!` approval in the sidebar or controlled TUI.
Without a permission policy, execution can proceed with no confirmation.
Pi-requested dialogs remain unchanged.
Trust/project-resource approvals, read-only enforcement, Preview/Apply, stale checks and other workflow confirmations remain in place.
Earlier permission-validation results are historical, not evidence for this removal.

Use `pi.*` commands and settings.
Old identifiers and cached state are not migrated.
Persistent Pi session files and exact legacy global bridge cleanup paths are unchanged.

| Reference capability | Pi workflow | Status / evidence |
| --- | --- | --- |
| Bundled default Pi runtime | Pi 1.10.0 on the workspace Extension Host, shared Pi stores, external override and reset by scope | [Runtime behavior and validation limits](#bundled-default-pi-runtime). |
| Fixed primary composer status | One permanent composer area, with quiet idle space and wrapping actionable text | [Status behavior and checks](#fixed-primary-composer-status). |
| Visible submission blockers | Non-neutral blockers share primary status; neutral empty input uses only a tooltip and accessible description | [Submission descriptions and checks](#visible-submission-blockers). |
| Latest-output navigation | Keyboard-accessible Jump to latest, bounded New output indicator and preserved manual reading | [Reading position and checks](#latest-output-navigation). |
| Panel clipboard and send feedback | Tool input/output Copy uses the VS Code clipboard; mixed text/image paste keeps text; drafts clear only after acceptance | [Clipboard and acceptance checks](#panel-clipboard-and-send-feedback). |
| Operation diagnostics | Shared **Output → Pi** log, explicit **Show Output**, and short results and uncertainty instructions in the Sidebar | [Logging boundaries and evidence](#operation-diagnostics). |
| Text draft recovery | Opt in through More → Conversation details, then restore or discard saved text, or disable recovery and discard all drafts | [Storage and recovery evidence](#text-draft-recovery). |
| Discoverable file context and accessible messages | Submission help and the input description explain snapshots and path insertion; messages have accessible headings | [Context and accessibility limits](#discoverable-file-context-and-accessible-messages). |
| Space-filling Sessions list | Recent sessions use the available height above the composer, with internal scrolling and View all search | Offline checks cover entries beyond the former three-row limit, responsive height, scrolling, search, and composer access. |
| Skill titles for saved sessions | Unnamed saved sessions show the `/skill:` command and its arguments instead of expanded skill instructions | Implemented. |
| Quick session switching | Switch Session, View all and Previous/Next select live or saved sessions during ordinary work | [Current routing and validation](#concurrent-sidebar-sessions). |
| Concurrent Sidebar requests | Run ordinary requests in separate conversations without stopping either one | [Behavior and current validation](#concurrent-sidebar-sessions). |
| New/resumed Sidebar conversation during work | Use New Session, Resume Session or the Sessions composer without replacing the running conversation | [Admission and mutation boundaries](#concurrent-sidebar-sessions). |
| Sessions activity | Status icons distinguish activity from cleanup and delivery warnings | [Activity semantics](#concurrent-sidebar-sessions) and [icon legend](USER_GUIDE.md#concurrent-sidebar-sessions). |
| Unread Sidebar results | Follow the latest output to mark a result as read; selecting the conversation is not enough | [Unread semantics](#concurrent-sidebar-sessions). |
| Concurrent interactive editor sessions | Pi: New Concurrent Session and the Pi view-title **+** open editor panels that share capacity with the Sidebar | [Concurrency contract and earlier validation](#concurrent-interactive-editor-sessions). |
| Sidebar slash commands | Local session, model, thinking and settings shortcuts before connection; explicit command and skill discovery | [Slash command behavior and checks](#sidebar-slash-commands). |
| Grouped native session actions | Search **More…** for grouped actions, including Conversation display → Word wrap / Conversation details | Checks cover grouping, description filtering, cancellation, stale actions and host safeguards. |
| Transcript code wrapping | More… → Conversation display → Word wrap shows On/Off, off by default and local to the view | [Display-only behavior](#transcript-code-wrapping). |
| Bounded conversation search/history | Find literal text in the current window, or navigate to Earlier history or Latest history | [History bounds](#bounded-conversation-searchhistory). |
| Temporary passage annotations | Primary-only whole-line highlights, literal hovers and read-only native comments; collapsed by default, with an initial-state setting | [Annotation contract and evidence](#temporary-passage-annotations). |
| Theme-aware Pi editor button | The editor-title Open Sessions action uses separate light and dark Pi icons | Manifest tests check theme mappings, explicit colors and matching shapes. |
| Native Pi extension dialogs | Single-line input, explicitly accepted non-secret multiline editor, and full read-only review before timed confirmation | [Dialog boundaries and evidence](#native-pi-extension-dialogs). |
| Approved Pi resource reload and restart | Local `/reload`, Reload Pi Resources, and separately confirmed Restart Pi with current launch policy | [Resource-control evidence](#approved-pi-resource-reload-and-restart). |
| Pi session branches | Bounded tree browser, selected user fork, active-branch clone and no-summary navigation | [Branch behavior and limits](#pi-session-branches). |
| Pi terminal compatibility and ownership | Contextual compatibility help and policy-equivalent terminal handoff | [Ownership and terminal limits](#pi-terminal-compatibility-and-ownership). |
| Windows Pi process launches | Use bundled Pi or select a native executable or standard npm Node shim for external Pi | [Windows launch evidence](#windows-pi-process-launches). |
| Git change review | Confirm immutable staged, unstaged, working-tree, or merge-base-to-HEAD snapshots; navigate findings in Problems | [Git review evidence](#git-change-review). |
| Semantic code context | Attach provider-backed definitions, references, callers, callees and symbols; query metadata through `vscode_code_context` | [Semantic context evidence](#semantic-code-context). |
| Workspace diagnostic repair | Select errors/warnings, inspect full file snapshots, preview selected hunks across files, Apply once | [Diagnostic repair evidence](#workspace-diagnostic-repair). |
| Selective application | Choose deterministic hunks, preview the combined selection, Apply once | [Hunk application evidence](#selective-application). |
| Composer file completion | Local `@` workspace suggestions capture inspectable attachment snapshots; Tab accepts visible path-only suggestions without reading contents | [Completion evidence and limits](#composer-file-completion). |
| Context inspection | Attachment-only text counts, image counts, exact snapshots through Attach → View attachments, explicit edit/redact/refresh, bounded memory-only pins | [Inspection evidence and limits](#context-inspection). |
| Failed-test repair | Explicit process command or supplied failure log, read-only proposal, approved save/rerun | [Test-repair evidence and limits](#failed-test-repair). |
| Request checkpoints | Bounded pre-prompt snapshots, coverage report, preview and guarded restore | [Checkpoint evidence and limits](#request-checkpoints). |
| Direct shell | Run `!command` or `!!command` in an idle session, with plain-text results, Stop and a finite deadline | [Shell contract and evidence](#direct-shell). |
| In-flight instructions | Steer, keyboard-only Follow-up, Stop and draft recovery; see Submission help | [Queue evidence and limits](#in-flight-instructions). |
| Debug-context questions | Explicit bounded paused Node.js capture, variable selection, inspection/redaction, read-only question | [Debugger evidence and limits](#debug-context-questions). |
| Pi Settings | Pi view title **⋯** → Extension Settings for VS Code settings or Pi Configuration for Pi files | [Settings behavior and evidence](#pi-settings). |
| Pi extension status and text widgets | Text-only status in More → Conversation details and widgets above or below the editor, separate from host controls | [Extension UI evidence and limits](#pi-extension-status-and-text-widgets). |
| Thinking blocks | Collapsed **Thinking** plain-text disclosures during streaming and Pi history refresh, including thinking-only and redacted responses | [Thinking evidence and limits](#thinking-blocks). |
| Rich panel responses | Markdown tables, nested/task lists, quotes, links, strikethrough, highlighted code, KaTeX math, and Mermaid flowchart/sequence SVG | [Renderer evidence and limits](#rich-panel-responses). |
| Codex side-by-side chat panel | Quiet idle composer, attachment and model/thinking controls, fixed primary status, separate Stop and blocking notices | [Panel behavior and evidence](#codex-side-by-side-chat-panel). |
| Codex context from open files and selections | Selection, current file, file picker, diagnostics, terminal text, and image attachments | [Attachment and selection evidence](#codex-context-from-open-files-and-selections). |
| Codex edit and preview changes | Review editor proposals in the Primary Pi Chat session and **Preview** the diff before **Apply** | Implemented. |
| Codex cloud delegation | Independent background and detached-worktree Pi agents with streamed tracking | Local equivalent implemented; OpenAI-hosted Codex Cloud remains an OpenAI service dependency. |
| Codex cloud task review locally | Inspect actual isolated-task results and explicitly import selected files into the originating worktree | [Task import evidence and limits](#codex-cloud-task-review-locally). |
| GitHub Copilot inline completion | Manual or opt-in automatic VS Code ghost-text completion | Implemented. |
| GitHub Copilot next edit suggestion | `Pi: Suggest Next Edit` predicts one focused whole-file change and opens a diff preview | Implemented local equivalent; Copilot's proprietary ranking model is a GitHub service dependency. |
| Copilot Chat conversational assistance | Dedicated Pi view plus native `@pi` Chat participant and slash commands | Implemented. |
| Copilot inline chat | `Pi: Inline Edit` targets the selection or current line, routes into persistent Pi Chat, preserves follow-up context, and previews edits | `Ctrl/Cmd+I` runs Quick Fix (`pi.quickFix`), with an Inline Edit fallback only when no relevant diagnostic exists. |
| Copilot Ask/Edit/Plan/Agent modes | Pi-default conversation without extension-defined modes | Deliberately uses Pi's default tools and extension-contributed tools instead of recreating Copilot modes or fixed allowlists. |
| Copilot autonomous multi-step agent | Persistent Pi RPC conversation reads, edits, runs commands, tests, retries, and self-corrects | Implemented using Pi's default coding toolset. |
| Copilot central session management | New, name, resume, compact, export, terminal handoff, foreground, and background sessions | Implemented in the Pi conversation view. |
| Copilot Plan-to-implementation handoff | Plan and build welcome actions create ordinary prompt drafts in the same Pi-default session | No special mode transition or runtime restart is required. |
| Copilot change review and revert | Chronological tool calls, changed-file cards, request history, Source Control, diff, open, and stale/dirty-safe revert | [Tool history and recovery limits](#copilot-change-review-and-revert). |
| Copilot custom instructions | Pi global/project AGENTS.md and Pi system/settings resources | Implemented through normal Pi resource discovery and explicit project trust. |
| Copilot skills and custom agents | Pi skills, prompt templates, extension commands, contributed tools, and background agents | Implemented and discoverable through `/skills`, `/commands`, `/skill:` suggestions, and **Commands and Skills**; tool discovery is not restricted by a fixed allowlist. |
| Native Pi settings | Eight inline common-setting controls at Global Pi/Project Pi scope, with existing native management available through the Command Palette | [Native settings contract](#native-pi-settings). |
| Native runtime settings | Explicit idle foreground steering mode, follow-up mode, auto-compaction and auto-retry setters | [Runtime settings limits](#native-runtime-settings). |
| Native MCP management | Edit server settings, run a separate CLI diagnostic or authenticate in the controlled terminal | [MCP evidence and limits](#native-mcp-management). |
| Native MCP and external tools | Pi's built-in MCP and tools supplied by installed Pi extensions, including third-party MCP bridges | [External-tool boundary](#native-mcp-and-external-tools). |
| Bridge lifecycle safety | New sessions and resource reloads cancel pending requests from the previous session | [Bridge evidence and limits](#bridge-lifecycle-safety). |
| Claude Code editor awareness | Current file, selection, diagnostics, files, images and terminal context, plus Pi tools for editor access | Implemented through an authenticated loopback bridge. |
| Claude Code autonomous file/terminal work | Foreground and background sessions use Pi's default edit/write/bash tools | Implemented. |
| Claude Code permission prompts | Pi and installed extensions own permissions; no pi-vscode built-in tool/shell confirmation policy | [Permission boundary](#claude-code-permission-prompts). |
| Claude Code subagents | Independent foreground, background and worktree sessions | Implemented local equivalent. |
| Claude Code custom slash commands | Pi extension commands, prompt templates and skills | Implemented. |
| Claude Code terminal-style interface | Open the Primary Pi session in an integrated terminal | Implemented. |
| Claude Code subscription/model choice | Pi's provider authentication, subscription OAuth, API keys, model catalog, and thinking levels | Implemented by reusing Pi; provider subscriptions remain provider dependencies. |
| Image-aware chat | Select or paste (Ctrl/Cmd+V) PNG, JPEG, GIF or WebP images with a supported model | [Image lifecycle](#image-aware-chat). |
| Provider authentication | Separate sign-in and sign-out commands, masked input and explicit host and store approval; Pi 1.3.0, 1.5.2, or 1.10.0 only | [Authentication evidence and limits](#provider-authentication). |
| Session export/import | Full-tree HTML export, active-branch JSONL export and same-workspace v3 tree import as a retained copy | [Session-transfer evidence and limits](#session-exportimport). |
| Reviewed session sharing | Inspect and redact active-branch JSONL, choose a destination and approve a non-public GitHub gist upload through `gh` | [Sharing evidence and limits](#reviewed-session-sharing). |
| Hosted pull-request agent | Foreground/worktree sessions can use installed `git` and `gh` tools to create branches, commits, pushes, and PRs | Local orchestration implemented; GitHub credentials and hosted repository access are external dependencies. |
| Cross-machine cloud synchronization | Exported sessions and Git/remote-provider workflows | Requires an external storage or hosted-agent service; no vendor-neutral synchronization service exists in this local extension. |

## Workflow details and evidence

### Bundled default Pi runtime

An unset, empty or whitespace-only `pi.executablePath` selects bundled Pi without system Pi or Node.js lookup.
Any nonempty value, including a saved `pi`, selects external Pi without rewriting configuration.
Reset removes only the chosen target override; another effective override can still win.
The choice applies to extension launches, helpers and controlled terminal handoff, not ordinary terminals.

Extension releases own bundled runtime updates.
Bundled Pi blocks CLI `update` even with a custom `npmCommand`; external updates are unchanged.
Pi 1.10.0 has no built-in TUI `/update` route.

Ordinary Pi stores, credentials, sessions, resources and provider environment are reused without migration or new isolation.
Helpers keep disposable directories and their environment allowlist.
User-installed extensions must support Pi 1.10.0 for bundled launches; broader external runtime compatibility is not verified.
Isolated helpers and direct-shell discovery accept exactly Pi 1.3.0, 1.5.2, or 1.10.0, not version ranges.
Canonical resource metadata, safety, approval, and isolation checks remain unchanged.
See [Pi 1.10.0 regression checks](BUNDLED_RUNTIME_VALIDATION.md#pi-1100-regression-checks) for the current SDK and extracted-runtime evidence.
Earlier Pi 1.3.0 and VS Code 1.140.0 / 1.143.0 validation below is historical and does not establish reruns for these updated dependencies.
Settings opening does not start or validate Pi, and launch failures have no PATH fallback or operation replay.
Trust, tool permissions, Preview/Apply, and ownership rules remain unchanged.

Reload remembers only session paths with a readable saved header and matching workspace; unsaved state clears the previous restore reference.
An absent legacy restore file automatically starts a new session without a confirmation dialog.
A short Sidebar notice reports the recovery; only the restore reference is cleared, without changing existing session files or executable overrides.
Invalid headers, missing header workspaces, permission failures, and invalid bundled assets do not enter this missing-file route.
Bundled Pi fails for those errors; external Pi retains its earlier automatic fresh-session fallback for other restore errors.
Offline regression tests cover automatic bundled and external recovery, Sidebar warning events, preserved session files, changed startup origins, and storage failures.

The universal package excludes the unused GPL Doom example.
Including native assets for Linux, Windows and macOS arm64/x64 does not prove that all targets work.
See [Bundled runtime validation](BUNDLED_RUNTIME_VALIDATION.md) for discovery evidence, final-gate status, license disposition, and retained platform/remote/provider handoff.

### Open a worktree in a new window

**Pi: New Worktree in New Window** uses VS Code’s built-in Git extension to create a named branch from the selected repository’s HEAD and open its worktree in a new window.
The command needs a trusted, local desktop workspace and a repository discovered by Source Control.
It does not move sessions or uncommitted changes and does not remove the worktree on close.
See [the worktree instructions](USER_GUIDE.md#open-a-worktree-in-a-new-window) for recovery and shared-folder limits.

### Concurrent Sidebar sessions

During an ordinary request, you can select a live conversation, open a saved one or start a new one without interrupting the request.
Opening an unloaded conversation starts a separate runtime.
Native Switch and Previous/Next reveal the selected conversation even when the Sidebar is hidden.
An editor-owned file reveals its existing panel instead of creating another writer.
The next cycle command continues from that panel's position without changing the Sidebar binding.

Each conversation keeps its own transcript, drafts, attachments, queue, model and thinking settings, proposals, checkpoints and Stop action.
Switching conversations does not retarget accepted work or native dialogs.
Check the source conversation shown in each dialog.

| Host-owned status | Meaning |
| --- | --- |
| Idle | No owned current-window request outcome; saved history does not infer success. |
| Running | Accepted startup/submission, request/tools, retry, compaction, queue draining, or settlement is active. |
| Waiting for input | A live source-bound input/selection/editor/approval request needs a response. |
| Completed | The request settled successfully, including queue reconciliation; content and edits are not certified. |
| Failed | Startup/request failure or unexpected disconnect prevented settlement. |
| Stopped | Explicit cancellation settled. |

Only Running rotates, and it stays static with reduced motion enabled.
To check spoken output, use two fixture sessions with different states, one unread, in an isolated VS Code profile with a desktop screen reader.
Focus each row with the keyboard and confirm that it announces the title, status, and any unread result without confusing repetition.
Browser checks cover accessible names, not speech on specific screen-reader and platform combinations.
The unread dot remains separate from the status icon.
Connection, delivery uncertainty, and cleanup warnings remain distinct from these labels.
Only a settled result or actionable failure counts as unread, not progress updates.
To mark the result as read, display it in the visible conversation while following the latest output.
Selecting a row, viewing earlier history or reading a previous result does not clear a newer result.
Transcript New output/Jump to latest remains a separate feature.

One fixed admission pool permits **one Primary plus eight additional interactive runtimes total across Sidebar entries and editor panels**.
Retained idle entries and quarantined cleanup count toward the additional eight; capacity rejection does not evict work or lose a draft.
Discovery covers up to 100 saved sessions within a 64 MiB read budget.
Live sessions remain selectable.
An additional Sidebar session opens without a confirmation dialog and shares workspace files without worktree isolation.
Auxiliary **Close Session** confirms before stopping its work or discarding unsent memory-only state, retains saved Pi history, and cannot discard protected failed-restore data.
If cleanup is uncertain, the slot and session file stay reserved and exclusive operations in that workspace stay blocked until reload.

**Primary** is the stable window-service owner, not current display selection.
Terminal environment/handoff/recovery, restart, annotations, editor actions, review/repair/debug, settings/authentication, transfer/sharing, and public bridge broadcast remain Primary-owned.
Selection and panel focus do not silently retarget global commands.
Ordinary requests can overlap, but direct shell, session or resource changes, Apply, import and checkpoint restore require exclusive workspace access.
Overlapping requests can invalidate checkpoints in the same workspace.

Hiding or reopening the Sidebar does not stop work; deactivating the extension does.
Activity, unread state, auxiliary transcripts and auxiliary restore references are memory-only.
Reload does not automatically restore auxiliary sessions, restart their requests or replay queues.

Validation on 2026-11-17 used Node.js 26.8.2 and network-disabled `bwrap` copies with isolated stores/profiles, not a live provider.
The ownership suite passed 71 tests after the 2026-11-18 review fixes, including cancelled submissions, promoted draft ownership, transactional construction, uncertain cleanup, unchanged-binding navigation, and shared image eviction.
Twelve direct-shell lifecycle regressions verify owned settlement and unread results without weakening exclusive admission.
The single-document Sidebar browser fixture verified eight entry bindings, six activity labels, independent Stop, delayed image origins, drafts/reading position, stable focus, and guarded acknowledgements with zero CSP, page, console, or unexpected-network errors.

| Initial full-workflow gate | Result on 2026-11-17 |
| --- | --- |
| Compile and full `npm test` | Passed: 114 files, 1,940 tests passed, three existing skips. |
| Documented Biome 2.5.13 check | Passed with warnings/information; no errors. |
| Full rich-content, thinking-picker, and settings browser suites | Passed; thinking picker covers 864 layout cases. |
| VS Code 1.146.0 native Extension Host, Restricted Mode, and full UI | Passed with deterministic RPC fixtures and a private virtual input seat. |
| Current stable native Extension Host, Restricted Mode, and full UI | Passed; stable was independently resolved to 1.146.0, commit `69047191fc427f2f92828279aae1d90d8eeda7ab`. Offline launchers used that verified cached artifact. |

[Development scenarios](DEVELOPMENT.md#sidebar-concurrency-validation) cover the four requested capabilities and Primary-only limits.
Earlier editor-session evidence below is historical and does not validate the new shared pool or concurrent Sidebar routing.
Full native UI runs verify A-running → saved B cold startup → fresh C → retained A, separate drafts, hidden B unread results, inactive B native input replies, and B-only Stop while A completes.
Retained selection issues zero RPC `switch_session` calls.
Cold first sends and Sessions-composer promotion clear only their exact accepted draft across recovery-owner changes; newer text remains protected.
The 2026-11-18 fixes restored row navigation after cancellation, rejected admission, no-op selection or editor reveal without changing the Sidebar conversation.
After Pi replaces a session, verify the session and clear any blocked composer text before sending or starting background work.
Fourteen composer-context tests cover this guard, including view changes, late acceptance, approval races, first file assignment and delayed text or empty reports.
The browser fixture keeps old nonempty input blocked until clear, even when new host metadata still reports an empty unblocked composer.
Six accepted-submission lifecycle tests cover detached Primary/auxiliary delivery, newer and blocked text, inactive owners, and acceptance after reconstruction.
The browser fixture also checks restored-composer acceptance without a local submission token and rejects old tokens, mismatched host revisions, and repeated acceptance over newer text.
The review-fix run passed all 115 unit files with 2,005 tests and three existing skips, the documented Biome check with no errors, and full rich-content, thinking-picker, and settings browser suites.
New browser checks verify row unlocking after an unchanged-binding reply, image recovery after B evicts A's payload at the 100-image limit, and same-revision acknowledgement after loading finishes, with zero CSP, page, console, or unexpected-network errors.
Nineteen further mock-host cases verify stable saved-to-live cycle positions, Primary checkpoint restoration after display-only Sessions browsing, admitted safety activation before prompts, and local settings at full capacity.
Local command failure, delayed acceptance, invalid arguments, and session details do not allocate or retarget a conversation.
The native checks above are retained initial-PR evidence; they were not rerun for these review fixes.
The fixtures also retain native settings, read-only review, Preview/Apply/Undo, queue, terminal ownership across reload, and explicit text-only draft recovery checks.
Native fixture corrections wait for file-watcher/editor updates and current pickers; they do not retry writes or change production guards.
Native concurrency runs produce `pi-sidebar-concurrency-before.png` and `pi-sidebar-concurrency-sessions.png` in the test temporary directory for visual review.

#### External handoff

| Responsible role | Prerequisite and action | Expected result / unverified behavior | Restriction |
| --- | --- | --- | --- |
| macOS/Windows maintainers | Use disposable native profiles and repeat concurrency, source-bound input, shortcuts, Stop, and cleanup fixtures. | Equivalent UI routing and process lifecycle; platform input and descendant cleanup remain unverified here. | Do not infer platform validation from Linux/WSL; preserve Windows cleanup warnings. |
| Remote maintainers | Use an authorized Remote SSH/WSL/container workspace with disposable stores and repeat the fixtures. | Processes and discovery stay on the workspace Extension Host; remote behavior remains unverified. | Local Linux under WSL is not Remote WSL evidence. |
| Accessibility/product reviewer | Review the generated before/workflow captures and keyboard/focus evidence with real assistive technology. | Understandable activity/unread semantics without lost focus or excessive announcements; subjective usability and actual announcements remain unverified. | DOM/native keyboard checks are not screen-reader acceptance. |
| Account owner | Obtain separate authorization before live-provider or account validation. | Provider behavior and external service effects remain unverified by deterministic fixtures. | No login, live calls, uploads, existing-profile installation, or publication was performed. |

No packaging or distribution change was needed; no VSIX, installation, publication, or live-provider validation is claimed for this change.

### Concurrent interactive editor sessions

Opening an editor session requires a trusted, file-backed workspace and confirmation that concurrent sessions share files without isolation.
Editor sessions stay with the original workspace folder for settings and reconnect.
If the folder is removed or points to a different root, startup and prompt submission fail instead of using another folder.
Editor panels count toward the [shared session limit](#concurrent-sidebar-sessions).
Each panel has its own conversation, draft, attachments, queue, model and thinking controls, and Stop.
Hiding a panel or switching tabs does not stop work; closing it shuts down only its runtime and retains saved Pi session files.
A slot becomes available only after verified cleanup.
If cleanup is uncertain, the slot and session file stay reserved and exclusive workspace operations stay blocked until reload.
Ordinary requests can continue, but checkpoint attribution in that workspace is unverified.
Inspect and stop residual processes before reloading; no request is retried automatically.

Panels do not reopen or restart after reload; cached transcripts are memory-only.
A saved session can resume through the Sidebar after its panel closes and writer cleanup is verified.
Existing Pi credentials, configuration, and session storage remain shared; separate runtimes are not a sandbox.

Panel focus does not redirect Sidebar navigation or Primary-only actions.
Use the Primary Sidebar session for transfer, sharing, authentication, review, repair, debugging, compatibility, terminal handoff and recovery, restart and annotations.

Only one session in this window can write to a given Pi session file.
Other windows and external processes are not locked.
Active background tasks retain the existing exclusive gate in their canonical workspace.

#### Earlier editor-session validation

The following evidence predates Sidebar concurrency and shared admission across both surfaces.
Offline host regression tests cover simultaneous requests, separate transcript and Stop routing, close/startup races, capacity and cleanup quarantine, single-writer reservations, deletion races, shared drafts, and origin-bound dialogs.
The full unit suite and host/browser compilation passed with locked dependencies and one test worker.
`npm run test:rich-content` passed with two independent Chromium documents using the bundled renderer.
The concurrency fixture verifies initial detail mode, hidden Sessions navigation, separate drafts, interleaved streams, and per-document Stop, with no CSP violations, page errors, or external requests.
The documented `biome check src resources` check passed with warnings and no errors.
A one-off macOS VS Code 1.146.0 native screenshot check used a disposable development profile and deterministic RPC fixture, without extension installation or model calls.
It verified native session-opening confirmation, two split editor panels with distinct session IDs and active requests, separate drafts, and Stop in one panel while the other kept working.
Post-review host regressions cover opened workspace aliases, multi-root reconnect, accepted queue recovery, already-detached stop completion, late capacity warnings, and exclusive exclusion after unverified cleanup.
Queue recovery tests also cover equal text with distinct image snapshots in the steering and follow-up queues, with both reported and unreported pending records.
A post-review macOS VS Code 1.146.0 check opened the workspace through a directory symlink and verified two native panels, distinct session IDs, concurrent requests, and independent Stop with the same offline fixture.
These focused checks are not a complete native UI suite.
The alias fixture selects a junction on Windows; this local run tested a macOS symlink only.
Remote, other platforms, reload, and live-provider behavior remain unverified for this change.

### Fixed primary composer status

Status stays above the input in Sessions and conversations, outside the scrolling transcript.
Idle reserves one line; longer messages and controls can wrap.

The priority is problems > submission blockers > progress > non-Ready results > quiet idle.
Fixed-status unit/browser checks and full Linux native UI suites passed on VS Code 1.106.0 / 1.142.0; see [Composer behavior and validation](COMPOSER_UX.md) for geometry, reading-position and coverage limits.

### Visible submission blockers

Empty input does not replace progress.
The input and Send/Steer button have accessible descriptions separate from the primary status announcement.
Host authorization is unchanged.
Unit/browser and Linux native UI checks passed for the new placement and descriptions; real screen-reader announcements remain unverified.

### Latest-output navigation

New output preserves the reading position and selected text.
Retained reading anchors survive history trimming.
Unit and offline Chromium regressions cover append, batched history diagrams, delayed Mermaid layout and acceptance focus; native/remote checks were not rerun.

### Panel clipboard and send feedback

You can copy up to 8,000 characters of tool input or output at a time.
Disabled/read-only composers reject image paste.
Acceptance preserves newer drafts and transcript focus; IME commit Enter is not Send.
Unit regressions cover these paths.
Native OS/remote clipboard and live-provider timing were not checked.

### Operation diagnostics

Log files can outlive a window; review before sharing.
No raw conversation/errors/stdio, automatic Output opening or telemetry.
Windows/macOS and Remote SSH/WSL/container routing/focus require environment-specific checks.

### Text draft recovery

Recovery stores only text for this workspace, not attachments, and never sends it automatically.
Primary, auxiliary Sidebar and editor sessions share consent, storage limits and Disable/discard-all.
Disabling recovery invalidates pending consent and stale draft bindings across subscribed views.
Accepting a send cannot clear another view's saved draft, even if the text is identical.
Offline regressions cover late acceptance, shared writers, replacement-view recovery offers, and the unchanged persistence envelope.
Earlier storage evidence below does not validate this multi-view behavior.
Recorded native checks verify active-row placement and Disable in Linux desktop SQLite on VS Code 1.106.0 / 1.142.0.
Earlier web-remote client IndexedDB evidence predates this relocation; remote controls were not rerun.

### Discoverable file context and accessible messages

Suggestions do not capture content.
Select a file snapshot and choose **Send**.
Reply headings keep their numbered accessible names and focus during streaming and history updates.
Earlier Orca evidence applies to the previous layout; this relocation needs separate screen-reader validation.
Automated accessibility assertions are not audible or human-usability checks.

### Transcript code wrapping

Wrapping affects only transcript code and source fallbacks.
It preserves reading position and bottom following without changing shell cards, widgets, copied text, files or saved settings.

### Bounded conversation search/history

A history window holds at most 100 messages and 250,000 characters of text and thinking combined.
Find text is limited to 1,000 matches.
Persistent Pi RPC rejects lines larger than 64 MiB.
Initial loading and request settlement fetch the full active branch, without pagination or model calls.
Full-response decoding and synchronous JSON parsing can still increase memory use and pause the Extension Host.
An oversized history response produces a Sidebar notice and an Output entry without raw data, error text or paths.
History failures preserve existing session references and files, without automatic new-session fallback or request replay.
Bridge frames remain limited to 1 MiB and one-shot Pi output to 5 MiB.
Omitted long-message text is labelled, not retrievable here.
See [Composer behavior and validation](COMPOSER_UX.md).

### Sidebar slash commands

Typing `/` in either Sidebar composer shows local commands before Pi connects and does not start Pi.
Settings and Conversation details do not start Pi.
Other runtime controls connect only on explicit submission.
Use `/skills` for loaded skills or `/commands` for all loaded resource types.
A selection inserts the command without sending it or changing project-resource approval.
Local names take precedence over duplicate Pi commands.
Only `/compact` accepts inline arguments; existing native controls handle other values.
Attachments and prepared actions block `/new` and `/resume`, but work, queues and dialogs in other conversations do not.
Other local commands retain their session’s idle and mutation checks.

Offline checks cover routing, suggestions before connection, skill filtering, cancellation, stale pickers, bounded cold-start handoffs, draft preservation and narrow menus.
Native Extension Host, remote, other-platform, and live-provider slash command checks remain unverified.

### Temporary passage annotations

Only the Primary Sidebar session can use `vscode_annotate`.
Explanations also appear as literal text in the Comments panel.

- Set `pi.annotations.initialState` to `collapsed` (default) or `expanded` in **VS Code Settings → Pi → Editor → Annotation initial state**.
  This affects only new or replaced annotations.
  Redrawing preserves the user’s choice.
- Clear Annotations removes decorations and threads locally.
  State is memory-only.
- Trust, authentication, stale checks, schema, limits and results are unchanged.
  `count` counts annotations, not groups.
  `visible` means a visible editor exists, not that a widget is visible.
- Native expansion, replacement or removal may auto-open Comments and change layout or visible range/scroll.
  The extension does not write files, open documents/tabs, perform explicit tab/selection/focus/reveal/scroll operations, or write global VS Code comments settings.
  Comments visibility settings may hide widgets.
- Edits/close and session/resource/client transitions clear annotations and pending calls.
  Terminal/background credentials remain insufficient.

Earlier controller/tool regression tests and Linux x64 native Extension Host, production `annotations` and separate `annotation-prototype` fixtures passed on VS Code 1.140.0 / 1.143.0 with initially expanded threads.
Before the native Settings routing change, the updated production fixture also passed on both versions for default-collapsed display, click-to-open, custom Pi Settings selection/reset and retained state.
Unit tests and standalone Settings/rich-content browser checks passed for that earlier annotation change; they do not verify the new native Settings route.
See [Native annotation thread feasibility](ANNOTATION_THREAD_FEASIBILITY.md) for commands, coverage and historical failures.
Remote, Windows/macOS, accessibility and live-provider checks remain unverified.

### Native Pi extension dialogs

Use **Submit** or **Cancel** in a multiline editor.
Timed confirmations require full read-only review before Allow; untimed permission dialogs are unchanged.

Only one multiline editor request can be active across Sidebar and editor sessions, with a limit of 100,000 characters.
Replies go to the requesting session; cancellation never returns partial text.
Coverage includes unit and deterministic native UI fixtures.
VS Code can retain untitled hot-exit backups; Save is not Submit.
No credential-editor claim or arbitrary TUI component support.

### Approved Pi resource reload and restart

Reload requires approval and leaves the launch policy unchanged.
If Pi cannot verify the result, it disconnects without replay.
Pi 1.3.0 offline reference fixture passes repeated reload.

### Pi session branches

If the session tree changes, reopen it before choosing a branch.
Includes abandoned user forks.
Navigation alone is not durable across restart; no filesystem/Git restore or automatic summary generation.

### Pi terminal compatibility and ownership

Handoff stops the Sidebar writer.
To return ownership, confirm that Pi and its tools have stopped.
Custom TUI components, renderers and themes remain terminal-only.
Unit/browser and isolated Pi reference evidence in [Pi control validation](PI_CONTROL_VALIDATION.md); minimum/current Linux native, alias and packaged ownership checks pass; real interactive TUI, other-platform and remote behavior remain unverified.
See [Native parity validation](NATIVE_PARITY_VALIDATION.md).

### Windows Pi process launches

Native Windows fixtures cover executable lookup and npm shims.
Custom batch wrappers are rejected.
Root termination is bounded; Windows descendant cleanup remains explicitly unverified.
Foreground deletion and startup-failure tests verify that cleanup warnings reach runtime listeners before the old client is released.

### Git change review

Coverage includes real Git fixtures and host tests.
Hosted pull-request APIs are out of scope.

### Semantic code context

Results are bounded and limited to the same trusted workspace.
Tests cover cancellation and bridge authentication.
No repository index or embeddings.

### Workspace diagnostic repair

Coverage includes rejecting stale or read-only files, native multi-file edits and Undo.
Diagnostic disappearance is not test evidence.

### Selective application

Tests cover applying the previewed selection in one workspace edit and rejecting stale versions.
No automatic rebase.

### Composer file completion

Offline coverage includes parser, protocol, host and browser checks.
Native UI fixtures cover dirty snapshots, inspection, failed capture, path insertion and explicit single Send; minimum/current Linux native, workspace-alias and packaged fixtures pass; see [Native parity validation](NATIVE_PARITY_VALIDATION.md).
Search applies configured VS Code exclusions and skips common generated directories.
It does not use `.gitignore`.
Up to 30 results are shown from at most 2,000 paths.
Case variants such as Greek sigma can count toward the path limit without passing the final literal match.
No Pi API or model request is used for completion.

### Context inspection

Tests cover changes to attachments while a request is pending.
Estimates exclude Pi history/instructions/future reads; image usage unknown.

### Failed-test repair

A fixture response repaired a real failing Node test, which was then rerun.
Two attempts, one source file; no private Test Explorer API.

### Request checkpoints

Exclusive workspace operations must wait for checkpoint processing to finish or be cancelled.
Stale matches remain available for inspection, not Revert.
Stop cancels capture before prompt dispatch without aborting an idle Pi client.
Offline tests cover capture limits, editor changes, concurrent ownership, worker failure, and Stop followed by a successful request.
Memory-only; no creations/deletions/shell rollback.
Concurrent-session safety invalidates current attribution on overlapping agent leases and historical restoration on later operations from another owner.
Invalidation retains failed-restore snapshots under the existing storage and lifecycle limits; it does not establish attribution for external writers.

### Direct shell

Direct shell supports only Pi 1.3.0, 1.5.2, or 1.10.0.
Read-only proposal enforcement remains active.
`!!` excludes model context, not Pi history or exports.
Attachments and queues are rejected; shell effects are non-restorable.
Lost abort/final evidence disconnects without replay.
Earlier unit/browser/native and packaged results in [Native parity validation](NATIVE_PARITY_VALIDATION.md) are historical; they do not validate this permission change.
Interactive TUI, remote and other-platform checks remain unverified.

### In-flight instructions

Deterministic fixtures cover RPC, request lifecycle, attachments and keyboard controls.
Queue ordinary text, text context or images.
Queued items enter the transcript only when Pi reports delivery.
Unsupported or uncertain delivery disconnects without replay.
Pi queue grouping settings remain native.

### Debug-context questions

Tests use a simulated debug adapter and check when captures become invalid.
Only checked js-debug read paths; no evaluate/recursive capture.

### Pi Settings

**Pi: Extension Settings** opens native VS Code Settings filtered to this extension without starting Pi.
VS Code manages scope, validation, save-on-edit and Reset.
The former custom page's 4,096-character string, 100-item list, and 16 KiB serialized-list edit limits do not apply to native Settings.
Native Settings editability is not a runtime authorization check; untrusted launch and resource activation remain blocked by host guards independently of `pi.approveProjectResources` editing.

In **Pi: Pi Configuration**, choose **Global Pi** or **Project Pi** under **Save to**.
Inherited values are read-only until you choose **Set global override** or **Set project override**.
This opens a draft without writing the file.
Each row, including MCP metadata, requires explicit **Save**.
You can save an override equal to the inherited value.
**Discard changes** removes only the draft.
Use **Remove global override** or **Remove project override** in the row menu to remove only the saved value at that scope.
Failed saves and scope changes preserve drafts by scope and key; stale drafts require explicit Reload row.
Secondary Reload saved values reads saved values and preserves unrelated drafts; it does not reload Pi resources.
Advanced contains Open Pi settings dialog… and Manage MCP servers…, retaining the existing native dialog routes.
Project overrides are inactive without approval.
**Review project approval setting** opens `pi.approveProjectResources` without granting approval.
Neither saved values nor drafts establish what a running session uses.
**Restart Pi…** requires separate confirmation.
Cancellation or failure retains saved files and drafts; failure leaves runtime state uncertain.
Resumed-session values and launch overrides can still take precedence.
There is no Save All or Reset All.
The panel receives validated common settings and safe MCP metadata, not raw files, unlisted settings, MCP transports or credentials.
Only validated common-setting drafts within the storage limit can be recovered; MCP data is excluded.
Trust, canonical paths, dirty-buffer checks, member-level patches, and revision checks remain required for native file operations.
Opening the panel does not start Pi.
Saving changes files only; it does not update or restart running sessions, approve resources or connect servers.

Historical inline-form evidence: offline model/host tests and the settings browser fixture covered inline controls, native scopes, inheritance, reset, stale drafts, bounds, secret exclusion, keyboard focus, themes, and layout.
The earlier macOS arm64 Extension Host fixture exercised the production form protocol and cold operation owner on VS Code 1.140.0 and 1.143.0.
These results predate the native Settings route and compact Pi Configuration layout and do not validate them.
Historical native Settings route and compact-layout evidence: the offline suite passed 99 test files with 1,466 tests passed and three skipped on macOS arm64.
The following results predate the configuration usability change and do not validate the revised controls or host routes.
The standalone Settings browser fixture passed explicit saves, menus, stale recovery and focus, bounded draft migration, secret exclusion, CSP, and 24 width/theme combinations; rich-content checks also passed.
Native Extension Host checks passed on VS Code 1.140.0 and 1.143.0, including separate Restricted Mode runs that rejected process launches.
Focused native UI checks passed on both versions for all 11 controls, native array edits, category labels, User/Workspace save-on-edit and scoped Reset, plus the separate Pi Configuration singleton, three native themes, draft recovery, keyboard actions, explicit file Save and Reset, and focus return.
These checks used disposable local profiles and fixture responses, not a live provider or external MCP server.
A local VSIX package and extracted bundled-runtime smoke check passed with a single test worker; the first concurrent package attempt hit an existing RPC fixture timeout.
Virtual-workspace rejection has unit coverage, not a native virtual-window run.
Full Linux UI and annotation suites, Windows native behavior, actual remote-user targets, Remote SSH/WSL/container, screen readers, live providers, and external MCP servers were not checked in that historical run.

Historical upstream overflow-menu evidence: Linux x64 unit checks passed 1,494 tests with three skipped across 99 files; Settings browser and rich-content checks passed.
Focused native UI checks passed on VS Code 1.140.0 and 1.143.0 for the ordered direct menu entries, keyboard opening/Escape, both destinations, the cross-link, and no standalone gear.
Both commands declare gear icons; the tested native overflow menus render text labels without icons.
Passive settings routes did not start Pi; menu checks followed one fixture sidebar startup and added no process or model request.
Remote, native virtual-workspace, Windows/macOS, real screen-reader, live-provider, and installed-package UI checks were not run for that overflow-menu change.
These results do not validate the merged source.

Merged configuration usability and overflow-menu validation passed on Linux: 102 test files with 1,596 tests passed and three skipped, settings/rich-content browser suites, and minimum-version native Extension Host and Restricted Mode checks.
Focused native Settings UI checks passed on VS Code 1.140.0 and stable 1.143.0 for all 11 native controls and all eight Pi file controls at both scopes.
The settings browser matrix passed 36 row-menu states and 18 Advanced menu layouts in three themes, including restart feedback recovery, scoped removal, local discard, and stale-draft recovery.
These checks were rerun after merging `origin/main` (`37758e4`), including the adjacent ordered menu entries, renamed cross-link, keyboard opening/Escape, and no additional process or model request after the fixture sidebar startup.
See [Current validation](NATIVE_CONFIGURATION.md#current-validation) for commands and local captures, and [External handoff](NATIVE_CONFIGURATION.md#external-handoff) for unverified usability, platform, remote, and screen-reader checks.

### Pi extension status and text widgets

Coverage includes input limits, rapid updates, client and panel changes, and 224 browser layout and keyboard fixtures.
The cleanup passed Linux native checks on VS Code 1.106.0 / 1.142.0.
Earlier workspace-alias and packaged-install evidence predates this relocation; see [Native parity validation](NATIVE_PARITY_VALIDATION.md).
Public Pi 1.3.0 RPC reference; no snapshot endpoint, terminal component factories, ANSI styling or verified extension identity.
Unsupported runtimes show no extension area.

### Thinking blocks

Fixtures cover streaming updates, lifecycle, limits, exclusion from persisted transcripts, keyboard controls, themes, focus and scrolling.
Public Pi 1.3.0 shapes are the reference, not a new minimum.
Missing thinking is not an error; hidden reasoning and opaque signatures are not displayed.
Minimum/current Linux native, workspace-alias and packaged fixtures pass, including history recovery after reload; see [Native parity validation](NATIVE_PARITY_VALIDATION.md).

### Rich panel responses

Coverage includes renderer tests, headless CSP, lifecycle and layout checks, and VS Code 1.106.0 native UI fixtures.
If Mermaid fails to load, the diagram source remains visible.
Rendering remains bounded, with no raw HTML, full TeX documents, arbitrary Mermaid configuration, or terminal-renderer parity.

### Codex side-by-side chat panel

Blocking errors/cleanup warnings retain a separate non-dismissible notice and diagnostic action.

Fixed-status unit and browser checks and full Linux native UI suites passed on VS Code 1.106.0 / 1.142.0.
Client Windows/macOS, remote, and real assistive-technology checks were not rerun.

### Codex context from open files and selections

Ask About Selection, the Ask Pi code action and Ctrl+Alt+A (Cmd+Alt+A on macOS) stage an unsent reference in the Primary composer.
Attachment count, size and total limits apply.
Add or remove references, describe the work and choose **Send**.
Different ranges on the same line stay distinct; capturing the same range again replaces its snapshot.
Staging preserves the session, history and draft.
During a request, ordinary Ask references enter the queue only on explicit submission.
Modify, Explain, Fix, Review, Document, and Generate Tests prepare a labelled read-only action with a visible default description and Cancel.
Modify requires a user description; other presets combine their fixed request with optional composer details on Send.
Cancel keeps references and text.
Changes to required references or the session invalidate the action; a stale action never becomes an ordinary request.
Prepared read-only actions cannot queue, run shell/slash commands, start background work, or submit through the Sessions new-session route.
Preview actions keep read-only generation and existing native Preview/Apply checks; no editor action writes files at preparation.
Offline command/host/browser regressions cover all menu entries, source changes, ID/reference/session invalidation, cancellation, retry policy, busy submission guards, asynchronous preparation/approval races, and rejection of incomplete required references.
The isolated native `selection` fixture checks first-open staging, draft/focus, keyboard capture, multiple references, removal, every menu preset, explicit read-only Preview/Apply/Undo, session/history retention, busy policy guards, and ordinary queue acceptance; it does not simulate queued execution.
The focused fixture passed on Linux VS Code 1.140.0 with fixture Pi only, and the rich-content browser suite passed.
Other platforms, remote hosts, and live providers were not checked for this change.

### Codex cloud task review locally

Tests cover Git results, partial failures and task metadata after reload.
Legacy tasks without verified origin cannot import; model test claims are not evidence.

### Copilot change review and revert

Each foreground tool call appears at its conversation position, collapsed by default during execution and after completion.
Manual disclosure choices survive output updates and history refresh.
Pi history restores retained calls; tool payloads are not cached in VS Code workspace storage.
At most 30 calls share transcript bounds.
Oversized entries keep the answer before tool details.
Covered pre-captured regular edit/write files only; shell and uncertain effects require Source Control review.

### Native Pi settings

Global Pi uses Extension Host `~/.pi/agent` or `PI_CODING_AGENT_DIR`; Project Pi uses the launch workspace's `.pi` (first workspace folder, no multi-root selection).
Trusted, file-backed workspace required.
Enter Provider ID and Model ID manually because cached model data has no independently verified workspace or session origin.
Enter ordered model patterns one per line.
The first override save creates only the necessary file and missing Pi directories.
Reading settings, changing scopes, discarding drafts and resetting an absent value create nothing.
Existing `settings.json` and `mcp.json` have an advanced editor with a warning and normal VS Code Save/backups; absent files need a common-control save first.
Startup model patterns require explicit restart and are not access control.

### Native runtime settings

Runtime changes also request a Global Pi save; acknowledgement does not verify disk persistence.
Pi reports queue modes and compaction, but retry state is unknown.

### Native MCP management

The list shows configured servers, not live connections.
You can edit enabled state and exposure at the selected scope, including inactive Project entries, without activating them.
Project metadata overrides preserve inherited transport and credentials.
Use **Manage MCP servers…** to add servers, edit transports, run diagnostics or open an existing `mcp.json` in the advanced editor.
Use Pi for credential entry and the controlled terminal for interactive authentication.

Listing servers reads no auth files and makes no connections.
Diagnostics omit credentials, environment, headers and commands.
CLI checks need execution and network approval and can use different saved trust.
`/mcp` ownership is checked before terminal guidance.
Actual Pi local stdio fixtures verify direct/deferred/codemode/hidden/per-tool exposure, resources, replacement/disabled ownership, errors and read-only denial.
Full in-panel OAuth/live state remains unsupported; see [Native configuration contract](NATIVE_CONFIGURATION.md) and [Native parity validation](NATIVE_PARITY_VALIDATION.md).

### Native MCP and external tools

Inherited through Pi, not an Extension Host MCP client.
Each server/bridge is a separate dependency.
Server annotations are unverified; Pi and installed extensions own permissions, including MCP tool permissions.

### Bridge lifecycle safety

Offline coverage includes a Pi 1.3.0 reference check.
Events from an old session cannot reach its replacement; current connection failures still report a disconnect.
No automatic restart or request replay.
Native UI, macOS, remote and live-provider behavior are separate checks.

### Claude Code permission prompts

Tools and commands can run without confirmation when no policy is installed.
Existing Pi-requested dialogs are displayed unchanged; workflow safeguards remain separate.

### Image-aware chat

Submitted images remain on the consuming user turn as responsive thumbnails with keyboard preview.
Image bytes are not stored in the VS Code transcript cache.
Missing images appear as labelled placeholders.

### Provider authentication

Fixtures cover fake providers, browser and device flows, manual redirects, cancellation and secret-free diagnostics.
Built-in provider metadata only; generic prompt labels.
Native dialog fixtures pass on minimum/current Linux, aliases and packaged builds.
No all-provider/live/remote authorization claim.
Explicit restart refreshes a running Pi; sign-out does not revoke provider access or unset environment credentials.

### Session export/import

Tests cover tree, reference and image limits, collision-safe writes, stale, cancelled or failed activation and import destinations for unsaved sessions.
They also check imported history during activation and reject history from replaced clients or active requests.
Native dialogs pass on minimum/current Linux, aliases and packaged builds.
A network-free SDK comparison for an explicit supported Pi 1.3.0, 1.5.2, or 1.10.0 installation is available through `scripts/test-isolated-sdk.mjs`.
Full-tree JSONL export and legacy migration are not implemented.

### Reviewed session sharing

Tests check the exact payload and arguments sent to a fixture CLI, returned gist URLs and uncertain completion without replay.
At most 2 MiB; non-public gists are link-readable, not confidential.
Radius remains blocked pending a public transport; no private Pi sharing imports or real uploads used in validation.
