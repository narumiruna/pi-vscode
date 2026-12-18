# Composer Behavior and Validation

## Compatibility and boundaries

No public command ID, Pi process argument, permission policy, Preview/Apply rule, session-file format, CSP, or dependency changes are required.

Host validation remains authoritative.
Visible status, local search and native picker groups do not grant permission to execute a request.
Validation uses disposable profiles and deterministic Pi responses, without live model calls, authentication or uploads.

## Sidebar conversation ownership

Each conversation keeps its own runtime.
While an ordinary request runs, use **Switch Session**, **Previous** or **Next**, **New Session**, or **Resume Session** to work in another conversation.
Selecting a live conversation changes the display without stopping work, clearing queues, or answering prompts.
Opening a saved conversation that is not running or starting a new one uses a separate runtime without asking for confirmation.
Actual session/resource mutations keep their exclusive canonical-workspace and originating-session idle gates.

Keep work, drafts, attachments, and **Stop** with the originating conversation, even after selection changes or the Sidebar reopens.
The Sessions composer is separate.
An accepted submission must never clear a newer draft or another conversation's input.
If Pi replaces the session file while the composer contains text, verify the session and clear the kept text before sending.
Neither switching conversations nor a late acceptance clears a blocked draft.
Check the source conversation before answering a native input or approval dialog.

Waiting for input means live input/approval is pending, not an empty idle composer.
Running includes request/tools, retries, compaction, queue draining, and settlement.
Completed means successful owned settlement, not verified answer or edit quality; explicit cancellation settles as Stopped.
Preserve keyboard focus and the order for **Previous** and **Next** when session metadata changes.
Do not rely on color alone or announce each token.

**Unread** refers to a settled result or actionable failure, not the number of tokens.
Only acknowledge the result the user can see while following the latest history in the selected conversation.
Selection alone is not enough.
**New output** in the transcript is a separate reading aid.

**Primary** labels the stable window-service owner, not the displayed conversation.
Terminal handoff and recovery, restart, annotations, editor actions, review and repair, settings and authentication, transfer and sharing, and public broadcast stay with **Primary**.
Changing focus does not redirect these commands.
The **primary status area** below means the composer's main status surface, not the Primary runtime's status when another conversation is selected.

One fixed pool permits one Primary plus eight additional runtimes total across Sidebar and editor surfaces, including retained idle and quarantined entries.
Hiding the Sidebar leaves work running.
Confirm **Close Session** to stop an auxiliary session and discard unsent memory-only state without deleting saved Pi history.
You cannot discard protected failed-restore data to free a slot.
If cleanup is unverified, the slot and session file stay reserved and conflicting workspace operations remain blocked until reload.
Concurrent sessions do not isolate workspace files.
Do not rely on reload to restore auxiliary conversations, activity, unread state, or queues.
Optional text recovery has separate consent and shared limits.

