# Workflow Validation — 2026-09-12

**For current build and test commands, see [Development and release](development.md).**
This historical record groups follow-ups by milestone, not by the date of each rerun.
Commands, versions, test counts, and results apply only to the recorded revisions and environments.

| Milestone | Evidence and follow-ups |
| --- | --- |
| 2026-09-12 | [Eight workflows](#automated-evidence) · [Compatibility and UI](#compatibility-and-ui) · [Package](#package-and-review) · [PR #12](#pr-12-review-follow-up) · [Composer controls](#default-pi-composer-controls) |
| 2026-09-14 | [Chat transcript and images](#chat-transcript-ux--2026-09-14) |
| 2026-09-16 | [Queued attachments](#queued-attachments--2026-09-16) · [Post-merge recovery](#post-merge-queue-recovery-follow-up) |
| 2026-09-17 | [Queue transcript parity](#queue-transcript-parity--2026-09-17) |
| 2026-09-20 | [Process-local bridge](#process-local-vs-code-bridge--2026-09-20) |
| 2026-09-21 | [Semantic context, review and repair](#semantic-context-change-review-and-diagnostic-repair--2026-09-21) · [Native APIs](#native-extension-host-observations) · [Linux UI](#integrated-native-ui-walkthrough) · [PR #36 and #37 results](#pr-36-and-37-results-by-revision) |
| 2026-10-16 | [Panel rich content](#panel-rich-content--2026-10-16) · [PR #50 and hosted failure](#pr-50-review-follow-up) |
| 2026-10-17 | [Windows launch repair](#windows-pi-process-launch-repair--2026-10-17) · [Failures and limits](#existing-failures-and-validation-limits) |

See [deferred usage checks](#deferred-usage-checks-from-earlier-plans) for gaps across plans.

## Automated evidence

The first validation covered all eight milestones in `docs/plans/2026-09-12_workflow-features-plan.md` on `narumi/feat/workflow-features`, based on `origin/main` (`6a405a9`).
The user explicitly delegated acceptance and deferred interactive VS Code and remote checks to real-world use.
Deferred checks did not count as passes.
The completed plan was removed after the evidence audit.

`npm test` compiled the entire extension and ran all registered Node test files without a live model.
All 73 passing baseline tests stayed registered.
The candidate passed **105 tests** with no failures or skips.

The pre-commit hook initially blocked five worktree fixtures that inherited Git state.
Runtime worktree commands and fixture Git commands then sanitized inherited `GIT_*` variables.
`GIT_INDEX_FILE=.git/index npm test` passed all 105 tests without bypassing the hook.

**Coverage in `src/test/`:**

- **Staged review**
  - `gitReview.test.ts`: real temporary repositories, unchanged index/worktree hashes, partial staging, unborn or empty HEAD, multiple roots, renames, deletions, and Unicode, tab, or newline paths.
    Checks included invalid UTF-8 rejection, binary/oversized/symlink/submodule exclusions, malformed findings, cancellation, and a stale index.
  - `workflowControllers.test.ts`: confirmation denial, immutable finding navigation, stale captures, and untrusted or virtual workspace rejection.
- **Selective edits**
  - `editHunks.test.ts` and `editProposals.test.ts`: deterministic fallback for newlines, Unicode, repeated lines, and size; selection revision, empty or invented IDs, serialization, failure, disposal, and whole-edit compatibility.
  - `editorWorkflow.test.ts`: the registered action used a fake host and model.
    The selected Preview matched one workspace edit, and a later manual buffer edit blocked Apply entirely.
    Native Undo still required an interactive check.
- **Task import**
  - `backgroundResults.test.ts`: real detached worktrees, task commits, untracked and deleted files, unchanged unrelated edits and index, duplicate imports, dirty/stale/unsafe inputs, executable-bit exclusions, and partial I/O recovery.
    Configured Git filters, fsmonitor, and external-diff helpers did not run.
  - `backgroundManager.test.ts`: legacy, interrupted, PID, missing, and invalid metadata; cancelled-task results, preview expiry, persisted import reports, explicit owned-path cleanup, retained source, and protection against eviction during review.
  - `backgroundAgentLifecycle.test.ts`: startup acceptance, failures, active capacity, and eviction.
- **Context**
  - `contextInspector.test.ts` and `attachmentUtils.test.ts`: exact multilingual byte counts, source/range/revision metadata, malformed timestamps, truncation, image bounds and unknown usage, host edit/redact/pin, and accepted-ID consumption.
    Foreground and background submissions used the attachment manager's current text snapshots.
    Failed submissions did not consume them.
  - `sidebarHtml.test.ts`: composer revision guards preserved newer drafts.
- **Test repair**
  - `testRepair.test.ts`: command validation, redaction, log bounds, no-test matches, finite attempts, and observed process statuses.
    Failure cases included missing executables, timeout, cancellation, output caps, descendant termination, and fallback cleanup for escaped pipes.
  - `workflowControllers.test.ts`: a deliberately failing real Node test, read-only repair with a fixture model, Preview/Apply, approved save, and a passing rerun with the unchanged command.
    Denial started no further process.
- **Checkpoints**
  - `checkpointHistory.test.ts`: real subprocess writes after request-start capture but before tool notification, deterministic restore, dirty/external/shell/custom-tool/symlink rejection, request-start overflow, and process-exit status.
    Other checks: retained recovery bytes, newer dependencies, count and byte limits, and expiry on reload.
    Recovery-protected history could not retain an evicted incoming payload outside its budget.
- **Queue**
  - `workflowProtocol.test.ts`: fake RPC process, ordering, duplicates, acceptance before delivery, clear before abort, no replay after unknown command, timeout, or exit, bounded complete/partial/EOF frames, and settlement on forced shutdown.
  - `workflowHost.test.ts`: callback-owned queue rejection, busy state through continuations, serialized session/model/compaction operations, recovered drafts, disconnect on unsupported clear, and session-workspace headers.
  - `sidebarHtml.test.ts`: Enter to steer, Alt+Enter for follow-up based on the client platform, and Ctrl+Q for Windows follow-up.
    Other checks: remote-host-independent detection, immediate idle sends, keyboard-only queue dispatch, revision-safe clear/append, and no local duplicate transcript entries.
- **Debug**
  - `debugContext.test.ts`: fake DAP read-command allowlist, count/value/total/deadline limits, lazy and environment omissions, cyclic/malformed/unavailable responses, and invalidation on continue, step, or restart.
  - `workflowControllers.test.ts`: the actual command adapter never submitted to Pi on cancellation, an unsupported adapter, or resume during inspection.
    This did not establish live debugger or model coverage.

**Cross-workflow checks:**
`workflowHost.test.ts` confirmed that the packaged read-only gate blocked mutating and custom tools in a default Pi toolset until `agent_settled`.
`manifest.test.ts` checked command contribution, registration, documentation, unchanged engine and host kind, and pinned minimum declarations.

## Compatibility and UI

**Environment:** Linux, Node.js 26.8.2, npm 11.19.1, Git 2.43.0.
This run did not verify real Windows, minimum or current VS Code, SSH/container hosts, provider integration, or live Node debugger behavior.

- **Compilation:** TypeScript 5.9.3 used exactly `@types/vscode@1.106.0`, not newer installed API types.
  The minimum stable declarations included `debug.activeStackItem`, `DebugStackFrame`, `onDidChangeActiveStackItem`, `DebugSession.customRequest`, and debug adapter trackers.
  `engines.vscode` stayed at `^1.106.0` and `extensionKind` at `workspace`, with no proposed API, browser entry, or SDK migration.
- **Debugger:** The review checked js-debug variable reads in [`variableStore.ts` at `41bd9bb`](https://github.com/microsoft/vscode-js-debug/blob/41bd9bb831a46c2668cab14d8455e8e3bff58477/src/adapter/variableStore.ts) and the adapter's documented custom generators.
  Only Node/js-debug local-scope capture was enabled.
  Custom generators and automatic getters were blocked, but adapter behavior could have side effects across versions.
- **Browser:** Headless Chrome 148.0.7778.167 rendered the generated Sidebar with a mocked VS Code bridge at 280 and 400 px in light, dark, and high-contrast theme-variable fixtures.
  All six cases passed checks for no horizontal overflow, keyboard focus, proposal/import gates, and queue controls.
  This smoke test included screenshot inspection, not the Extension Host, native Quick Pick, or native Undo.

## Package and review

- **VSIX:** `npm run package` passed the full suite and produced a local VSIX despite the existing missing-`repository` manifest warning.
  Inspection found 52 entries and 42 compiled runtime modules, including all new workflow modules, plus the packaged permission and read-only gates.
  The archive excluded source, tests, docs, fixture repositories, raw debug/checkpoint data, source maps, and development dependencies.
  Validation restored the pre-existing ignored VSIX without installing or publishing a package, tagging a version, or running a release workflow.
- **Audit:** `npm audit --omit=dev` reported zero vulnerabilities.
  The full development audit reported three pre-existing transitive advisories: `fast-uri` and `js-yaml` (high), and `qs` (moderate).
  None shipped in the VSIX.
  Only the VS Code type dependency changed.
- **Review:** `git diff --check` and the full diff review covered identifier/path validation, read-only provider policy, process cleanup, before-prompt capture, dirty/stale/dependency checks, partial failures, retention/disposal, queue/session ownership, minimum API, and scope.
  Import and restore were not transactional against external writers or another window.
  The checks did not establish broader atomicity or complete shell rollback.

## PR #12 review follow-up

[PR #12](https://github.com/narumiruna/picode/pull/12) records the review outcomes.
All three rounds passed the normal, Git-hook-environment, and package suites with zero production audit vulnerabilities.
Each inspected VSIX had 52 entries and 42 runtime modules, including the fixes but no source, tests, docs, or development dependencies.
All three rounds preserved the original ignored VSIX, byte-for-byte in the first two.

| Review round | Focused tests passed | Tests passed per full run | Pre-fix evidence |
| --- | ---: | ---: | --- |
| Snapshot confirmation | 5/5 controller | 107/107 | Formatting regression failed |
| [Subsequent findings](#subsequent-review-findings) | 28/28 | 112/112 | Nine expected failures on pre-fix compiled runtime code |
| [Budget and subfolder](#budget-and-subfolder-follow-up) | 17/17 | 116/116 | Five expected failures on pre-fix code |

**Snapshot confirmation.**
A conditional warning prefix removed a leading space from messages without warnings.
Two new controller tests covered zero, one, or multiple warnings, inspection before approval, unchanged Send/Redact actions, reinspection after redaction, cancellation, unmatched redaction, and transmission bounds.
The formatting regression passed after the fix.
`npm test`, `GIT_INDEX_FILE=.git/index npm test`, and `npm run package` used `@types/vscode@1.106.0`.
The VSIX contained the corrected prompt and `git diff --check` passed.

**Repair picker wildcard.**
The review did not demonstrate a defect, so the filter stayed unchanged.
[VS Code 1.106.0's simplified dialog](https://github.com/microsoft/vscode/blob/1.106.0/src/vs/workbench/services/dialogs/browser/simpleFileDialog.ts#L1059-L1071) explicitly matches `*` against any file.
The native path forwards extensions to [Electron, which documents `*` as the all-files wildcard](https://www.electronjs.org/docs/latest/api/dialog).
This was source and contract evidence, not a live native-dialog test.

### Subsequent review findings

Eight additional findings were independently reproduced and fixed.
The regressions passed after recompilation:

- `workflowControllers.test.ts`: test runs bound sources to versions and rejected dirty or changed sources before provider submission.
  Multiline file input preserved CRLF, LF, and Unicode failure logs and rejected missing, binary, or oversized logs.
  Getter guards blocked expansion in the debug workspace or after approval-time setting changes.
  The real failing-test → repair → passing-rerun fixture still passed.
- `backgroundResults.test.ts`: with `core.filemode=false`, capture and import accepted content-only executable changes but rejected indexed mode changes and additions.
  Only retained files counted toward the byte budget, so a later file fit after an oversized candidate (360,020 retained bytes).
  This exercised the Windows-related index-mode path on Linux, not native Windows.
- `workflowHost.test.ts`: a single owner recovered failed queues without duplication or unnecessary history eviction.
  Cases included malformed or missing acknowledgements, clear/abort failures, failed abort after clear, consumed pending text, and concurrent cancellation.
- `testRepair.test.ts`: no-test detection used only runner summaries, not test names or diagnostics.
- `sidebarHtml.test.ts` and manager tests: ordinary Resume stayed available, but isolated tasks hid Resume, rejected it on the host, and routed users through Open Worktree.

Native VS Code, Windows, remote, provider, and debugger paths remained deferred.

### Budget and subfolder follow-up

Five later findings were independently reproduced and fixed.
After recompilation, the regressions confirmed:

- **Staged budget:** Only fully retained file pairs counted.
  Real Git tests retained a valid 200,000-byte pair after oversized and binary omissions without changing the index.
- **Checkpoint budget:** Only accepted candidates counted.
  A later small file fit after aggregate or per-side overflow.
- **Navigation:** Selection extended through the captured final line on both before and after sides.
  Cases covered same-line and multiline findings, CRLF, UTF-16 characters, and missing final newlines.
- **Subfolder review:** Root and subfolder controller fixtures verified staged review and navigation without changing Pi's runtime workspace or session.
- **Import:** The controller compared complete Git identities, rejected another worktree, named the actual repository destination in approval, and held both repository and active-cwd operation gates.
  If acquisition failed, it released the first gate.

## Default Pi composer controls

- **RPC startup:** Foreground and background tests found no fixed `--tools` argument.
  Foreground startup appended no mode prompt.
  Background/worktree startup retained only the independent-task working-directory instruction.
  Tests confirmed removal of the runtime profile source, its test, and the `picode.defaultMode` manifest contribution.
- **Requests:** Conversation-controller tests confirmed that every non-read-only request began conservative change tracking.
  Any tool start, including `read` or an unknown extension tool, disabled automatic retry.
  Tests still covered the documented scopes of the packaged read-only and built-in mutation permission gates.
- **Webview:** Tests verified model → thinking level → Send DOM order, no mode or handoff controls or protocol messages, and narrow-width no-wrap and truncation rules.
  Interaction checks covered ordinary welcome drafts, idle sends, busy steering and follow-up dispatch, Shift+Enter newline, IME handling, nonqueueable draft preservation, and revision-safe acceptance and rejection.
  The extension neither read nor overrode Pi's `steeringMode` and `followUpMode`.
  Pi retained its one-at-a-time defaults and user configuration.
- **Package:** `npm test` and the package run each passed 120/120 tests.
  The VSIX contained 51 entries, 41 compiled runtime modules, both packaged gates, and the new composer behavior.
  Inspection found no `--tools` RPC path, stale runtime profile, source, or test files.
  Packaging retained the missing-`repository` warning and restored the pre-existing ignored VSIX byte-for-byte after inspection.
- **Layout:** Headless Chrome at 280 and 220 px showed no composer-row or document horizontal overflow.
  DOM order stayed Add Context → spacer → Stop → model → thinking → Send.
  This generated-webview check did not test a live Extension Development Host or native Windows/WSL shortcuts.

## Chat transcript UX — 2026-09-14

Image bytes stayed out of persisted and routine state.
Deterministic coverage:

- `sidebarState.test.ts`: legacy v1 text/context restore, malformed descriptor rejection, metadata-only serialization, unavailability on reload, message character limits, and bounded short labels.
- `imageAssets.test.ts`: MIME/Base64/decoded-size/header/dimension validation, the 16,777,216-pixel boundary, SHA-256 deduplication, bounded browser-rejection retention, and blocked readmission.
  Cache and delivery checks covered oldest-first byte/count eviction, failed-delivery retry, repeated-state deduplication, missing assets, and reset with the webview lifecycle.
- `sidebarHelpers.test.ts`: Pi's observed text-plus-image history shape, retained-suffix limits before decoding, a 25 MiB per-sync budget with newest items first, and queue uncertainty on nested warnings.
  Image cases covered duplicates, unsupported or malformed payload placeholders, cache eviction, generic labels, and stable-ID label merging.
- `contextInspector.test.ts`: consumption only on acceptance, snapshot retention on rejection or cancellation, retry descriptor retention, and preservation of attachments added during startup for the next draft.
- `sidebarHtml.test.ts`: generated client state transitions and image delivery, DOM-only attachment labels, full-label tooltips, loading/unavailable states, data-URL validation, thumbnail/preview decode rejection, and modal close/Escape/focus return.
  UI checks covered concise error details, cancellable Stop visibility, stale-lock clearing, compact composer and inline code, responsive grid CSS, in-flow tool ordering, and delayed-decode scroll rules.
- `piRuntimeDeletion.test.ts`: narrow Trash-unavailable classification, original-session binding across replacement startup, replacement identity detection for Sidebar reconciliation, and explicit `useTrash: false` routing.
  Cases included cancellation with the conversation kept, separately confirmed permanent deletion success, and ordinary and permanent failures.

**Suite and package.**
The suite passed 150 tests across 30 files.
`npm run package` repeated the suite and produced a 53-entry VSIX with 42 compiled runtime modules, including `imageAssets.js`.
Inspection found no source, tests, docs, source maps, or development dependencies.
Packaging required the existing repository URL in package metadata because `vsce` rejected the README's relative `LICENSE` link.

**Browser.**
Chrome for Testing 153 rendered the generated webview at 280, 400, and 600 px in light, dark, and high-contrast token fixtures.
All nine cases showed no document, app, or composer horizontal overflow, a 42 px empty composer, two decoded thumbnails, and full context tooltip and preview labels.
Enter and Space opened previews, Escape and close returned focus, and tool activity appeared after the response.
Inspection of three representative screenshots covered truncation, focus visibility, contrast structure, tool spacing, and composer layout.

**Limits.**
The browser rendered package-equivalent HTML, not an interactive Extension Development Host.
Deferred checks included native screen-reader output, pointer interaction, a live Pi provider history/reload/session-resume cycle, and a real remote file provider's Trash error.

## Queued attachments — 2026-09-16

Pi Chat used the composer attachment snapshot for native Pi steering and follow-up queues instead of deferring attachments to a later message.

- `workflowProtocol.test.ts`: image-bearing `steer` requests, text-only compatibility, queue image-count rejection, acknowledgement ordering, clearing, timeout, unsupported commands, and process exit.
- `contextInspector.test.ts`: attachment-only prompt generation, text-context framing, slash-command rejection, accepted-ID consumption, text/image snapshot restoration, preservation of newer and pinned items, and atomic failure when the current draft reached its limits.
- `workflowHost.test.ts`: image handoff, duplicate text, one-at-a-time and grouped delivery, clear-before-abort recovery, delivery/acceptance races, and uncertain disconnects.
  Recovery checks covered count and 30 MiB limits, one-shot restoration handles, no automatic replay, and exclusion of image bytes from public runtime state.
- `sidebarHtml.test.ts`: attachment-only Enter steering and Alt+Enter follow-up, pending-image and model-capability checks, and attachment-aware queue status.
  Tests retained keyboard-only dispatch and composer revision guards.

**Review follow-up.**
Tests verified exact pinned-snapshot recovery, atomic validation of cleared and ordinary queue updates, release of orphaned recovery handles after conversation deletion, and attachment-only queueing after Sidebar conflict resolution.
A locked two-phase recovery committed text only after attachment restoration succeeded.
A rejected image preview retained its unavailable transcript descriptor and recovery ownership, so the proposed loss was not reproduced.

**Before and after merge.**
Both rounds passed `git diff --check` and reported zero vulnerabilities with `npm audit --omit=dev`.
Both inspected VSIX archives had 57 entries and 44 compiled runtime JavaScript files, with no source, tests, docs, source maps, or `node_modules`.

| Round | Focused passes | Full suite and `npm run package`, each |
| --- | --- | --- |
| After integrating the then-current `main` | 53 tests / five files | 177 tests / 33 files |
| [Post-merge recovery](#post-merge-queue-recovery-follow-up) | 45 tests / three files | 181 tests / 33 files |

The first VSIX (`15c72c910dec24398a8c9ec52cc7973c740e20119d8d9976ebd337e0b0706a14`) contained the queued-attachment markers.
The automated checks did not establish live-provider delivery, native Extension Development Host interaction, Windows/WSL shortcuts, remote-host behavior, or recovery across reload.

### Post-merge queue recovery follow-up

Host regressions in `workflowHost.test.ts`, `sidebarHtml.test.ts`, and `contextInspector.test.ts` covered three post-merge findings:

1. On process exit, recovery treated a shortened remote queue as the undelivered suffix.
   It preserved the remaining item's attachment handle without duplicating the delivered prefix.
2. If an attachment-removal race left an empty snapshot, the host explicitly rejected the webview submission and released its pending lock.
3. The runtime received queued attachment resources and rejected workspace mismatches with the active Pi session before changing the queue.

Biome also passed.
The post-merge VSIX (`3f31525c591c1b0a0440bb5c52ccf1dfef51b727718943716913e000a3aa093f`) included the workspace and rejection markers and the three required TypeScript resource gates.
All 44 compiled runtime JavaScript files were top-level.
The pre-existing ignored VSIX was restored after inspection.
Live-provider and Extension Development Host paths remained unverified.

## Queue transcript parity — 2026-09-17

Steering and follow-up text stayed visible with Pi-compatible labels until Pi emitted the authoritative queued user-message start.
Pi Chat then moved the instruction into the transcript before the assistant's continuation.

- `workflowHost.test.ts`: grouped and one-at-a-time removal/start sequences, FIFO duplicate text, removal without a user start, settlement recovery, delivery before command acknowledgement, and malformed acknowledgement after confirmed delivery.
  The shared 30 MiB attachment budget covered queued, awaiting, and recovered records.
  Public summaries stayed bounded and omitted image bytes.
  Sidebar checks covered exactly-once promotion, no duplicate initial prompt, context/image descriptors, and stable image-label reconciliation when authoritative history replaced local history.
- `sidebarHtml.test.ts`: pending-list additions, updates, and removals with duplicate, multiline, and HTML-like text; attachment indicators, Pi-style labels, narrow overflow constraints, DOM text nodes, keyboard-only submission, and the transition to the transcript.
  The runtime's stable instruction ID was the only delivery path, so no fallback Pi-message parser was needed.

**Results.**
Focused validation passed 53 tests across `workflowHost.test.ts`, `sidebarHtml.test.ts`, and `sidebarHelpers.test.ts`.
The full suite and final `npm run package` each passed 184 tests across 33 files.
`git diff --check` and Biome passed, and `npm audit --omit=dev` reported zero vulnerabilities.

The inspected VSIX (`32a9d2f4a06e04b44a75e2e04f368495e8423fd01fcd85bb0ef701dcdcbf9bff`) had 57 entries and 44 compiled runtime JavaScript files, including the delivery event, awaiting-delivery budget accounting, and pending-list markers.
It retained the three required TypeScript resource gates but excluded source, tests, docs, source maps, and `node_modules`.
No VSIX existed before the run, and the generated artifact was removed after inspection.

**Limits.**
Deterministic RPC, host, generated-webview, and package checks covered the lifecycle.
An interactive Extension Development Host and live provider were unavailable.
The requested tool-boundary timing, duplicate-text/image interaction, native Windows/WSL shortcuts, remote hosts, and live-provider behavior remained unverified.

## Process-local VS Code bridge — 2026-09-20

The bridge shipped only in the VSIX.
Foreground RPC and **Open in Terminal** Pi processes received it through `--extension`.
New release and source installations created no Pi extension directory.
Upgrade cleanup targeted only `extensions/picode.ts` and `extensions/pi-vscode.ts`.

**Real Pi probes, without a provider request:**

- An isolated `PI_CODING_AGENT_DIR` probe copied the same extension factory to a global discovery path and a different explicit `--extension` path.
  Pi ran both factories, the explicit path first.
  Pi did not deduplicate different paths, so legacy cleanup was necessary before process-local loading.
- A real RPC startup with the bundled `resources/picode-bridge.ts` and a `session_start` probe reported `vscode_context`, `vscode_notify`, and `vscode_open_file` in `pi.getAllTools()`.
  The same isolated startup without the bridge reported only built-in tools.
  This verified process-local registration and the documented ordinary-terminal opt-in.

**Host and installer tests:**

- `workflowHost.test.ts`: workspace-host VSIX path, a path with spaces, all three future-terminal environment variables, foreground extension ordering, authenticated environment forwarding, and a direct argument array for terminal handoff with session resume.
- `backgroundManager.test.ts`: background and worktree launches omitted the bridge and explicitly deleted inherited bridge port, token, and path variables before spawn.
  `piRpcClient.test.ts` covered the environment-removal helper.
- `installer.test.ts`: both the source cleanup helper and release shell installer ran against temporary clean and upgrade directories.
  Clean installation created no Pi configuration path.
  Upgrade cleanup removed only the two historical files and preserved another extension.
  `manifest.test.ts` verified that the obsolete installer helper was gone and the bundled bridge remained required.

**Review follow-up.**
Activation performed the same exact-path migration before constructing the runtime, covering direct VSIX and Marketplace upgrades that skipped installer scripts.
`legacyBridge.test.ts` verified the same clean-install and upgrade behavior for explicit and default Pi agent directories.
A directory at a legacy file path caused cleanup to fail closed.
`manifest.test.ts` checked that cleanup preceded runtime construction.

**Results.**
`npm test` and the final `npm run package` each passed 195 tests across 34 files.
`npm audit --omit=dev` reported zero vulnerabilities and `git diff --check` passed.
The inspected VSIX (`c0e25f19e4c42b4f4b75ff7a0dd01e67bfc4713bd074751eb1e2cbd36bac6ff9`) had 58 entries, 45 top-level compiled runtime JavaScript files, exactly one `extension/resources/picode-bridge.ts`, and the activation-cleanup markers.
It excluded source, tests, docs, source maps, `node_modules`, and both obsolete and new installer helper scripts.

**Limits.**
The RPC probe and mocked VS Code terminal/runtime checks covered processes and arguments, not native host placement or UI interaction.
An interactive Extension Development Host, Windows PowerShell terminal, and SSH/container host were unavailable.

## Semantic context, change review and diagnostic repair — 2026-09-21

Branch: `narumi/feat/semantic-context-review-diagnostics`, based on `origin/main` at `e4a3816`.
Baseline: 195 tests / 34 files.
Candidate: **214 tests / 41 files** passed with both `npm test` and `GIT_INDEX_FILE=.git/index npm test`.
Compilation stayed pinned to the VS Code 1.106 declarations without changing the engine or workspace-host placement.

### Deterministic and real-process checks

- **Semantic context:** `semanticContext.test.ts` covered Location/LocationLink normalization, nested and flat symbols, incoming and outgoing call commands, deterministic deduplication, and filtering of malformed, cross-workspace, and symlink results.
  Checks included missing providers, the 50-result limit, version changes, cancellation, deadline cleanup, bounded semantic attachment consumption, and authenticated TCP bridge rejection and metadata-only responses.
  Existing attachment tests retained inspect/redact/pin and revision coverage.
- **Git scopes:** `gitReviewScopes.test.ts` used real temporary repositories to distinguish partial staging from final worktree text without changing the original index or worktree.
  Cases included unborn state, deletion, rename, Unicode and tab paths, ignored and untracked files, local and remote base refs, detached HEAD, and moved HEAD or base.
  Tests checked binary/oversized/symlink/submodule exclusions, cancellation, and non-execution of configured helpers.
  Parser fixtures rejected invented paths, sides, and ranges in all four scopes.
  Existing staged-budget, unusual-path, rename-side, and subfolder tests were unchanged.
- **Findings:** `reviewFindings.test.ts` and `reviewActions.test.ts` covered captured Problems ranges and text, replacement, retention, disposal, Ask/Fix availability, divergent after-images, symlinks, subfolder workspace ownership, and stale-index rejection before Apply.
- **Diagnostics:** `workspaceDiagnostics.test.ts`, `workspaceDiagnosticsController.test.ts`, and `multiFileProposal.test.ts` covered exact file, diagnostic, and serialized-size limits, strict replacement parsing, unknown/duplicate/binary/operation rejection, and valid partial-file output.
  Cases included cancelled or empty selection, multi-root and URI filtering, duplicate diagnostics, dirty-buffer snapshots, approval denial, and stale responses.
  Two-file checks covered a read-only request, Preview, Apply, and diagnostic observations.
  Other checks: hunk selection, CRLF, read-only/stale/foreign files, operation conflicts, false Apply, and disposal.

**Lock conflict.**
Final review found a nested operation lock between Sidebar dispatch and multi-file Apply.
The store delegated the captured-root Apply lock to the adapter instead of taking a second lock.
The regression and minimum/current native tests used the exact Sidebar/store dispatch method.
The native tests verified that one Undo restored both files.
Single-file proposal/store tests were unchanged.

**Real Pi registration.**
An isolated, noninteractive Pi **0.86.1** RPC probe loaded the packaged bridge without a model request.
It observed `vscode_context`, `vscode_code_context`, `vscode_open_file`, and `vscode_notify`.
An independent startup without the bridge had no `vscode_*` tools.
Runtime and background tests verified credential and extension isolation.
The packaged read-only gate permitted code-context lookup but blocked mutating and custom tools.

### Native Extension Host observations

`npm run test:native -- <version> [untrusted]` created an isolated fixture, extension directory, and profile.
On headless Linux it ran under `xvfb-run -a`.
It invoked real language-provider commands and editor APIs without a live model provider.
It did not simulate user approval of every controller dialog.

| Environment | Result |
| --- | --- |
| Linux, VS Code **1.106.0** (minimum) and **1.138.0** (then-current stable) | Both passed the final trusted checks listed below |
| Linux, **1.106.0** and **1.138.0**, Restricted Mode | Separate launches without `--disable-workspace-trust` confirmed `workspace.isTrusted === false` and rejection of semantic lookup before invoking a provider |
| Windows desktop, **1.138.0** | [Native assertions passed; cleanup failed](#windows-api-details) |
| SSH into disposable Ubuntu 24.04 container, VS Code **1.138.0**, Remote-SSH **0.128.0** | [Remote API assertions passed](#ssh-api-details) |

The trusted Linux runs covered TypeScript definition, reference, symbol, and call-hierarchy commands, authenticated `codeContext`, cancellation, all four Git captures, and native Problems collection.
They also verified captured-document opening and disposal, native diffs, two-file Apply through the locked store route, and native Undo.

#### Windows API details

Windows used an isolated profile and a copied development extension (`process.platform === "win32"`).
Checks passed with real Windows Git, TypeScript providers, the authenticated bridge, four Git scopes, Problems and captured documents, two-file native diff/Apply, and Undo.
This run exercised adapter callbacks, not the later locked-store regression rerun on Linux and in deterministic host tests.

Cleanup failed on VS Code Git askpass directories, and the isolated runner was stopped.
Access denial left two fixture directory trees under `%TEMP%\\pi-native-windows-{i0YYIk,lTq1XT}`.
No existing user profile changed.

#### SSH API details

The remote Extension Host (`vscode.env.remoteName === "ssh-remote"`) passed checks for TypeScript providers, authenticated loopback code-context lookup, all Git scopes, Problems and captured-document opening, native diffs, two-file Apply, and Undo.
The extension and workspace ran under `/home/fixture` in the container, not on the UI host.
Remote-SSH logged a missing `remote-internal.setActiveFolders` command without failing these assertions.
Cleanup removed the container, temporary SSH key, and client profile.

### Integrated native UI walkthrough

`xvfb-run -a npm run test:native-ui -- <version>` passed on Linux **1.106.0** and **1.138.0**.
Playwright 1.63.0 drove real controls through the disposable development window's loopback CDP endpoint.
A disposable coordinator extension supplied fixture diagnostics and read native editor state.
A deterministic RPC subprocess supplied responses without running Pi tools or a live provider.
The runner omitted `--extensionTestsPath` because VS Code disables confirmation dialogs in that mode.

**Observed on both versions:**

1. **Attach** opened the native Quick Pick.
   Definition, References, Callers, and Document Symbols produced visible attachments without sending a prompt.
   Callees correctly reported no outgoing calls for the fixture.
2. **Review:** Cancelling the scope picker sent no RPC prompt.
   All four scope selections inspected immutable context, required native Send confirmation, and produced four distinct captured Problems entries.
   The branch picker selected the enumerated `base` ref.
3. **Findings:** Double-clicking the Problems row opened `picode-review` text.
   The **Problems row's Quick Fix menu** ran Ask and Fix through the real Sidebar/RPC route.
   The immutable editor was read-only, so its ordinary Quick Fix command was not a supported entry point.
   Fix disabled Apply until native Preview and supported Reject.
4. **Batch repair:** The runner selected and explicitly sent two fixture diagnostics in separate files.
   The response had three hunks, and deselecting the unrelated tail change left **2/3 selected**.
   Native diffs opened for both files, and one Apply changed exactly the selected text.
   The notification reported **1 disappeared, 1 still present, 0 not revalidated**.
   These were diagnostic observations, not test results.
   One native Undo restored both buffers.
5. **Reload** cleared captured Problems and proposal callbacks and terminated the old RPC child.
   The fixture sent exactly seven approved read-only prompts: four reviews, Ask, Fix, and batch repair.

**Notification regression.**
Native testing reproduced an Apply stuck at `Applying…` while the diagnostic notification stayed open.
The fix released operation and request locks for diagnostic and review-result notifications without waiting for dismissal.
Pending-notification regressions passed in `workspaceDiagnosticsController.test.ts` and `reviewActions.test.ts`.
Native assertions required completion before closing notifications.
A false or throwing native Apply also disposed of its pre-Apply diagnostic observer immediately while preserving retry and stale checks.
Delayed review actions retained and revalidated only a review ID, not an evicted raw snapshot.

**Scope and artifacts.**
The walkthrough automated Linux UI interaction, not human accessibility or model-quality evaluation.
Separate native API tests covered bridge and provider contracts, including missing providers and cancellation.
Windows and SSH results covered APIs only.
Successful runs also captured screenshots at `/tmp/pi-native-ui-1.106.0.png` and `/tmp/pi-native-ui-1.138.0.png`.

**Isolation and cleanup.**
Initial 1.138 launches accessed VS Code's default shared application store despite `--user-data-dir`.
The store was neither deleted nor rolled back.
Final runners added `--shared-data-dir` and isolated Git configuration, shared application data, workspace, profile, extensions, and Pi state.
Cleanup removed fixture workspaces and profiles, subject to the [Windows askpass exception](#windows-api-details).

### Verification and acceptance status

**Local verification passed; no repository CI checks were configured for this PR.**
Final checks included the normal and hook-environment suites, minimum/current native API and UI runners, both Restricted Mode launches, and real Pi registration.
No acceptance criterion was waived.
Live-provider quality, a human accessibility walkthrough, and broad third-party language-extension compatibility were outside the plan's checks.

- **Package:** `npm run package` passed all 214 tests.
  The inspected VSIX (`15d3dfb182b6c24edc5c0387d98eef1f84758f8e720d2f476eefdec2fe79e8d0`) had 63 entries and 50 runtime modules.
  It included all five new compiled modules, locked proposal dispatch, and the three TypeScript bridge/gate resources.
  It excluded source, tests, docs, scripts, source maps, Changesets, and `node_modules`.
  The original ignored VSIX was restored byte-for-byte.
- **Audit:** `npm audit --omit=dev` reported zero vulnerabilities.
  The full development audit still reported three pre-existing transitive advisories (`fast-uri`, `js-yaml`, `qs`).
  None shipped in the VSIX.
- **Diff:** `git diff --check` passed.
  Review covered command parity, trust/URI/path/race guards, operation ownership, notification and observer disposal, resource limits, remote placement, and backwards compatibility.

**Whole-repository Biome.**
Recorded command: `npm exec --yes --package=@biomejs/biome@2.5.13 -- biome check src resources` (no `biome` binary in the manifest).
The initial run had 151 errors versus 153 on the archived base.
The follow-up cleaned up formatting, imports, and declarations, added explicit filesystem types and SVG titles, and documented two narrow exceptions for intentional NUL/ANSI regex matching.
It disabled no rule globally.
Emitted-JavaScript and AST review accounted for reordered and merged imports, split declarations, equivalent regex escaping, and a test callback's unused return.
The formatting-only follow-up had its own commit.
The final run passed with zero errors, 379 warnings, and 9 informational diagnostics.
Warnings were neither hidden nor treated as errors.
Both normal and hook-environment suites still passed all 214 tests.

**Release note and handoff.**
The base branch adopted Changesets after the plan was drafted.
`changeset status` recognized `.changeset/semantic-review-diagnostics.md` without changing versions.
The release workflow generates `CHANGELOG.md`, so it was not manually versioned.
There was no version bump, publication, tag, or release dispatch.
Signed commits were pushed to [PR #36](https://github.com/narumiruna/pi-vscode/pull/36) for review against `main`.
The completed `docs/plans/2026-09-21_semantic-context-review-diagnostics-plan.md` was removed after all checkboxes and PR handoff passed.

### PR #36 and #37 results by revision

The normal, Git-hook-environment, and package runs each passed the full count shown for that revision.
Every round passed diff checks (`git diff --check` in the first four), with zero Biome errors and zero production audit vulnerabilities.

| Follow-up | Focused tests / files | Full tests / files | Biome warnings / infos | VSIX entries / runtime modules |
| --- | ---: | ---: | ---: | ---: |
| [#36 Review](#pr-36-review-follow-up) | 15 tests | 217 / 41 | 380 / 9 | 63 / 50 |
| [#36 Finding-fix buffer](#pr-36-finding-fix-buffer-follow-up) | 23 / 6 | 219 / 41 | 374 / 9 | 63 / 50 |
| [#36 Semantic ordering](#pr-36-semantic-ordering-follow-up) | 24 / 4 | 221 / 41 | 374 / 9 | 63 / 50 |
| [#36 Worktree containment](#pr-36-worktree-containment-follow-up) | 35 / 4 | 235 / 41 | 374 / 9 | 63 / 50 |
| [#36 Diagnostic capture after merge](#pr-36-diagnostic-capture-follow-up-after-merge) | 54 / 5 | 264 / 42 | 389 / 9 | 64 / 51 |
| [#37 Diagnostic encoding after merge](#pr-37-diagnostic-encoding-follow-up-after-merge) | 119 / 5 | 329 / 42 | 396 / 9 | 65 / 52 |

Every inspected VSIX retained the [original exclusions](#verification-and-acceptance-status).
The original ignored artifact was unchanged in every round, with checksum verification from the finding-fix buffer round onward.
The [PR #36 review ledger](https://github.com/narumiruna/pi-vscode/blob/ef2acdc79ec2f40ae02d700adf814d8d234aec39/docs/reviews/2026-09-21_pr-36-review.md) records scope, severity, evidence, and outcomes.
Submitted findings rose from three to four, five, six, and seven across the five PR #36 rounds.
From the second round, the ledger also covered the independently discovered writable-check race.

**Coverage limits.**
All six follow-ups ran Linux native checks on VS Code **1.106.0 and 1.138.0**.
The first two rounds added no Windows/SSH alias or human accessibility coverage.
The last three tested Windows with Node filesystem fixtures, not the Extension Host UI, and did not rerun SSH or macOS checks.
None of these follow-ups added live-provider evidence.

### PR #36 review follow-up

All three submitted findings were independently reproduced and fixed:

- Semantic lookup stopped disabling otherwise attributable checkpoints.
- Semantic source, target, excerpt, and diagnostic paths used the selected folder's URI spelling while retaining canonical filesystem checks.
- Multi-file proposals bound that spelling to the captured canonical root, kept canonical operation locking, and rejected retargeting before or during asynchronous Apply preflight.
  Nested file and directory symlinks stayed excluded.

Four regression assertions failed against the reviewed production code and passed after the fixes.
Changing only the diagnostic collector still failed proposal creation, so the adapter change was necessary.

**Linux UI.**
The full runner passed both normally and with `alias` appended.
The alias run confirmed that the actual Extension Host workspace URI retained the directory alias.
Semantic attachments, review/Problems actions, diagnostic selection and send, selected-hunk Preview/Apply, one Undo, and reload passed with deterministic RPC responses.
Both Restricted Mode launches and the real Pi registration probe passed.

**Inspected VSIX:** `0603bf82cbe7641840f2566263631676004a1c3ecaaeb2a64a7255b2b191f22c`.

### PR #36 finding-fix buffer follow-up

- **URI mismatch:** A separate canonical document bypassed unsaved content in a workspace-root alias.
  A distinct-buffer regression and a real VS Code 1.106.0 alias run reproduced the bug.
  The fix validated canonical containment, then opened the selected-folder-relative URI.
  The existing editor buffer and version controlled availability, response validation, Preview, and Apply.
  This supported a selected aliased repository subfolder without allowing fixes outside it.
- **Writable-check race:** Diff review independently found a race that failed all three ordinary, alias, and subfolder fixtures.
  The fix compared the after-image once the asynchronous writable check finished, rejecting changes before sending a fix request.

**Linux UI.**
Ordinary and alias runs confirmed that dirty finding buffers allowed only Ask and that direct Fix commands were rejected without a prompt.
After Undo, Problems Fix → Preview → Apply changed the workspace document, and one native Undo restored it.
Semantic checks, all four review scopes, partial-hunk diagnostic repair, cancellation, and reload still passed with exactly seven approved read-only fixture prompts.

**Inspected VSIX:** `800dd5d3c5dfa3c2be8faea6d936fb64705b7e359352c9b1d7eed2975a5889cb` contained both fixes.

### PR #36 semantic ordering follow-up

Semantic ranges were sorted first by file path, then numerically by start line, start column, end line, and end column before applying result and excerpt limits.
Deduplication keys, safety guards, and resource limits stayed unchanged.

Two regressions failed against `4de0acb` and passed after correction.
They covered all four coordinates, reversed provider order, duplicates, path precedence, the earliest 50 of 101 unique locations, and the first 20 attachment excerpt headings.

**Linux API.**
Deterministic fixtures verified numeric ordering.
Native Extension Host API smoke tests passed separately for real provider, bridge, and API compatibility.
There were no native UI, Windows, SSH, or live-provider quality reruns for this comparator-only change.

**Inspected VSIX:** `8c3391db976f9fa3260e51fc5561a59a03458c39eb69f63f818478d85b818f81` contained the numeric comparisons and unchanged deduplication and limit paths.

### PR #36 worktree containment follow-up

A P1 finding reproduced against `dfca1f3` showed that replacing a checked parent directory could expose outside-file bytes in unstaged or working-tree provider context.
Even final recapture validation could miss the substitution.

The reader retained root and ancestor identities and nanosecond change and modification times.
Before reading, it checked canonical containment and matched the named file to the opened file.
It rechecked the opened file's type, link count, and size, and repeated the containment and ancestor checks before retaining bytes.
POSIX nonblocking opens rejected a substituted FIFO without waiting for a writer.
The reader closed rejected descriptors.
Other processes still prevented any filesystem-wide atomicity guarantee.

- **Filesystem:** Ten real swap cases covered five interleavings in both scopes.
  Four failed before the fix and all passed afterward.
  Additional tests retained ordinary nested files and workspace-root aliases, rejected opened-file growth before reading, and rejected and closed a substituted FIFO.
  Only Linux ran the POSIX FIFO case.
- **Linux:** Native API tests and complete alias-workspace UI walkthroughs passed.
- **Windows:** An isolated Node 24.18.1 runner exercised 13 of the same compiled fixtures with native Windows Git and NTFS junctions.
  Capture guards rejected six junction swaps.
  Windows itself denied four rename variants after opening or during reading.
  All had zero foreign descriptor reads and balanced closes.
  Two canonical/alias controls and opened-size rejection also passed.
  Test-owned descriptor cleanup was corrected after an initial denied rename.
  Final runner and workspace cleanup succeeded.

**Inspected VSIX:** `8c038d7644d57ef926f62d9c1311b3400cae4c19a595f2ffda9f158a6f4f8bec` contained the containment, ancestor, opened-file, and nonblocking checks.

### PR #36 diagnostic capture follow-up (after merge)

After PR #36 merged, independent reproduction confirmed another P1 finding.
Substituting a file or parent between validation and VS Code opening a closed file could send outside bytes, even after restoring the parent or making the new document dirty.
The fix used a separate branch for a new PR: `narumi/fix/diagnostic-file-identity`, based on `main` at `80c5507`.

- **Clean or new documents** had to match a safely captured, bounded disk snapshot before inspection or transmission.
  `workspaceFiles.ts` shared the earlier descriptor and ancestor guards without changing Git text decoding or limits.
- **Already-dirty sources** were frozen before any filesystem await and reused without reopening.
  Changes to a later file during an earlier file's check were rejected.
- **Compatibility:** The reader still supported root aliases, BOMs, configured supported encodings, and editor EOL normalization.
  Unverifiable decoding failed closed.

The reader did not guarantee filesystem-wide atomicity.

**Regression results.**
Four disclosure fixtures failed before the fix.
All **29 capture tests** then passed, including eight ordinary/alias substitution cases, dirty/disk divergence, stale or closed buffers, root retargeting, deletion, byte and character limits, UTF BOMs, mixed EOLs, and malformed or unsupported encodings.

- **Linux:** Native API and complete alias UI runs passed with deterministic RPC responses, including real Preview/Apply/Undo and reload cleanup.
- **Windows:** An isolated Node **24.18.1** run passed **40 compiled filesystem fixtures**: 13 shared-reader/worktree cases and 27 diagnostic cases.
  All six diagnostic variants for parent junctions, restoration, and newly dirty documents ran and rejected foreign context.
  The two diagnostic leaf-symlink variants could not run because native `symlink` returned `EPERM` for the test account.
  Both passed on Linux.
  Windows still denied the four earlier worktree rename variants, so those races were not exercised.
  Owned fixture cleanup succeeded.

**Inspected VSIX:** `1b9ab1087c4cf008e7279c0dce461c786de701ad09103ae794bacbbf8c13510b` included the new shared reader.
No deferred feedback or clarification remained on PR #36.
The follow-up included a patch Changeset without a version bump, package publication, tag, or release dispatch.

### PR #37 diagnostic encoding follow-up (after merge)

The new diagnostic disk verifier rejected eight valid VS Code setting names that were not Node `TextDecoder` labels.
All eight failures reproduced before the fix.
`diagnosticEncoding.ts` mapped Shift JIS, EUC-JP/KR, KOI8-R/U, Mac Roman, and Big5 identifiers while retaining fatal decoding, BOM precedence, EOL normalization, and exact editor-text equality.

**Codec coverage.**
The 49-label upstream inventory had 41 non-ASCII positive fixtures and eight unsupported-codec fixtures.
Truncated multibyte data and foreign editor text were still rejected.
Big5-HKSCS `9dee` differed from VS Code in Linux Node 26 but agreed in Windows Node 24.
Tests therefore required actual decoder/editor agreement, not universal rejection.

- **Linux:** Both native API runs verified all **41 real encoded editor files** against safely captured bytes.
  Both complete alias UI walkthroughs passed Preview/Apply/Undo and lifecycle checks.
  The disposable workspace's encoding setting was restored.
  Short CJK UTF-16 fixtures used BOMs because VS Code's binary detector rejected the BOM-less form.
- **Windows:** Node **24.18.1** passed all **65 new encoding capture fixtures** with real temporary files.
  Windows symlink checks were not rerun.

**Inspected VSIX:** `ea22b409486e1d66b60efc7bbfe89a494eae651f796014c327270a2592f2d111` contained the pure decoder.
The [PR #37 review ledger](https://github.com/narumiruna/pi-vscode/blob/ef2acdc79ec2f40ae02d700adf814d8d234aec39/docs/reviews/2026-09-21_pr-37-review.md) records the sole feedback item, reproduction, scope, and limits.
The follow-up included a patch Changeset but took no release action.

## Panel rich content — 2026-10-16

Original Markdown remained authoritative in RPC and storage.
Rejected, incomplete, unsupported, or failed diagrams and formulas retained their source.
The README and Security guide documented the supported syntax and limits at the time.

**Linux results:**

- **Suite:** `npm test` passed **355 tests / 43 files**.
- **Browser:** `npm run test:rich-content` passed with actual Sidebar HTML, local fonts, fraction and matrix layout, flowchart and sequence labels and geometry, and MathML annotations.
  Security checks covered malicious HTML/SVG/URL rejection, script CSP, and no external requests.
  Layout checks covered light, dark, and high-contrast themes, 280 and 900 px widths, long table/code/math overflow, keyboard navigation, and reader scroll preservation.
  A delayed renderer fixture verified cache reuse and eviction, a 100-job queue, stale updates, detached replacement nodes, session replacement, and disposal.
- **Extension Host:** `xvfb-run -a npm run test:native -- 1.106.0` passed native regressions, including 41 encoding cases.
  The same command with `untrusted` passed the trust guard.
- **Development UI:** `xvfb-run -a npm run test:native-ui -- 1.106.0` passed actual webview rendering and existing workflow and reload checks with a deterministic Pi fixture.
- **Package:** `npm run package` passed.
  The inspected `pi.vsix` contained 130 files, including the host CJS renderer, browser bundle/CSS, KaTeX fonts, and third-party licenses, but no development dependencies.
  The browser bundle was approximately 5.1 MB before compression and the VSIX approximately 2.63 MB.
- **Installed UI:** `xvfb-run -a npm run test:native-ui -- 1.106.0 packaged` and `xvfb-run -a npm run test:native-ui -- 1.106.0 alias packaged` passed the complete walkthrough in disposable normal and symlinked workspaces.
  Math used fonts from the installed extension resource root, and flowchart and sequence SVG retained their labels.
- **Repository:** Biome and `git diff --check` reported zero errors.
  Biome retained 421 existing warnings and 12 informational diagnostics.
  `npm audit --omit=dev` reported zero findings.
  The full audit reported two existing development-only advisories in `qs` and `shell-quote`.
  Neither version changed from the base, and neither package shipped in the renderer bundles.

**Security and limits.**
The CSP deliberately broadened style permissions because generated KaTeX attributes and Mermaid SVG styles required inline styles.
Scripts stayed nonce-only, and eval, external resources, arbitrary message HTML/CSS, and diagram callbacks stayed blocked.
Synchronous rendering limited source, expansion, and edges but had no hard time preemption.
Only Mermaid flowchart and sequence syntax was enabled.
URI loading used stable VS Code APIs without changing host placement, trust, RPC, or persisted source formats.

These runs did not exercise a live provider, remote host, native Windows/macOS UI, browser-only extension host, or screen-reader application.

### PR #50 review follow-up

**Local checks passed, but the subsequent hosted merge check failed.**
The [PR #50 review ledger](https://github.com/narumiruna/pi-vscode/blob/ef2acdc79ec2f40ae02d700adf814d8d234aec39/docs/reviews/pr-50-review.md) records both findings, reproductions, outcomes, and validation limits.

- **Cache:** The original second scan reparsed all 100 messages.
  `MarkdownRenderer.renderBatch()` read existing hits before inserting misses, reducing the second scan to 36 parser calls, or at most 37 with changed streaming tails.
  Retention stayed at 64 entries and 2,000,000 characters.
  Tests also covered duplicate sources, oversized results, and character-limit eviction.
- **SVG:** Copies updated IDs, CSS selectors, and local URL/ARIA references through DOM and CSS APIs without changing text nodes, titles, descriptions, or CSS string values.
  The real fixture kept `piDiagram1` and `piDiagram10` in visible labels.
  Browser tests covered first and cached copies, distinct IDs, markers, hrefs, inline styles, nested rules, CSS URLs, and ARIA references.

**Local results.**
`npm run package` passed **357 tests / 43 files** and produced a valid 130-file VSIX.
`npm run test:rich-content` and `xvfb-run -a npm run test:native-ui -- 1.106.0 packaged` passed with the added cases.
Full Biome, diff checks, and production audit passed with the same existing warnings.
Host placement, minimum VS Code version, source storage, RPC, trust, and CSP stayed unchanged.

**Hosted failure.**
Node.js 22 failed the unchanged `iso885916` diagnostic fixture.
Local Node.js 22.23.3 reproduced `ERR_ENCODING_NOT_SUPPORTED` for `TextDecoder("iso-8859-16")`.
The other 93 tests in that file passed.
The encoding source and fixtures matched the PR base and then-current main.
The ledger identified a separate test-portability issue, not a panel regression, and recommended a separate encoding-test PR.

## Windows Pi process launch repair — 2026-10-17

The focused Windows launch tests passed, but the [full Windows suite failed](#existing-failures-and-validation-limits).
This evidence comes from the retired Windows process-launch plan after [PR #73](https://github.com/narumiruna/pi-vscode/pull/73) merged.
The user approved plan removal.
No checks were rerun, and failed or unverified checks did not become passes.

### Baseline and repair

| Revision | Commit |
| --- | --- |
| Merge base for review | `ec6dfe8465e7b0a96c18d28270164622fec91a89` |
| Reviewed head | `62d5f5c97ad2d42758d475ca7de3c60162b9d847` |
| Merged baseline | `d263ed22bc5a2f0ea340463c181ea4c74dd5a623` |
| New base for the repair after PR #75 merged | `a58127a469a8013bf2b5ecd4817e11c1daac7f3c` |

**Reproduction.**
Initial shim launches failed with `spawn EINVAL` on the base but succeeded unsafely on the reviewed head.
Isolated Windows fixtures reproduced argument expansion, harmless injected `echo` execution, and a surviving runtime after RPC stop.
A later deterministic baseline harness confirmed different parent/child PATH selections, duplicate mixed-case PATH entries after unset, and incorrect directory-qualified relative resolution.
Fixtures never executed the installed Pi binary.
Cleanup removed owned processes and temporary baseline copies.

**Repair.**
Windows launches used `shell: false`.
Native executables ran directly.
Complete standard npm Node shim templates resolved to a Node executable and script without evaluating batch text.
Custom wrappers failed before execution.
Prompts and context stayed on stdin.

RPC settled once after cleanup.
Restart guards and retained background warning subscriptions preserved uncertainty about cleanup.
The README and Security guide documented the support contract.

### Recorded verification

| Check | Environment | Result |
| --- | --- | --- |
| Native Windows launch/lifecycle suite | Windows 10.0.26300.9711, Node.js 22.23.3 and 26.6.0 | 35 tests passed across four files; verified argv, stdin, executable identity, root liveness, bounded uncertainty, and restart guards |
| Full unit/process suite | WSL Linux, Node.js 22.23.3 | 412 passed, three Windows-only tests skipped, 49 files passed |
| Biome 2.5.13 | Documented repository command | Exit 0; existing warnings remained |
| Minimum/current Extension Host smoke | Linux under Xvfb, VS Code 1.106.0 and 1.142.0 | Passed host, bridge, settings, edit/Undo, semantic, and encoding checks |
| VSIX | `npm run package` | Passed; the inspected 139-file archive included both clients, resolver, and process owner |
| Existing npm installation template | Windows, planner only | Recognized as a shell-free Node/script plan; Pi was not started |

**Windows:** After compilation, the native checks ran:

```bash
npm exec -- vitest run out/test/piSpawn.test.js out/test/piClient.test.js out/test/piRpcClient.test.js out/test/piProcess.test.js
```

**Linux:** Checks used `npm ci`, `npm test`, the documented Biome command, and `npm run package`.
After compilation, native smoke checks ran `xvfb-run -a node scripts/test-native.mjs 1.106.0` and the same command with `stable`.

Fixtures used disposable profiles or temporary directories.
Focused Windows launch/lifecycle CI was added in `.github/workflows/ci.yml`.

### Existing failures and validation limits

**Full Windows suite:** Neither the baseline nor the repair passed.

| Run | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Initial review (15 focused passes) | 362 | 27 | 1 |
| After rebase, Node.js 26.6.0 | 392 | 22 | 1 |

The original baseline reproduced the rebased repair's 21 platform/permission failures and intermittent semantic-bridge timeout.
Earlier repair runs passed the timeout case, but it recurred in the final full run.
Failures included symlink permissions, POSIX-only filename and path assertions, line endings, and shell-based installer fixtures.
A restricted PATH prevented fallback to an installed editor or Pi command.

**Linux:** Node.js 22.22.0 failed the Windows-1252 diagnostic fixture on both baseline and repair because byte `0x80` decoded differently from the fixture expectation.
The final suite passed on Node.js 22.23.3 without changes to unrelated encoding code.

**Limits:** Native Windows evidence came from real Node process fixtures, not a simulated platform flag.
The repair did not test a Windows Extension Host, packaged installation, browser or remote workflows, or a live provider.
There was no publication, version tag, installed-extension replacement, or release workflow dispatch.

Custom wrappers remain unsupported.
Windows descendant containment was not established.
A root-process exit does not prove that tool descendants stopped.
If a regression occurs, use a targeted correction or an explicit launch error.
Do not restore the unsafe shell path.

## Deferred usage checks from earlier plans

The user deferred remaining manual and workflow-specific checks to real-world use when accepting the earlier plans.
The [Linux UI walkthrough](#integrated-native-ui-walkthrough) covered native Quick Pick, diff, and Undo.
[Native API checks](#native-extension-host-observations) covered Restricted Mode and SSH in specific environments.
These results did not establish coverage for every earlier workflow, platform, remote layout, or live provider.

Remaining checks included:

- Full keyboard navigation and actual theme contrast.
- Untested native and SSH/container workflow paths.
- Installed Pi versions and live model providers.
- Paused Node.js debugger interaction.

For current limits, see the [README](../README.md#security-and-limits) and [Security guide](security.md).
For current commands, see [Development and release](development.md).
