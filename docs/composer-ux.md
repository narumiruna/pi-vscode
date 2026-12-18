# Composer Behavior and Validation

- **Current behavior:** [Conversation ownership](#sidebar-conversation-ownership) · [Status](#primary-status) · [Submission blockers](#submission-blocker-order) · [Latest output](#latest-output-navigation) · [Drafts](#text-draft-ownership-and-storage) · [Session actions](#native-session-actions) · [Search and rendering](#search-and-rendering-limits)
- **Validation:** [Large histories](#large-history-validation) · [Fixed status](#fixed-status-validation-scope) · [Header controls](#header-controls-follow-up-2026-10-19-before-fixed-status) · [Composer cleanup](#composer-cleanup-validation-2026-10-19-before-fixed-status) · [Earlier checks](#earlier-validation-evidence)

## Compatibility and boundaries

The host decides whether a request can run.
Status, local search and native picker groups do not grant permission.
No changes to public command IDs, Pi process arguments, permission policy, Preview/Apply rules, session-file formats, CSP or dependencies are required.

Validation uses disposable profiles and deterministic Pi responses, without live model calls, authentication or uploads.
The dated results below do not validate concurrent Sidebar routing.

## Sidebar conversation ownership

Each conversation has its own runtime.
During an ordinary request, use **Switch Session**, **Previous**, **Next**, **New Session** or **Resume Session** to work in another conversation.

- Selecting a live conversation changes the display without stopping work, clearing queues or answering prompts.
- Opening an inactive saved conversation or starting a new one uses a separate runtime without confirmation.
- Changing a session or its resources still requires exclusive access to the canonical workspace and an idle originating session.

Work, drafts, attachments and **Stop** stay with the originating conversation across switches and Sidebar reopenings.
The Sessions composer is separate.
Check the source conversation before answering a native input or approval dialog.

Acceptance must never clear newer text or another conversation’s input.
If Pi replaces the session file while the composer contains text, verify the session and clear the retained text before sending.
Neither switching conversations nor a late acceptance clears a blocked draft.

### Activity and unread results

- **Waiting for input** means a live input or approval request is pending, not that an idle composer is empty.
- **Running** includes requests, tools, retries, compaction, queue draining and settlement.
- **Completed** means the originating request settled successfully, not that the answer or edits are correct.
- **Stopped** means explicit cancellation has settled.

Preserve keyboard focus and the order for **Previous** and **Next** when session metadata changes.
Do not rely on color alone or announce each token.

**Unread** marks a settled result or actionable failure, not a token count.
Mark a result as read only when it is visible in the selected conversation and the user follows the latest history.
Selection alone is not enough.
The transcript’s [New output](#latest-output-navigation) indicator is separate.

### Primary ownership and session limits

**Primary** owns window-wide services, regardless of selection or focus.
These include terminal handoff and recovery, restart, annotations, editor actions, review and repair, settings and authentication, transfer and sharing, and public broadcast.
The [primary status area](#primary-status) belongs to the composer, not necessarily the Primary runtime.

The Sidebar and editor panels share a limit of **one Primary plus eight additional runtimes**.
Retained idle and quarantined entries count toward this limit.
Concurrent sessions share workspace files without isolation.

- Hiding the Sidebar leaves work running.
- Confirm **Close Session** to stop an auxiliary session and discard unsent memory-only state without deleting saved Pi history.
  You cannot discard protected failed-restore data to free a slot.
- If cleanup is unverified, the slot and session file stay reserved and conflicting workspace operations remain blocked until reload.
- Do not rely on reload to restore auxiliary conversations, activity, unread state or queues.
  [Text recovery](#text-draft-ownership-and-storage) requires separate consent and has shared limits.

**Validation:** Offline unit, browser and VS Code 1.146.0 native checks passed.
See [current validation and limits](feature-matrix.md#concurrent-sidebar-sessions) and [manual/native scenarios](development.md#sidebar-concurrency-validation).

## Primary status

In Sessions and conversations, keep status above the input and outside the scrolling areas.
Reserve a blank line at idle so the input does not move when single-line progress appears.
At narrow widths or higher zoom, let instructions and recovery controls wrap without clipping or overlap.

**Priority:** Problems → submission blockers → progress → operation results.

- Provide an accessible explanation for disabled **Send** or **Steer** even when a problem takes priority.
- Empty input is neutral: explain it in the tooltip and accessible description, not in place of progress.
- Announce each status change once, without a second live announcement for the submission description.
- Keep recovery controls keyboard-accessible.
  Return focus to the input before hiding or disabling a focused recovery control.

Status updates must not steal focus, scroll the conversation, resume automatic following or mark **New output**.
A shorter status near the end can expand the viewport, so the browser may limit the reading offset to the new valid range.
Following stays paused and the **New output** indicator stays unchanged.
A later user scroll to the bottom restores following.

## Submission blocker order

Show the first applicable blocker for the originating composer and explain how to resolve it:

1. Wait for a pending capture, restoration, submission or startup to finish.
2. If work cannot accept queued messages, wait or use **Stop**.
3. Run direct shell only in an idle session without attachments.
4. Slash commands cannot be queued.
5. If the ten-message queue is full, wait for a queued message to start.
6. If the model does not support images, change models or remove the images.

Use the **Steer** tooltip or **More… → Conversation details → Submission help** to find the **Follow-up** shortcut.
Keep read-only details available during work or disconnection without authorizing session changes.

Keep **Reconnect**, **Retry**, and **Refresh history** reachable when applicable, even if another message takes priority.
Never retry a failed submission automatically.
Show blocking errors and process-cleanup warnings as separate, non-dismissible notices with **Show Output**.

## Latest-output navigation

Preserve the reading position across layout changes, including Word wrap, while the user reads older output.
Show **New output** instead of a per-token counter.
**Jump to latest** returns to the latest history, resumes following output and focuses the composer without changing or sending the draft.
Switching conversations restores each conversation's reading position and following state.

## Text draft ownership and storage

Text recovery is off until the user accepts the workspace storage notice for non-secret text.
Choose **More… → Conversation details → Text draft recovery** or use **Review** when retained text is available.
Recovery never inserts text automatically.
See [Ownership details](#ownership-details) before restoring or discarding text.

| Shared limit | Maximum |
| --- | --- |
| Text per draft | 50,000 UTF-16 code units |
| Retained records | 20 |
| Total text | 250,000 UTF-16 code units |
| Recovery period | Seven days |

Cleanup runs at the next activation, access or write, not while VS Code is closed.
Oversized text leaves the last retained record unchanged, so it can be older than the input.

VS Code workspace storage retains only text, its owner and the update time under `pi.sidebar.drafts.v1`, without Settings Sync.
This key excludes attachments, pins, images, extension-dialog values and queue recovery payloads.
VS Code controls the storage location and backups.
Removal does not securely erase backups or SQLite free pages.
The extension reports storage failures, which can leave older bytes on disk.

### Ownership details

- Keep the Sessions draft separate from each conversation’s draft.
  Unsent text and attachments stay in memory across switches, but recent edits can be lost on disposal or reload.
- The session file determines ownership, not a temporary ID or a later change to its header.
  Never silently assign kept text to a different session after switching, importing, forking, or cloning.
- Clear only the accepted draft, including when starting a session, queuing a message, or launching background or worktree agents.
  A rejected submission or cancelled transition must leave the input intact.
- **Restore** requires an empty, unchanged composer and inserts text only.
  It never runs a prompt or shell command, queues work or restores attachments.
- **Discard retained text** removes the saved draft, not the current input.
  Remove a deleted session’s draft only after verifying deletion.
- **Disable and discard all** turns off recovery and removes retained drafts across the workspace.

The in-process write queue does not serialize writes from other VS Code windows or external writers.

### Observed storage locations

The [storage checks](#earlier-validation-evidence) cover only desktop and loopback web-remote layouts.
The consent notice identifies other layouts as unverified.

- **Linux desktop, VS Code 1.106.0 and 1.142.0:** The active draft envelope was in the local profile’s `User/workspaceStorage/<workspace-id>/state.vscdb`, under the `ItemTable` key `narumi.narumi-pi`.
- **VS Code Server web clients:** IndexedDB workspace storage in the client browser held the envelope.
  The remote server’s active storage rows did not contain it.
  Updates pass through VS Code’s connection and the separate remote Node Extension Host, not as model or provider requests.
  The checks did not cover Remote SSH, WSL, containers or cross-machine deployments.

## Native session actions

**More…** is searchable, but VS Code can hide separator labels while filtering.
If the session or client changes while the picker is open, reopen it.
Choosing an action is not approval.

- Use **Resume Session** to choose a JSONL file outside the recent Sessions list.
- In **Primary**, use **Return Pi from Terminal** only after checking that Pi and its tools have stopped.
  A general idle check must not block this recovery.
  See [Sidebar conversation ownership](#sidebar-conversation-ownership) for actions restricted to **Primary**.
- Change the model or thinking level only in an idle, connected session.
- **Commands and Skills** inserts a draft for review, not execution.

Keep these safeguards in place:

- Check snapshots and freshness for branches, checkpoints, transfer, review and repair.
  Sharing requires separate upload approval.
- Inspect diagnostic, test and debugger evidence before sending it.
  Reviews are read-only.
  For focused repairs, inspect the proposal before **Preview** and **Apply**.
- Confirm background and worktree launches separately from sending an ordinary message.
- Reload and restart must respect launch policy.
  Restart must not replay requests.
- Provider sign-in and sign-out require approval for the selected host, store and provider.

## Search and rendering limits

Use **Earlier history** and **Latest history** while the session is idle.
Earlier windows replace the display, not the saved latest history.
You cannot page through omitted text in a long message.

| Limit | Maximum |
| --- | --- |
| Displayed history window | 100 messages and 250,000 characters shared by text and thinking |
| **Find text** | 256 characters per query, 1,000 matches and 250,000 rendered text characters |
| Persistent RPC | 64 MiB per line |

**Find text** uses literal, case-sensitive matching in the current window only.
It searches answer text, shell text, code and diagram source, but excludes thinking, tool details, images and SVG labels.
Text navigation still works without highlighting.

**More… → Conversation display → Word wrap** is a temporary display choice for transcript code and source fallbacks.
It does not change files, source text, or copied text.

### History loading and errors

Pi’s public `get_messages` returns the full active branch, not a page.
Full-response decoding and synchronous JSON parsing can still increase memory use and pause the Extension Host.
Keep raw frames, errors and paths out of history-size diagnostics.
History synchronization failures must not discard the session, start a replacement or replay a request.
A delayed history load must never move a prompt or direct-shell command into another session.

Explain unavailable history inside the open search bar, not as a permanent warning.
Unavailable history alone does not mean a file is missing or corrupt.
Keep synchronization and restoration errors and their recovery actions visible outside search.

## Large-history validation

On 2026-10-27, validation used Linux x64 under WSL2 and Node.js 26.11.1.
The offline RPC regression first failed at the 5 MiB limit.
Bundled Pi 1.3.0 then restored the same 5,297,452-byte, 856-message history with images twice.
Both restores kept session identity and file digests unchanged, left subsequent RPC usable, and made no model or network requests.

- `npm test` passed 104 files with 1,641 passing tests and three skipped tests.
  The documented Biome check passed with warnings and informational diagnostics.
- Focused RPC, history and lifecycle checks passed 147 tests in 11 files.
  A further regression first reproduced new prompt and dialog-response writes during fatal cleanup, then verified that both were rejected before writing to stdin.
- A Linux native Extension Host check on VS Code 1.140.0 and isolated `npm run package` with an extracted-runtime smoke check also passed.
- The complete implementation at `edd8969` passed [CI run 40482013165](https://github.com/narumiruna/pi-vscode/actions/runs/40482013165), including compile/test and extracted-runtime checks on Ubuntu, Windows and macOS.
  See [PR #130](https://github.com/narumiruna/pi-vscode/pull/130) for results.

**Not checked:** Native UI for this flow, Windows/macOS UI, remote, browser fixtures and live providers.
Neither Linux offline RPC nor cross-platform CI verifies the original Windows 11 UI result.
For that check, a Windows maintainer or the reporter can restore the original session in its configured Windows 11 environment.
Confirm that the Sidebar restores the history and stays connected.

The results below reflect the limits and behavior at the time of each check.

## Fixed-status validation scope

The [header controls](#header-controls-follow-up-2026-10-19-before-fixed-status) and [composer cleanup](#composer-cleanup-validation-2026-10-19-before-fixed-status) checks predate [fixed status](#primary-status).
They covered conversation-tail progress, runtime movement between views and the former visible submission row, not the fixed layout or its announcements.

Deterministic unit and browser checks must cover:

- A permanent composer parent in both views, including Sessions, with a reserved idle line and no geometry change for single-line progress.
- Simultaneous problem, blocker, progress and result states, neutral empty input and unchanged recovery availability.
- Long text and button wrapping, four themes, narrow and short layouts, and focus.
- Unchanged scroll position, following and **New output** state, and one DOM live announcement region.

Native fixtures must check placement, submission descriptions, recovery controls, Stop and focus in the actual VS Code webview with fixture Pi responses.

Fixed-status validation passed on Linux on 2026-10-19.
See [Fixed-status coverage details](#fixed-status-coverage-details) for browser and native UI scope.

| Check | Result |
| --- | --- |
| `npm test` | 84 files, 1,261 tests passed and 3 skipped; includes 76 sidebar HTML tests. |
| Documented Biome check | Passed with warnings and informational diagnostics; no errors. |
| `npm run test:rich-content` | Passed: 768 interface layouts, 224 extension-widget layouts, 4 fixed-status idle/progress geometry cases and 16 long-status/recovery/theme/zoom cases. |
| Linux native UI | Full suites passed on VS Code 1.106.0 and stable 1.142.0 with disposable profiles and fixture Pi responses. |
| Linux native Extension Host | Trusted-workspace suites passed on VS Code 1.106.0 and stable 1.142.0, including activation, bridge, cancellation and edit/Undo checks. |
| Linux native annotations | The isolated `annotations` fixture passed on VS Code 1.106.0 after its idle wait was updated for empty primary status. |

### Fixed-status coverage details

- **Rich content:** Priority, focus, a single DOM live region, reading older output, near-tail clamping and recovery on user scroll.
- **Native UI:** Fixed placement in both views, submission descriptions, recovery controls, Stop, focus, draft recovery and native 200% zoom geometry.

No live model or provider was used.
DOM assertions do not verify real screen-reader announcements.
The screen-reader fixture’s idle wait changed, but speech checks were not rerun.
Remote, Windows/macOS UI, workspace-alias and packaged-install checks were not rerun either.
Earlier Orca and remote results do not cover the new status area.

## Header controls follow-up (2026-10-19; before fixed status)

The header and control relocation passed 916 unit tests (3 skipped), the rich-content browser suite and the full Linux native UI suite on VS Code 1.106.0.

- **Browser:** 56 header layouts covered four themes, short and long titles, widths 200/240/280/340/600/960 and the 169 CSS-pixel viewport observed at native 200% zoom.
  Checks covered disclosure and focus, literal search, conditional feedback, unavailable history, menu state, cancellation, stale views, display-only wrapping, copying and reading position.
- **Native:** Checks used the real Word wrap Quick Pick and guarded history actions with fixture Pi responses, not a live model.
- **Not rerun:** Remote, other-platform and screen-reader checks.

## Composer cleanup validation (2026-10-19; before fixed status)

| Check | Result for the quiet composer |
| --- | --- |
| `npm test` | 84 files, 1,256 tests passed and 3 skipped |
| Rich-content browser suite | Passed 768 interface layouts, 224 extension-widget layouts, details keyboard/focus and draft ownership checks |
| Combined model/thinking picker | Passed 864 layouts |
| Settings browser suite | Passed |
| Documented Biome 2.5.13 check | Passed with 752 warnings and 24 informational diagnostics |
| Full Linux native UI and isolated Extension Host | Passed on VS Code 1.106.0 and stable 1.142.0 with disposable profiles and fixture Pi responses |
| `npm run package` | Passed; archive inspection confirmed the changed compiled sidebar modules, without installing the VSIX |
| GitHub CI | **Compile and test** and **Windows process launch** passed |

Tests included four themes and the 159 × 344 CSS-pixel viewport observed at native 200% zoom.
Native checks covered the actual combined settings picker, busy-state Conversation details, session-ID copying, queue actions, Stop/recovery, 200% zoom, actual window reload and explicit draft Restore/Disable.
Geometry checks used the real webview and keyboard activation to avoid Electron CDP mouse-coordinate errors at native zoom.

The cleanup did not include remote, Windows/macOS UI, screen-reader, audible-output or live-provider checks.
At the time of the cleanup check, the saved implementation plan remained open pending human visual acceptance.
The unchanged lockfile reported existing indirect `qs` (moderate) and `shell-quote` (critical) audit findings.
Dependency updates were outside this UI change.

## Earlier validation evidence

On 2026-10-18, validation used Node.js 26.8.2 and locked dependencies installed with `npm ci`.
Compile-based checks ran sequentially to avoid conflicts over generated assets.
The final native, remote and assistive-technology runners used that compiled output.
See [Earlier coverage details](#earlier-coverage-details) for test cases and measurement limits.

| Check | Result |
| --- | --- |
| `npm test` (also rerun by packaging and Husky) | 81 files passed; 773 tests passed, 3 skipped |
| Rich-content browser suite | Passed: 72 interface layouts, 24 discovery/wrap layouts, 144 extension-widget layouts and four themes |
| Thinking-picker browser suite | Passed 64 layout cases |
| Documented Biome 2.5.13 check over `src resources` | Passed with 686 warnings, 24 informational diagnostics and no errors; warnings were neither hidden nor claimed fixed |
| Isolated native Extension Host | Passed on Linux, VS Code 1.106.0 and stable 1.142.0, including trust, bridge, edit and Undo checks |
| Full native UI suite | Passed on both versions: status/focus/latest navigation, headings/wrap, grouped picker/filter/keyboard cancellation, earlier/latest search, actual reload and explicit draft Restore/Disable |
| Desktop storage inspection | Both versions: exact draft envelope in the disposable profile’s active SQLite extension row |
| Real web-remote storage | Both VS Code Server versions: separate remote Node Extension Host, token-authenticated loopback server, actual client IndexedDB draft envelope and no marker in active server storage rows |
| Real Orca / AT-SPI | Orca 50.2, AT-SPI 2.60.4, Python 3.14.4 / GI 3.56.2 on Linux x64 WSL2 |
| Validation-runner lifecycle | Remote SIGTERM exited 143 and removed the owned server/browser processes and temporary directory |
| Offline public history contract | Pi 1.3.0: complete 205-message response; oversized response rejected at the then-current 5 MiB limit; zero model calls |
| Fixed-size search measurement | 100-message window, 250,000-character fixture, 1,000 highlights |
| `npm run package` and archive inspection | Passed; 169-file VSIX contained the five compiled runtime helper modules; no binary committed or package installed |
| Diff review | Correctness, security, lifecycle, compatibility, regressions and scope reviewed |

### Earlier coverage details

- **Unit:** History pre-submission races, all 26 More routes, draft lifecycle and storage failures, and delayed local-command acceptance or rejection.
- **Rich content:** Blockers, latest navigation, search, draft recovery, completion, shell, thinking, CSP and lifecycle checks.
  Draft cases included 12 same-binding local-command acceptances, 3 stale acknowledgements and 5 delayed-handoff retention checks.
- **Native UI:** Sessions `/reload` and `/compact` released accepted handoffs without a new session or model prompt.
- **Desktop storage:** Disable removed the owned key.
  Reload left input empty until explicit Restore.
- **Web-remote storage:** Actual reload and Restore worked, and Disable removed the exact owned key, without model calls.
- **Orca:** Real X11 structural navigation and Orca focus/speech logs verified Pi 4 → You 3 → Pi 2 → You 3, keyboard return to the composer and initial, changed and restored file hints.
  Each run had ten steps.
- **Runner cleanup:** An injected browser-close rejection still allowed cleanup of the remote server and files.
  An empty retained draft key correctly failed the exact-key assertion.
  Interrupting Orca left no owned live process groups.
- **Search:** The final fixed-size browser run measured 35 ms for rendering and search at the limit and 195 ms for 20 streaming updates, including automation.
  These observations are not performance guarantees.
- **Diff review:** Review led to fixes and regression checks for history-before-gate session migration, unretained draft deletion, late clearing by More actions, local-command handoff and debounce, and decorative-heading focus.

### Reproduce the additional checks

Use the historical checkout and compile first.
The screen-reader runner requires the Linux x64 dependencies in [Real screen-reader check](development.md#real-screen-reader-check).
Validation used extracted Orca/GTK/AT-SPI bindings under a temporary prefix without changing the system installation.

The remote runner explicitly accepts the supplied VS Code Server license terms.
The server and browser use disposable homes and profiles with provider traffic blocked.

```bash
node scripts/test-remote-drafts.mjs /path/to/vscode-server-web/bin/code-server
node scripts/test-screen-reader.mjs /path/to/orca-prefix 1.106.0
node scripts/test-screen-reader.mjs /path/to/orca-prefix stable
```

**Speech evidence:** Speech Dispatcher was unavailable.
Orca generated speech text, not audible output or human-usability results.
Utterances included the message role and heading level, but not always the message number, which could appear in article context.

**Scope:** Plans 03 and 04 obtained the required remote-placement and actual screen-reader evidence.
All seven implementation plans were completed and retired after the Git/PR handoff.
This guide retains their behavior and validation evidence.
Per-workspace native consent remains mandatory before retention.
Do not extend storage findings to untested layouts.

These checks did not verify Remote SSH/WSL/container or cross-machine deployments, non-Linux UI and screen readers, audible output, human usability, packaged native installation or live providers.
No live model, provider authorization, upload, release tag, package publication or release workflow dispatch was used.
`npm ci` reported two audit vulnerabilities (one moderate, one critical) in the unchanged lockfile.
Dependency remediation was outside this UX change.

### Earlier failures and corrections

**Layout and navigation:** The initial integrated browser run found short-panel clipping.
Native fixtures also showed that filtered native separators do not always stay visible.
After the layout fix, the fixture checked unfiltered keyboard group navigation and filtered actions.

A later run found an intermittent reading-position failure when toggling wrap.
Focus could put the reading heading below visible code, and a gutter caret could select an unrelated anchor.
Wrapping now retains the focused reading target across consecutive toggles and uses caret offsets only inside the visible code anchor.
The corrected discovery/wrap fixture passed ten consecutive runs.

**Test harness:** The runners were corrected for these failures:

- Concurrent compile wrappers conflicted over generated assets.
- Native local-command checks needed a settled composer scope and the real Reload Resources approval.
- IndexedDB used out-of-line keys.
- Reload could detach an old frame during discovery.
- Orca’s X11 driver needed a specific modifier release order to preserve Shift+H direction.

These failed attempts did not count as successful checks.
An optional formatting check reported pre-existing style errors in `scripts/test-native-ui.mjs`, confirmed against the committed version.
No unrelated reformat was applied.
The required `src resources` Biome check and the new-runner checks passed.

**Orca navigation:** CSS-generated decorative π content became a parentless accessibility section.
The first heading could be spoken, but subsequent heading navigation failed.
A real `aria-hidden` span now keeps that decoration outside the navigation target while preserving its visible style.
After the fix, the Orca checks passed four times per version.
The final two passes per version also used the strengthened actual-focus assertion.

**Local commands:** Send remained blocked after acceptance.
After the release fix, a delayed-acceptance browser test showed that a newer draft’s debounce could expire while the handoff blocked writes.
Accepted and rejected handoffs now restart retention without relaxing revision, binding or ownership guards.
Both failures were reproduced before the fixes, and the unit and browser regressions passed afterward.
The full package/unit/browser, native Host/UI, remote and real Orca checks above were rerun successfully.