Offline unit, browser, and VS Code 1.146.0 native checks passed; see [current validation and limits](FEATURE_MATRIX.md#concurrent-sidebar-sessions) and [manual/native scenarios](DEVELOPMENT.md#sidebar-concurrency-validation).
Dated evidence below is historical and does not validate the new concurrent Sidebar routes.

## Primary status

Keep status above the input, outside the scrolling areas, in both Sessions and conversations.
Reserve a blank line at idle so the input does not move when single-line progress appears.
At narrow widths or higher zoom, let instructions and recovery controls wrap without clipping or overlap.

Show problems first, then submission blockers, progress, and finally operation results.
Provide an accessible explanation for a disabled **Send** or **Steer** button even when a problem takes priority.
Empty input is neutral: explain it in the tooltip and accessible description, not in place of progress.
Announce a status change once, without a second live announcement for the submission description.

Status updates do not steal focus, force a conversation scroll, restore automatic following, or mark New output.
If a shorter status expands the viewport near the tail, the browser can clamp the reading offset to the new valid range; that layout change preserves paused following and the New output indicator.
A later user scroll to the bottom restores following.
Recovery controls remain keyboard-accessible.
Before a focused recovery control becomes hidden or disabled, focus returns to the input.

## Submission blocker order

Explain the first applicable blocker for the originating composer and how to resolve it.
Wait for a pending capture, restoration, submission, or startup to finish.
If work cannot accept queued messages, wait or use **Stop**.
Direct shell requires an idle session without attachments.
Slash commands cannot be queued.
If the ten-message queue is full, wait for a queued message to start.
If the model does not support images, change models or remove the images.

Use the **Steer** tooltip or **More… → Conversation details → Submission help** to find the **Follow-up** shortcut.
Read-only details must stay available during work or disconnection without granting permission to change the session.

Keep **Reconnect**, **Retry**, and **Refresh history** reachable when applicable, even if another message takes priority.
The composer must not retry a failed submission automatically.
Blocking errors and process-cleanup warnings must remain separate, non-dismissible notices with **Show Output**.

## Latest-output navigation

When the user reads older output, preserve the reading position across layout changes, including Word wrap.
Use **New output** rather than a per-token counter.
Choose **Jump to latest** to return to the latest history, resume following output, and focus the composer without changing or sending the draft.
Switching conversations restores each conversation's reading position and following state.

## Text draft ownership and storage

Text recovery is off until the user accepts the workspace storage notice for non-secret text.
The shared limits are 50,000 UTF-16 code units per draft, 20 records, 250,000 code units in total, and seven days for recovery.
Cleanup occurs at the next activation/access/write, not while VS Code is closed.
Oversized text keeps the last retained record, which can be older than the input.

Retain only text, its owner, and the update time under `pi.sidebar.drafts.v1` in VS Code workspace storage, without Settings Sync.
VS Code controls the storage location and backups.
Checked Linux desktop versions 1.106.0 and 1.142.0 store the active envelope in the local profile's `User/workspaceStorage/<workspace-id>/state.vscdb`, under the `ItemTable` key `narumi.narumi-pi`.
The checked VS Code Server web clients store it in client-browser IndexedDB workspace storage, even though a separate remote Node Extension Host processes it.
The remote server's active storage rows did not contain the retained envelope.
Draft updates still pass through that remote host and VS Code's connection; they are not model/provider requests.
These checks cover a loopback web-remote workspace, not Remote SSH, WSL, containers or cross-machine deployments.
Other layouts remain unverified and the consent notice says so.

No attachment, pin, image, extension-dialog value or queue recovery payload enters this key.
Removal does not securely erase backups or SQLite free pages.
Storage failures can leave older disk bytes and are reported.

Choose **More… → Conversation details → Text draft recovery** or use **Review** when retained text is available.
Recovery never inserts text automatically.
See [Ownership details](#ownership-details) before restoring or discarding text.

### Ownership details

- Keep the Sessions draft separate from each conversation's draft.
  Switching conversations keeps unsent text and attachments in memory.
  Recent edits can be lost on disposal or reload.
- The session file determines ownership, not a temporary ID or a later change to its header.
  Never silently assign kept text to a different session after switching, importing, forking, or cloning.
- Clear only the accepted draft, including when starting a session, queuing a message, or launching background or worktree agents.
  A rejected submission or cancelled transition must leave the input intact.
- **Restore** requires an empty, unchanged composer and inserts text only.
  It never runs a prompt or shell command, queues work, or restores attachments.
- **Discard retained text** removes the saved draft, not the current input.
  Remove a deleted session's draft only after verifying deletion.
  **Disable and discard all** turns off recovery and removes retained drafts across the workspace.

Other VS Code windows and external storage writers are not serialized by this extension's in-process write queue.

## Native session actions

Use **Resume Session** to choose a JSONL file outside the recent Sessions list.
In **Primary**, use **Return Pi from Terminal** to recover ownership after checking that Pi and its tools have stopped.
A general idle check must not block this recovery.
See [Sidebar conversation ownership](#sidebar-conversation-ownership) for actions restricted to **Primary**.

**More…** is searchable, but VS Code can hide separator labels while filtering.
If the session or client changes while the picker is open, reopen it.
Change the model or thinking level only in an idle, connected session.
**Commands and Skills** inserts a draft for review, not execution.

Choosing an action is not approval.
Keep snapshot and freshness checks for branches, checkpoints, transfer, review, and repair.
Sharing needs separate upload approval.
Inspect diagnostic, test, and debugger evidence before sending it.
Reviews are read-only.
For focused repairs, inspect the proposal before **Preview** and **Apply**.
Confirm background and worktree launches separately from sending an ordinary message.
Reload and restart must respect launch policy; restarting must not replay requests.
Provider sign-in and sign-out require approval for the selected host, store, and provider.

## Search and rendering limits

Pi's public `get_messages` returns the full active branch, not a page.
The persistent RPC limit is 64 MiB per line.
Full-response decoding and synchronous JSON parsing can still increase memory use and pause the Extension Host.
Keep raw frames, errors, and paths out of history-size diagnostics.
History synchronization failures must not discard the session, start a replacement, or replay a request.
Each displayed window is limited to 100 messages and 250,000 characters shared by text and thinking.
Earlier windows replace the current display, not the saved latest history.
A long message's omitted text cannot be paged independently.

Use **Earlier history** and **Latest history** while the session is idle.
**Find text** searches only the current window, literally and case-sensitively.
It includes answer and shell text and code and diagram source, but excludes thinking, tool details, images, and SVG labels.
The limits are 256 characters per query, 1,000 matches, and 250,000 rendered text characters.
Text navigation still works without highlighting.

Explain unavailable history inside the open search bar, not as a permanent warning.
Unavailable history alone does not mean a file is missing or corrupt.
Keep actual synchronization and restoration errors and their recovery actions visible outside search.
A delayed history load must never move a prompt or direct-shell command into another session.

**More… → Conversation display → Word wrap** is a temporary display choice for transcript code and source fallbacks.
It does not change files, source text, or copied text.

## Large-history validation

Validation on 2026-10-27 used Linux x64 under WSL2 and Node.js 26.11.1.
The regression first failed against the 5 MiB implementation, then restored the exact 5,297,452-byte, 856-message image-bearing history twice through bundled Pi 1.3.0.
Both restores kept session identity and file digests unchanged, left subsequent RPC usable, and made no model or network requests.
`npm test` passed 104 files with 1,641 passing tests and three skipped tests; the documented Biome check passed with warnings and informational diagnostics.
Focused RPC, history and lifecycle checks passed 147 tests in 11 files.
A further regression first reproduced new prompt and dialog-response writes during fatal cleanup, then verified that both are rejected before writing to stdin.
A Linux native Extension Host check on VS Code 1.140.0 and isolated `npm run package` with extracted-runtime smoke also passed.
The specific large-history flow was checked through offline RPC, not native UI.
Native Windows/macOS UI, remote, browser fixture and live-provider checks were not run for this fix.
To verify the original native UI result, a Windows maintainer or the reporter can restore the original session in its configured Windows 11 environment and check that the Sidebar restores the history and remains connected.
Linux offline RPC evidence does not establish that native UI result.
CI separately checks the extracted runtime on Ubuntu, Windows and macOS; it does not test the original native large-history UI.
The complete implementation at `edd8969` passed [CI run 40482013165](https://github.com/narumiruna/pi-vscode/actions/runs/40482013165), including compile/test and extracted-runtime checks on Ubuntu, Windows and macOS.
Current results remain attached to [PR #130](https://github.com/narumiruna/pi-vscode/pull/130).
The dated validation entries below retain the limits and behavior tested at that time.

## Fixed-status validation scope

The behavior above describes the fixed composer status contract.
The Header controls follow-up and Composer cleanup validation sections below predate this change: they checked conversation-tail progress, runtime movement between views, and the former visible submission row.
Their passing results do not validate the fixed-status layout or its announcements.

Required deterministic unit and browser coverage includes the permanent composer parent, Sessions parity, reserved idle line and unchanged idle-to-single-line geometry, simultaneous problem/blocker/progress/result states, neutral empty input, unchanged recovery availability, long text and button wrapping, four themes, narrow/short layouts, focus, unchanged scroll/following/New output state, and a single DOM live announcement surface.
Native fixtures must check placement, submission descriptions, recovery controls, Stop, and focus in the actual VS Code webview with fixture Pi responses.

Fixed-status validation passed on Linux on 2026-10-19:

| Check | Result |
| --- | --- |
| `npm test` | 84 files, 1,261 tests passed and 3 skipped; includes 76 sidebar HTML tests. |
| Documented Biome check | Passed with warnings and informational diagnostics; no errors. |
| `npm run test:rich-content` | Passed: 768 interface layouts, 224 extension-widget layouts, 4 fixed-status idle/progress geometry cases and 16 long-status/recovery/theme/zoom cases; see [Fixed-status coverage details](#fixed-status-coverage-details). |
| Linux native UI | Full suites passed on VS Code 1.106.0 and stable 1.142.0 with disposable profiles and fixture Pi responses; see [Fixed-status coverage details](#fixed-status-coverage-details). |
| Linux native Extension Host | Trusted-workspace suites passed on VS Code 1.106.0 and stable 1.142.0, including activation, bridge, cancellation and edit/Undo checks. |
| Linux native annotations | The isolated `annotations` fixture passed on VS Code 1.106.0 after its idle wait was updated for empty primary status. |

### Fixed-status coverage details

- The rich-content run includes priority, focus, single DOM live region, old-output reading, near-tail clamp and user-scroll recovery.
- The native UI runs include fixed placement in both views, submission descriptions, recovery controls, Stop, focus, draft recovery and native 200% zoom geometry.

No live model or provider was used.
DOM live-region assertions are not real screen-reader evidence.
Real screen-reader, remote, Windows/macOS UI, workspace-alias and packaged-install checks were not rerun for this relocation.
Earlier Orca and remote results do not establish coverage for the new status area.
The screen-reader fixture's idle wait was updated, but its speech checks were not run.

## Header controls follow-up (2026-10-19; before fixed status)

The header/control relocation passed 916 unit tests (3 skipped), the rich-content browser suite and the full Linux native UI suite on VS Code 1.106.0.
Browser header checks cover four themes, short/long titles, widths 200/240/280/340/600/960 and the 169 CSS-pixel viewport found at native 200% zoom: 56 layouts.
Tests cover disclosure/focus, literal search, conditional feedback, unavailable history, menu state/cancellation/stale views, display-only wrapping, copying and reading-position preservation.
Native checks use the real Word wrap Quick Pick and guarded history actions with fixture Pi responses, not a live model.
Remote, other-platform and screen-reader checks were not rerun for this relocation.

## Composer cleanup validation (2026-10-19; before fixed status)

The quiet composer passed `npm test`: 84 files, 1,256 tests passed and 3 skipped.
The rich-content suite passed 768 interface layouts, 224 extension-widget layouts, details keyboard/focus and draft ownership checks.
The combined model/thinking picker passed 864 layouts.
Tests include four themes and the 159 × 344 CSS-pixel viewport observed at native 200% zoom.
The settings browser suite also passed.

The documented Biome 2.5.13 check passed with 752 warnings and 24 informational diagnostics, not zero diagnostics.
Full Linux native UI and isolated Extension Host checks passed on VS Code 1.106.0 and stable 1.142.0 with disposable profiles and fixture Pi responses.
Native coverage includes the actual combined settings picker, busy-state Conversation details, session-ID copying, queue actions, Stop/recovery, 200% zoom, actual window reload, and explicit draft Restore/Disable.
Native geometry checks use the real webview; keyboard activation avoids Electron CDP mouse-coordinate errors at native zoom.

`npm run package` passed and archive inspection confirmed the changed compiled sidebar modules.
The VSIX was not installed.
GitHub CI passed Compile and test and Windows process launch.
No remote, Windows/macOS UI, screen-reader, audible-output, or live-provider checks were run for this cleanup.
Human visual acceptance is pending; the saved implementation plan remains open for that check.
The unchanged dependency lockfile reports existing indirect `qs` (moderate) and `shell-quote` (critical) audit findings; dependency updates are outside this UI change.

## Earlier validation evidence

Execution date: 2026-10-18.
Runtime: Node.js 26.8.2 with locked dependencies installed using `npm ci`.
Compile-based checks run sequentially to avoid shared generated-asset conflicts.
The final native, remote and assistive-technology runners used that compiled output.

| Check | Result |
| --- | --- |
| `npm test` (also rerun by packaging and Husky) | 81 files passed; 773 tests passed, 3 skipped; see [Earlier coverage details](#earlier-coverage-details). |
| Rich-content browser suite | Passed: 72 interface layouts, 24 discovery/wrap layouts, 144 extension-widget layouts; four themes; blockers, latest navigation, search, draft recovery, completion, shell, thinking, CSP and lifecycle checks; see [Earlier coverage details](#earlier-coverage-details). |
| Thinking-picker browser suite | Passed: 64 layout cases. |
| Documented Biome 2.5.13 check over `src resources` | Passed with 686 warnings and 24 informational diagnostics; no errors; warnings are not hidden or claimed fixed. |
| Isolated native Extension Host | Passed on Linux, VS Code 1.106.0 and stable 1.142.0; existing trust/bridge/edit/Undo boundaries remain covered. |
| Full native UI suite | Passed on both versions: status/focus/latest navigation, headings/wrap, grouped picker/filter/keyboard cancellation, earlier/latest search, actual reload and explicit draft Restore/Disable; see [Earlier coverage details](#earlier-coverage-details). |
| Desktop storage inspection | Both versions: the exact draft envelope appeared in the disposable profile's SQLite active extension row; see [Earlier coverage details](#earlier-coverage-details). |
| Real web-remote storage | Both VS Code Server versions: separate remote Node Extension Host, token-authenticated loopback server, actual client IndexedDB draft envelope, no marker in server active storage rows, actual reload/Restore, and exact owned-key absence after Disable; no model calls. |
| Real Orca / AT-SPI | Orca 50.2, AT-SPI 2.60.4, Python 3.14.4 / GI 3.56.2 on Linux x64 WSL2; see [Earlier coverage details](#earlier-coverage-details). |
| Validation-runner lifecycle | Remote SIGTERM exits 143 with owned server/browser processes and temporary directory removed; see [Earlier coverage details](#earlier-coverage-details). |
| Offline public history contract | Pi 1.3.0: complete 205-message response; oversized response rejected by unchanged 5 MiB bound; zero model calls. |
| Fixed-size search measurement | 100-message window, 250,000-character fixture, 1,000 highlights; see [Earlier coverage details](#earlier-coverage-details). |
| `npm run package` and archive inspection | Passed; 169-file VSIX contains the five compiled runtime helper modules; no binary is committed and package installation was not performed. |
| Diff review | Correctness, security, lifecycle, compatibility, regressions and scope reviewed; see [Earlier coverage details](#earlier-coverage-details). |

### Earlier coverage details

- Unit checks include history pre-submission races, all 26 More routes, draft lifecycle/storage failures and delayed local-command acceptance/rejection.
- Rich-content draft cases include 12 same-binding local-command acceptances, 3 stale acknowledgements and 5 delayed-handoff retention checks.
- In the full native UI suite, Sessions `/reload` and `/compact` release accepted handoffs without a new session or model prompt.
- Desktop storage inspection confirmed that Disable removed the owned key.
  Reload left input empty until explicit Restore.
- Real Orca checks passed four times per VS Code version after the fix, ten steps each.
  Real X11 structural navigation and actual Orca focus/speech logs verified Pi 4 → You 3 → Pi 2 → You 3, keyboard return to the composer, and initial/changed/restored file hints.
- An injected browser-close rejection still cleans the remote server and files.
  An empty retained draft key correctly fails the exact-key assertion.
  Orca interruption also leaves no owned live process groups.
- The final fixed-size browser run measured 35 ms limit render/search and 195 ms for 20 streaming updates, including automation.
  These are observations, not performance guarantees.
- Diff review led to fixes for history-before-gate session migration, unretained draft deletion, More-route late clearing, local-command handoff/debounce and decorative-heading focus defects, with regression evidence.

### Reproduce the additional checks

These commands apply to the historical checkout after compilation:

```bash
node scripts/test-remote-drafts.mjs /path/to/vscode-server-web/bin/code-server
node scripts/test-screen-reader.mjs /path/to/orca-prefix 1.106.0
node scripts/test-screen-reader.mjs /path/to/orca-prefix stable
```

The server and browser use disposable homes/profiles, with provider traffic blocked.
The supplied VS Code Server license terms are accepted explicitly by the runner.

The screen-reader runner needs the Linux x64 dependencies listed in [Real screen-reader check](DEVELOPMENT.md#real-screen-reader-check).
Validation used extracted Orca/GTK/AT-SPI bindings under a temporary prefix; no system installation was changed.

Speech Dispatcher was unavailable.
These are genuine Orca-generated speech-text utterances, not audible-output or human-usability results.
Message role and heading level are spoken; message numbers can occur in article context and are not guaranteed in each utterance.

Plans 03 and 04 now have their required remote-placement and actual screen-reader evidence.
Per-workspace native consent remains mandatory before retention; no unverified topology is silently treated as verified.
All seven implementation plans are complete and retired after the Git/PR handoff.
This document retains their behavior and validation evidence.

Other unverified paths: Remote SSH/WSL/container or cross-machine deployments, non-Linux UI and screen readers, audible output/human usability, packaged native installation and live providers.
No live model, provider authorization, upload, release tag, package publication or release workflow dispatch was used.
`npm ci` reported two audit vulnerabilities (one moderate, one critical) in the unchanged lockfile; dependency remediation is outside this UX change.

### Earlier failures and corrections

An initial integrated browser run found short-panel clipping, and native fixtures exposed an incorrect assumption that filtered native separators remain visible.
The layout was corrected; the fixture verifies real unfiltered keyboard group navigation and filtered actions.
A later repeat found an intermittent wrap-reading-position failure: focus could place the reading heading below visible code, and a gutter caret could select an unrelated anchor.
Wrapping now retains the focused reading target across consecutive toggles and uses caret offsets only inside the visible code anchor.
The corrected discovery/wrap fixture passed ten consecutive runs.

Follow-up validation exposed test-harness errors: concurrent compile wrappers conflicted on generated assets; native local-command checks needed a settled composer scope and the real Reload Resources approval; IndexedDB used out-of-line keys; and reload could detach an old frame during discovery.
The runners now handle these cases.
Orca's X11 driver also needed modifier release ordering to preserve Shift+H direction.
These failed attempts are not counted as successful checks.
An optional formatting check also reports pre-existing style errors in `scripts/test-native-ui.mjs`, confirmed against its committed version; no broad unrelated reformat was applied.
The required `src resources` Biome check and the new-runner checks pass.

Actual Orca then found a product defect: CSS-generated decorative π content became a parentless accessibility section.
The first heading could be spoken, but subsequent heading navigation failed.
A real `aria-hidden` span now keeps that decoration outside the navigation target while preserving its visible style.
Both versions passed four times each after the fix; the final two passes per version also used the strengthened actual-focus assertion.

The local-command regression first failed with Send still blocked after acceptance.
After release was corrected, a delayed-acceptance browser test exposed a second defect: a newer draft's debounce could expire while the handoff blocked writes.
Accepted and rejected handoffs now restart retention without relaxing revision, binding or ownership guards.
Both failures were reproduced before the fixes; unit and browser regressions now pass.
The full package/unit/browser, native Host/UI, remote and real Orca checks above were rerun successfully.
