# Native Pi parity validation

This record covers initial integration at `d2c42ca`, then [PR #77 review fixes](#pr-77-review-fixes) and [Pi core naming alignment](#pi-core-naming-alignment).
The versions, commands, and results apply to those checks, not to later releases.
In particular, the shell approval fixtures do not describe the [current permission policy](security.md#tool-and-shell-permissions).

For checks before integration, see the worktree records for [foreground controls](pi-control-validation.md), [editor dialogs](editor-dialog-validation.md), [thinking transcripts](thinking-transcript-validation.md), [session snapshots](session-snapshot-validation.md), and [authentication and transfer](auth-transfer-validation.md).

## Checked environment

Initial integration checks ran on Linux on 2026-10-18 with Node.js 26.8.2 and npm 11.19.1.
`npm ci` installed the locked dependencies with Husky enabled and no changes to dependency manifests or lockfiles.

- **VS Code:** The minimum was 1.106.0 and `stable` resolved to 1.142.0.
  The Node workspace Extension Host, stable API declarations, and trust and virtual-workspace boundaries did not change.
- **Pi:** The checks used an explicit external Pi 1.3.0 installation as a reference, not an Extension Host dependency or a new general minimum.

## Build, unit and browser checks

| Check | Result |
| --- | --- |
| `npm test` | Passed: host and browser TypeScript compilation, bundled assets, and 627 tests across 70 files, with 3 platform-specific skips. |
| `npm exec --yes --package=@biomejs/biome@2.5.13 -- biome check src resources` | Passed with no errors, 656 warnings, and 24 informational diagnostics. |
| `node scripts/test-rich-content.mjs` after compilation | Passed renderer/CSP/lifecycle, 72 interface layouts, four image cases, eight phases, 144 extension-UI layouts, completion, shell and thinking fixtures across four themes. |
| `node scripts/test-thinking-picker.mjs` | Passed 64 browser layout cases. |
| `node scripts/test-settings.mjs` | Passed scopes, reset, stale conflicts, drafts, keyboard, 12 layouts/themes, CSP and teardown. |
| Changed JavaScript syntax and `git diff --check` | Passed. |

The browser fixtures simulated IPC and did not establish native dialog or remote behavior.

## Native Linux checks

The initial runs used disposable profiles and workspaces with deterministic Pi responses.
No installed user profile or extension changed.

Commands after compilation:

- **Extension Host:** `xvfb-run -a node scripts/test-native.mjs 1.106.0`
- **Native UI:** `xvfb-run -a node scripts/test-native-ui.mjs 1.106.0`

| Checks passed | VS Code 1.106.0 arguments | VS Code 1.142.0 arguments |
| --- | --- | --- |
| Trusted Extension Host | `1.106.0` | `stable` |
| Restricted Mode launch guards | `1.106.0 untrusted` | `stable untrusted` |
| [Complete native UI suite](#full-ui-coverage) | `1.106.0` | `stable` |
| UI with a [workspace-root directory alias](#alias-path-checks) | `1.106.0 alias` | — |
| UI with the local VSIX installed only in the disposable profile | `1.106.0 packaged` | — |
| Multiline-editor and timed-confirmation UI fixtures | `1.106.0 editor` | `stable editor` |

### Alias path checks

Transfers used canonical paths for selected files and still rejected unsafe linked file paths.

### Full UI coverage

- **Responses:** Provider thinking, redacted and thinking-only responses, keyboard disclosures, and authoritative history after reload.
- **Status:** Keyed extension status and widgets, host warning/Stop separation, text safety, and native zoom geometry.
- **Editor dialogs:** Multiline LF, CRLF, empty, and Unicode values, edited revisions, privacy decline, Submit/Cancel, close/discard, timeout, read-only confirmation review, and process replacement.
- **File completion:** Local files, dirty snapshots, inspection, path-only insertion, failed capture, stale drafts, and exactly one explicit Send.
- **Shell:** Modal rejection and approval, inclusion and exclusion labels, inert correlated results, and attachment rejection.
- **Settings:** Scopes, reset, and drafts, plus native settings save/reset, dirty-buffer rejection, normal Save recovery, and passive MCP metadata without secrets.
- **Sessions:** Repeated reload, clone, no-summary navigation, fork, retained drafts, and terminal ownership across Extension Host reload.
- **Transfer:** Native export format and Save dialogs, exclusive-file collision, full-tree HTML, import Open and modal cancellation or approval, configured-directory retention, unchanged source, and verified imported history.
- **Sharing:** Read-only inspection, masked redaction, mandatory reinspection, and upload cancellation.
- **Authentication:** Provider and method selection, host and store approval, masked cancellation and simulated success, browser-approval cancellation, and unsupported helper handling.
- **Existing workflows:** Review scopes, Problems actions, proposal Preview/Apply/Undo, queue/Stop/recovery, and deletion confirmation.

**Authentication and transfer:** Ordinary model prompts stayed at 0 → 0 during preparation.
The disposable fail-closed `gh` stub was never invoked.
Simulated credential success did not authenticate or create a real credential store.
The fixtures cancelled browser and upload approvals.

**Terminal recovery:** The checks stopped only the captured disposable fixture writer before explicit Return.
Manual stops required a Linux process command-line identity check.
An exited zombie is not a running writer.
Terminal handles can change across reload; neither closing a terminal nor this test proves arbitrary descendant termination.

## Actual Pi public-contract references

These checks used an explicit Pi 1.3.0 installation and disposable HOME, agent, and workspace directories:

```bash
node scripts/test-pi-control-reference.mjs /explicit/pi/dist/cli.js
node scripts/test-shell-contract.mjs /explicit/pi/dist/cli.js
node scripts/test-isolated-sdk.mjs /explicit/pi-executable
node scripts/test-native-mcp-reference.mjs /explicit/pi/dist/cli.js
```

The local CLI reference was `/home/narumi/.bun/install/global/node_modules/@earendil-works/pi-coding-agent/dist/cli.js`; the explicit executable was `/home/narumi/.bun/bin/pi`.
These paths are not runtime defaults.

1. **Control:** Checks passed for three reloads, abandoned and first-turn forks, clone, null-leaf rejection, no-summary navigation, missing-command protection, and unchanged session identity.
   Empty sessions reloaded, exposed bounded import-location metadata without creating a header, and reopened the assigned path with a non-durable ID.
2. **Shell:** The `user_bash` checks verified that throws and invalid results failed closed.
   Replacement-result semantics, packaged RPC approval and denial, and context inclusion and exclusion with retained history also passed.
   Only harmless local `printf` commands ran.
3. **Isolated SDK:** Discovery, export, and import passed with an empty isolated store and unchanged source bytes.
   Active-leaf export excluded an abandoned branch; import covered the complete tree.
   An external source with the same working directory showed that `getSessionDir()` was independent of the source's parent directory.
   The digest matched all persisted entries, including abandoned branches; active-leaf verification was separate.
4. **Native MCP:** Local stdio tools and resources passed checks for direct, deferred/search, codemode, hidden, and per-tool exposure.
   Checks also passed for disabled and replacement ownership, malformed connection errors, two reloads, focused read-only mutation denial, and exit of all 11 fixture processes.
   The fixture used fixed in-process provider responses, not a live model or external server.

## Initial integration review

Independent read-only review checked all 13 matched plans and found no remaining blocking P1 or P2 defect at that stage.
Focused regression tests covered these integration fixes:

- Imported history under held operation ownership without overwriting a newer request, execution or history generation.
- Unsaved-session shell, import-location reads and controlled restart/return, while saved/foreign headers still fail closed.
- Actual versus cached session identity before restart and disconnect after uncertain shell identity.
- Disposal, changed launch settings and canonical-root checks during startup preparation.
- Mandatory native TUI shell confirmation independent of tool mode, without reusing RPC approval.
- Completion/error notifications that do not keep completed native commands pending.

The original feature-worktree validation documents retain their own historical counts.

## VSIX

At initial integration, `npm run package` produced `pi.vsix` with 163 files (approximately 2.74 MB).

- Inspection confirmed all packaged bridge, policy, control, and helper resources, host controllers, and bundled renderer and settings assets.
- The archive excluded source tests, fixture scripts, plans, skills, and `node_modules`.
- The documentation-only rebuild matched all 156 runtime, resource, and manifest files in the VSIX used by the passing packaged UI run.

The archive and temporary screenshots were not committed.

## Unverified and unsupported boundaries

**Not tested at initial integration:**

- Remote SSH/WSL/container behavior, Windows/macOS native UI, assistive technology, and real hot-exit backup cleanup.
- Real provider, device, or manual redirects, live authentication, external MCP servers, and actual GitHub upload.
- Real interactive Pi TUI behavior.
  Handler fixtures covered native TUI policy and actual Pi checks verified RPC contracts, not visual TUI interaction.

**Implementation limits at integration:**

- Arbitrary terminal components and themes stayed in Pi's terminal.
  No PTY/browser component protocol was added.
- Radius sharing, authoritative live MCP state, retry-enabled reads, general live scoped-model application, and verified setter disk durability were unavailable without public upstream contracts.
- Unknown execution, authentication, switching, and upload outcomes never triggered automatic replay.
  Cleanup did not establish that escaped or Windows descendants stopped.

## PR #77 review fixes

The later review found three P2 defects outside the initial fixtures.
Each was reproduced before the fix.

1. **Transfer paths:** An aliased `TMPDIR` made owned transfer paths fail canonical-file checks.
   Staging and the native UI and SDK fixtures now use canonical temporary directories.
   Export, import, share, and failed-export tests verified cleanup.
2. **Missing editor files:** An unrelated missing editor file blocked native Settings and MCP controls.
   The exception allows only confirmed missing non-target paths.
   Missing targets, dirty or version-changed buffers, retargeted or dangling aliases, and errors other than `ENOENT` still block access.
   Target-name variants also fail closed on Windows and macOS.
   Platform-name tests were simulations, not native platform checks.
3. **Image validation:** A valid 4 MiB image exhausted the regex stack.
   The validator now scans for invalid base64 characters without a repeated group.
   Decode/re-encode equality and byte limits did not change.
   Tests accepted canonical 4 MiB and 5 MiB images and rejected malformed, noncanonical, and oversized values.

**Linux review results:** Unchanged checks from initial integration were not repeated.

| Check | Result |
| --- | --- |
| `npm test` and package tests | Passed: 71 files, 648 tests passed, 3 platform-specific skips. |
| Pinned Biome check | Passed with no errors, 662 warnings and 24 informational diagnostics. |
| Rich-content browser suite | Passed, including the separate `Thinking` label change retained from `7bd93ca`. |
| Trusted native Extension Host, 1.106.0 and stable 1.142.0 | Passed. |
| Focused native transfer/auth dialogs, 1.106.0 and 1.142.0, with a symlinked `TMPDIR` | Passed; ordinary model prompts remained 0 → 0; no browser, auth or upload action ran. |
| Complete packaged native UI, 1.106.0, with a symlinked `TMPDIR` | Passed, including native settings, MCP metadata, transfer, shell, ownership recovery, editor dialogs and thinking history. |
| Actual Pi 1.3.0 public SDK check with a symlinked `TMPDIR` | Passed discovery, export, complete-tree import, unchanged source and command-context snapshot checks; no model or network call. |
| `npm run package`, contents, changed script syntax and `git diff --check` | Passed; development/test files remain outside the VSIX. |

Remote hosts, native Windows/macOS UI, live providers, real authorization, and external uploads remained unverified.
The [existing dependency advisories](#existing-dependency-advisories) did not change.

## Pi core naming alignment

The naming review compared terms with the installed Pi 1.3.0 public SDK, RPC, and authentication declarations and documentation.
[Pi terminology](pi-terminology.md) records the mapping and extension-only boundaries.

A literal inventory check found no changes to protected command IDs, configuration, markers, protocol values, or scopes across 27 changed code files.
The manifest, permission policy, and read-only policy files were unchanged.
Runtime strings in five host and helper modules matched the previous commit.

| Naming alignment check | Result |
| --- | --- |
| Test suite | Passed: 649 tests across 71 files, with 3 platform-specific skips. |
| Pinned Biome | Passed with no errors, 662 warnings, and 24 informational diagnostics. |
| Browser | Passed rich-content fixtures. |
| Native VS Code | Passed trusted host and complete UI checks on 1.106.0 and 1.142.0, and complete packaged UI checks on 1.106.0. |
| Settings labels | Native fixtures checked all four updated labels. |
| Actual Pi | Passed public SDK, shell, and control reference checks. |
| Package, syntax, and diff | Passed. |

These checks used no live provider, real authorization, or upload.
Remote and other-platform native UI checks did not run.

## Existing dependency advisories

At the time of these checks, `npm ci` and `npm audit` reported two pre-existing transitive development advisories:

1. Moderate `qs@6.15.3`, through `@vscode/vsce` / `typed-rest-client`.
2. Critical `shell-quote@1.10.0`, through `@changesets/cli` / `launch-editor`.

The VSIX did not ship these tooling dependencies as `node_modules`.
The feature change included no dependency update or automatic audit fix.
Passing build and package checks did not mean the dependency audit was clean.
