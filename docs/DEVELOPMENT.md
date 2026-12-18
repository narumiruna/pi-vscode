# Development and release

Run commands from the repository root.
See the [user guide](USER_GUIDE.md) for installation alternatives and the [overview](../README.md) for normal Marketplace installation.

## Install from source

Building from source requires Node.js 22.19 or newer, npm, and a POSIX shell available as `sh`.
On Windows, install Git for Windows and add its `sh` command to `PATH`.

```bash
npm ci
npm run install:extension
```

`npm run install:extension` packages and installs the VS Code extension, then removes the exact legacy global bridge filenames created by older releases.
It does not install a Pi extension under `${PI_CODING_AGENT_DIR:-~/.pi/agent}`.

Use `npm run install:vsix` to package and install without the legacy global bridge cleanup.
`npm ci` installs the locked dependencies, not the extension.
Bundled Pi needs no global Pi or Node.js command at runtime.

Run **Developer: Reload Window** after installation.
Use **More… → Open in Terminal** for an automatically bridged Pi session.
For an ordinary integrated terminal, see [Extension bridge](USER_GUIDE.md#extension-bridge).

## Development

```bash
npm ci
npm test
npm exec --yes --package=@biomejs/biome@2.5.13 -- biome check src resources
```

### Build and package

`npm run package` overwrites `pi.vsix`.
To check an existing archive without rebuilding it, run `npm run test:bundled-runtime`.

The background result tests simulate linked worktrees.
Passing these tests does not verify removal of a real linked worktree.

#### Build order

`npm run watch` watches only host TypeScript.
Rerun `npm run compile` after renderer or style changes.
Run compile-based commands sequentially.
Their shared generated assets can conflict when multiple builds run at the same time.

Keep `@types/vscode` aligned with the minimum VS Code version and `@vscode/test-electron` on 3.1.0 for Node.js 22 support.
The `package.json` overrides pin Pi's `minimatch` to 11.0.18 and `semver` to 7.8.6.
The separate `@vscode/vsce` override requires `minimatch` 11.0.18 or newer within major version 11.
Pi's prebuilt CLI embeds its own copies, so the extension starts `dist/cli.js` and excludes `dist/bundle` from the VSIX.
Recheck the overrides and CLI entry when updating Pi or `@vscode/vsce`.

### Listing screenshots

After compilation, capture the README images with the installed Playwright Chromium:

```bash
node scripts/capture-readme.mjs
```

This overwrites the two PNG assets in `resources/screenshots/`.
It does not start Pi, request a model, open a native diff, or apply an edit.
The screenshots show the sidebar renderer, not the complete VS Code workbench.
Review both images after changing the renderer or capture data.

### Browser checks

Install local Playwright Chromium before running browser checks:

```bash
npm exec -- playwright-core install chromium
npm run test:rich-content
npm run test:thinking-picker
npm run test:settings
```

Run `npm run test:rich-content` after renderer changes and `npm run test:thinking-picker` after thinking-picker changes.
None of these checks uses a live model.
On WSL, the test launchers pass `--ozone-platform=wayland`.
Check WSL before any other Chromium or VS Code launch and use that argument when applicable.

For the fixed status relocation, unit and browser checks passed, as did full Linux native UI suites on VS Code 1.106.0 and 1.142.0.
Real screen-reader, remote, and Windows/macOS UI checks were not rerun for this relocation; see [Composer behavior and validation](COMPOSER_UX.md) for evidence and coverage limits.

### Isolated Pi public-SDK check

After compilation, run `node scripts/test-isolated-sdk.mjs <configured-pi-executable>` to verify the packaged helper against an explicit Pi 1.3.0, 1.5.2, or 1.10.0 installation.
This offline check uses disposable directories and a fixture session.
It requires no authentication, model calls, or uploads.

### Bundled runtime validation

See [Pi 1.10.0 regression checks](BUNDLED_RUNTIME_VALIDATION.md#pi-1100-regression-checks) for current evidence and validation limits.
Earlier Pi 1.3.0 and 1.5.2 results are historical.
No live-provider or remote compatibility is verified by this update.

Do not infer platform compatibility from a Linux-built tree or asset presence.
Do not prune required runtime assets without testing the extracted archive.

Run the final gates sequentially after `npm ci`:

```bash
npm test
npm exec --yes --package=@biomejs/biome@2.5.13 -- biome check src resources
npm run test:settings
npm run package
npm run test:bundled-runtime
```

On macOS, the retained baseline uses `TMPDIR=/private/tmp npm test -- --maxWorkers=1` to avoid temporary-directory symlink rejection and concurrent-fixture timeouts.
The smoke check uses disposable stores and workspaces, without global Pi or Node.js lookup, provider requests, or model calls.
No extension installation or publication is part of these commands.

After compilation, use the dedicated real-runtime native runner on an authorized desktop test host:

```bash
node scripts/test-bundled-native.mjs 1.146.0
node scripts/test-bundled-native.mjs stable
node scripts/test-bundled-native.mjs 1.146.0 untrusted
node scripts/test-bundled-native.mjs stable untrusted
```

On headless Linux, prefix each native command with `xvfb-run -a`.
The runner preserves the GUI process's real HOME, uses disposable VS Code profiles and Pi stores, verifies the installed build's in-memory secret-storage bypass before launch, and disables built-in authentication and Copilot extensions.
Do not fabricate GUI HOME on macOS: an earlier probe triggered a login Keychain prompt and was stopped without a reset.
Stop on any Keychain or credential-store prompt; do not accept a reset or repair command.
Native results must identify actual VS Code, Electron, Node.js, OS and architecture versions.
Report these results separately from extracted-archive smoke, browser fixtures, remote hosts, and live-provider checks.

[Bundled runtime validation](BUNDLED_RUNTIME_VALIDATION.md) retains discovery, exact local evidence, pending release gates, and the external handoff.
Unresolved distribution/runtime requirements must be resolved before release, not silently waived.
No model request, login, live MCP service, installation into an existing profile, or publication is authorized by the offline checks.

### Sidebar concurrency validation

Dated quick-switch and editor-panel evidence does not validate concurrent Sidebar selection or the shared pool.

Prepare locked dependencies, local Chromium, and VS Code test artifacts before network-disabled fixture execution.
Use a disposable sandbox with isolated stores/profiles, no host credentials or home mounts, and only the required toolchain.
Record sandbox setup failures separately from test results; a missing prerequisite leaves the gate pending, not waived.
Compile-based commands share generated assets and must run sequentially.
After preparation, run:

```bash
npm run compile
npm test
npm exec --yes --package=@biomejs/biome@2.5.13 -- biome check src resources
npm run test:rich-content
npm run test:thinking-picker
npm run test:settings
xvfb-run -a npm run test:native -- 1.146.0
xvfb-run -a npm run test:native -- 1.146.0 untrusted
xvfb-run -a npm run test:native-ui -- 1.146.0
xvfb-run -a npm run test:native -- stable
xvfb-run -a npm run test:native -- stable untrusted
xvfb-run -a npm run test:native-ui -- stable
```

Resolve and record the actual stable version and native Electron/Node.js/OS/architecture versions.
On a desktop Linux host, omit `xvfb-run -a` only when an available display is intended.
Check the WSL launch argument described under [Browser checks](#browser-checks); local Linux under WSL is not Remote WSL validation.
The focused native `session-switch` selector is available for iteration, not a substitute for final full native UI runs.
No runtime artifact or distribution change is required for this feature; packaging is not part of this validation unless separate asset inspection becomes necessary.
Do not install into an existing profile, authenticate, call a live provider, or publish a package to validate these scenarios.

#### Manual and native scenarios

Use deterministic Pi fixture responses and disposable profiles for the following checks.
Use the verification table below to distinguish automated coverage from the remaining platform and human review.

1. **Two ordinary Sidebar requests.**
   Start A, select an already live B through Sessions, submit in B, and return to A while both run.
   Repeat through View all, native Switch Session, and Previous/Next.
   Verify independent streams, equal-text queued instructions with different attachment snapshots, drafts, model/thinking choices, history windows, and Stop.
   Stop A and verify B continues; selection must not send RPC `switch_session` or abort to A.
2. **Open saved or new work during A.**
   While A runs, open a previously unloaded saved B, then create C from New Session and the Sessions composer.
   Repeat Resume Session and local `/new`/`/resume` without attachments/prepared actions.
   Verify no opening confirmation appears and each session has a separate writer and retains its own composer.
   Cancel the Resume picker and verify the selection and draft are unchanged.
   Exercise editor-owned file reveal, shared capacity with editor panels, cancelled Close Session, verified cleanup, and retained writer/slot/root quarantine on uncertain cleanup.
3. **Authoritative Sessions activity.**
   Observe Running through startup/tools/retry/compaction/queue settlement, Waiting for input during source-labelled input/approval, and Completed/Failed/Stopped after their distinct outcomes.
   Select B while A waits and respond to A's dialog; verify the reply and Stop remain A-bound, including equal request IDs in B.
   Keep connection/delivery/cleanup warnings separate from activity and do not infer Completed from saved history.
4. **Unread settled results.**
   Let hidden A settle while B or Sessions is displayed; verify A has an accessible unread marker.
   Select A with earlier history or paused following and verify it stays unread.
   Render its exact result in visible latest-following detail and verify acknowledgement.
   Race a newer result against an older acknowledgement, hide/re-resolve the Sidebar, and test stale/cross-session acknowledgements without clearing the newer result.
5. **Primary-only boundaries and lifecycle.**
   Verify **Primary** remains the service-owner label as selection changes.
   Select an auxiliary entry and exercise ordinary controls; confirm its privileged actions are omitted or rejected and global editor/review/repair/settings/authentication routes still target Primary.
   Check terminal environment/handoff/recovery, restart, annotations, primary restore/cache keys, and public bridge broadcast without focus-based retargeting.
   Verify actual RPC session/resource mutations, direct shell, Apply/import/restore, and background gates remain exclusive while display selection remains available.
   Test canonical aliases/duplicate writers, changed headers/workspaces/trust/policy, checkpoint overlap, keyboard/focus, narrow themes, CSP, and unexpected network requests.
   Reload without auxiliary restart, queue replay, durable status/unread, or additional persistent transcript keys; retain existing consent and aggregate draft-store limits.

#### Current verification

Validation on 2026-11-17 used network-disabled `bwrap` copies, isolated stores/profiles, Node.js 26.8.2, and a private Wayland compositor with a virtual input seat.
See [the feature matrix](FEATURE_MATRIX.md#concurrent-sidebar-sessions) for exact scenario evidence and retained external handoff.
Native fixtures wait for completed file-watcher reloads and current picker transitions, without replaying writes or weakening production guards.
In this run, the concurrency fixture followed the exact prompt and history checks to avoid changing their inputs.

| Gate | Result |
| --- | --- |
| Compile and full unit suite | Passed: 114 files, 1,940 tests passed, three existing skips. |
| Documented Biome 2.5.13 check | Passed with warnings/information; no errors. |
| Full rich-content, thinking-picker, and settings browser suites | Passed, including single-document concurrency, editor compatibility, and 864 thinking-picker layout cases. |
| Minimum VS Code 1.146.0 trusted/untrusted Extension Host and full UI | Passed with deterministic fixtures. |
| Resolved current stable trusted/untrusted Extension Host and full UI | Passed; independently verified stable 1.146.0, commit `69047191fc427f2f92828279aae1d90d8eeda7ab`; network-disabled launchers used the matching cached artifact. |

macOS/Windows native cleanup and shortcuts, actual Remote SSH/WSL/container targets, real assistive-technology announcements, and live providers need separate evidence.
Do not infer those results from Linux/WSL, DOM, or earlier editor-panel checks.

### Session quick switch validation

This section records historical validation before the Pi 1.5.2 and VS Code 1.146.0 update, not reruns with the new dependencies.
Local validation on 2026-10-22 used Node.js 26.8.2 and a Linux x64 Extension Host under a WSL2 kernel.
These local Linux runs do not verify VS Code Remote WSL.

| Check | Result |
| --- | --- |
| `npm test` | 101 files passed; 1,585 tests passed and 3 skipped. |
| Documented Biome 2.5.13 check | Passed with warnings and informational diagnostics; no errors. |
| `xvfb-run -a npm run test:native -- 1.140.0` and `stable` | Passed; stable resolved to 1.143.0. |
| The same Extension Host commands with `untrusted` | Passed; all three navigation handlers reject Restricted Mode before process launch. |
| `xvfb-run -a npm run test:native-ui -- 1.140.0` and `stable` | Full suites passed, including session search, authoritative history, three-session cycling, editor/composer chords, terminal/Quick Pick exclusion, and changed-workspace rejection. |
| `npm run test:rich-content` | Passed, including clipboard success/failure IPC and lifecycle assertions. |
| `npm run package` | Passed full tests and extracted bundled-runtime smoke; ZIP inspection confirmed all three commands and guarded shifted chords. |

See [Sidebar concurrency validation](#sidebar-concurrency-validation) for current results and limits.
Generated native default-keybinding JSON confirmed no Linux built-in conflicts for the shifted chords.
Static checks of VS Code 1.140.0 and 1.143.0 bundles found conflicts with the original unshifted Git and macOS editor-group chords; the final chords avoid these known conflicts.

Full-suite validation corrected stale fixture expectations without changing production rendering or native settings behavior.
The dirty-native-settings picker timeout was reproduced from unmodified `origin/main` at `1affb5a`; the fixture now checks rejection before scope selection and verifies retained editor text through an explicit save.
Clipboard assertions now read the actual VS Code host clipboard instead of replacing the unused browser API; deterministic failure coverage remains in unit and browser tests.
Composer navigation consumes prior fixture output before testing blocker-only changes, and message-heading assertions include the existing Tool role.
An initial 1.143.0 run timed out while reopening the existing More picker; two later full runs passed without a code change for that timeout.

Windows/macOS maintainers need a disposable native VS Code profile and the fixture build to verify OS-level shortcut dispatch and platform-specific conflicts.
Expected behavior is the same searchable selection and stable cycling without capturing terminal input or another Quick Pick.
Remote-host maintainers need an existing authorized Remote SSH, WSL, or container environment to verify session discovery on that host and canonical workspace rejection.
Windows/macOS dispatch, remote deployment, and live-provider behavior remain unverified by this change.
Do not claim those paths are verified until their results are recorded; the local agent checks do not establish release readiness or subjective usability acceptance.
No live-provider request, login, upload, user-profile installation, release, or publication was part of these checks.

### Native VS Code checks

| Command | Purpose |
| --- | --- |
| `npm run test:native -- 1.146.0` | Isolated Extension Host assertions against the minimum supported VS Code version. |
| `xvfb-run -a npm run test:native-ui -- 1.146.0` | Linux workbench UI checks with fixture Pi responses. |

On headless Linux, also prefix `test:native` with `xvfb-run -a`.
Replace `1.146.0` with `stable` to check the current VS Code release.

1. Append `untrusted` to the `test:native` command for Restricted Mode.
2. Append `alias` to the `test:native-ui` command to test a workspace opened through a directory symlink.
3. Append `packaged` to the `test:native-ui` command to install and test the local `pi.vsix`.

Focused Linux x64 native UI checks passed on VS Code 1.140.0 and 1.143.0 for the ordered **Extension Settings** and **Pi Configuration** overflow entries, keyboard opening/Escape, both destinations, and the renamed panel cross-link.
Both commands declare gear icons, but the tested native overflow menus render text labels without icons.

Append `settings` to `test:native-ui` for focused native Settings and Pi Configuration UI checks.
This mode supports Linux and macOS with disposable profiles, native configuration controls, and fixture-only file edits.
On macOS, run `TMPDIR=/private/tmp npm run test:native-ui -- 1.146.0 settings` and repeat with `stable`.
Actual remote-user targets and native virtual workspaces are not covered by this local mode.
The other native UI modes remain Linux-only.

Append `transfer` to `test:native-ui` for native export/import/sharing/authentication dialogs only.
These fixtures use fake credentials, cancel browser/upload approval, and never contact a provider or GitHub.

Append `annotations` to `test:native-ui` to check the production editor-annotation workflow in isolation.
The loopback requests originate in the fixture foreground Pi process; registered-tool execution is checked separately in unit tests.
Native panel opening and layout or visible-range/scroll changes are permitted, not failures of the revised contract.

Append `annotation-prototype` to `test:native-ui` for the separate test-only native-thread fixture.
Its earlier no-navigation gate failed when VS Code opened the Comments panel; that requirement is now relaxed by explicit user authorization.
A prototype result does not validate production authorization or lifecycle handling.
The initial-state production fixture passed on Linux x64 with VS Code 1.140.0 and 1.143.0.
Earlier separate prototype results cover initially expanded threads; that fixture was not rerun for this setting change.
Source tabs, selections, buffers, files and editor focus remain checked; explicit tab/selection/focus/reveal/scroll operations and settings overrides remain prohibited.
Use [Native annotation thread validation](ANNOTATION_THREAD_FEASIBILITY.md) for commands, historical failures and remaining platform/accessibility checks.
Report browser, native, remote, platform and live-provider results separately.

Append `selection` to `test:native-ui` to check **Ask About Selection** before the sidebar has opened.

Append `editor` to `test:native-ui` for the isolated multiline-editor and timed-confirmation fixtures only.

Native checks download a VS Code test build into the system temporary cache and use disposable profiles and workspaces.
UI checks use a deterministic Pi RPC fixture; Playwright connects only to the disposable profile's loopback debugging endpoint.
These checks do not use a live model, your VS Code profile, or your workspace.

### Checkpoint capture validation

From the repository root, compare foreground checkpoint capture with the original implementation:

```bash
npm run compile
node scripts/benchmark-checkpoint-capture.cjs 49a7f26
```

The timings measure Node.js behavior, not native UI latency.
Run this benchmark separately from compilation and other system-intensive checks.
For packaged worker validation, run `npm run package`, inspect `extension/out/checkpointWorker.js` in `pi.vsix`, and run the [native UI suite](#native-vs-code-checks) with the `packaged` selector in a disposable profile.

### Settlement, file completion, and streamed rendering validation

Run each timing fixture separately from compilation and other intensive checks:

```bash
npm run compile
node scripts/benchmark-checkpoint-settlement.cjs 5fef13b
node scripts/benchmark-rich-content.mjs out
xvfb-run -a node scripts/test-native-ui.mjs 1.146.0 completion
```

For the packaged UI check, also inspect `extension/out/rich-content/mermaid.js` and the bundled renderer licence files in `pi.vsix`.

### Operation diagnostics validation

Append `output-diagnostics` to `test:native-ui` for the isolated **Show Output** fixture.
This selector uses a source development profile, not an installed VSIX.

Historical checks on Linux x64 with Node.js 26.8.2 on 2026-10-21, before this dependency update, ran sequentially:

| Check | Result |
| --- | --- |
| `npm test` | 92 files passed; 1,391 tests passed, 3 Windows-only tests skipped on Linux; see [Unit coverage](#unit-coverage). |
| `npm exec --yes --package=@biomejs/biome@2.5.13 -- biome check src resources` | Passed with no errors; 875 warnings and 24 informational diagnostics. |
| `npm run test:rich-content` | Passed with local Playwright Chromium, including Show Output keyboard/focus and retained-notice fixtures. |
| `xvfb-run -a npm run test:native -- 1.140.0` | Passed, VS Code 1.140.0. |
| `xvfb-run -a npm run test:native -- stable` | Passed, resolved VS Code 1.143.0. |
| `xvfb-run -a npm run test:native-ui -- 1.140.0 output-diagnostics` | Passed, VS Code 1.140.0. |
| `xvfb-run -a npm run test:native-ui -- stable output-diagnostics` | Passed, resolved VS Code 1.143.0. |

#### Unit coverage

The recorded `npm test` run includes logging, activation, privacy, notices, deletion/recovery and runtime/RPC regressions.

Initial checks found outdated constructor/action fixtures and a narrow-panel tab selector; these were corrected before the passing runs.
Diff review also found missing history-generation correlation and a late settlement-refresh rejection that could warn a replacement client.
History now captures its originating generation, RPC commands use the active request ID when applicable, runtime request diagnostics receive the Sidebar retry contract, and stale refresh failures are discarded with Debug metadata for the old client.
Regression tests and all required checks passed after these fixes.
Native Output checks use the active **Pi - Output** document and channel selector because narrow panels can collapse the Output tab into **Additional Views**.
No package publication, extension installation or live-provider validation was performed.

Release-maintainer handoff: Windows/macOS and Remote SSH/WSL/container routing, log levels and focus behavior remain unverified.
In each environment, use an isolated profile and offline failure to confirm that the Pi channel belongs to the workspace Extension Host, logging does not reveal Output or change focus, and explicit Show Output selects Pi while the Sidebar warning remains visible.
Do not infer these results from the Linux checks or claim cross-platform/remote validation before those checks pass.
No live-provider check is needed for these deterministic diagnostics.

### Remote draft storage check

After compilation, supply a VS Code Server **web** build and local Playwright Chromium:

```bash
npm run test:remote-drafts -- /path/to/vscode-server-web/bin/code-server
```

The runner uses a loopback-only, token-authenticated server, a remote Node Extension Host, and a disposable Chromium profile.
It uses a synthetic Pi executable with no model calls.
It accepts the supplied server build's license terms through `--accept-server-license-terms`; supply only a build whose terms you accept.
Test homes, profiles, tokens, processes, and files are isolated and removed.
This checks the web-remote topology, not Remote SSH, WSL, containers, or a cross-machine network.

### Real screen-reader check

On Linux x64, supply an extracted compatible Orca dependency prefix, system Python GI, `uv`, `dbus-run-session`, Xvfb, system AT-SPI services, and `xdotool` from that prefix.
Compile the prefix's schemas first with `glib-compile-schemas /path/to/orca-prefix/usr/share/glib-2.0/schemas`:

```bash
npm run test:screen-reader -- /path/to/orca-prefix 1.146.0
npm run test:screen-reader -- /path/to/orca-prefix stable
```

Run screen-reader checks sequentially; Orca does not support concurrent copies in this environment.
The runner starts real Orca with a private display, D-Bus session, home, and VS Code profile.
It checks structural heading navigation and file-hint announcements through actual Orca-generated speech text.
It does not replace speech/navigation functions or use an accessibility-tree snapshot as screen-reader evidence.
Speech Dispatcher, audible output, and human usability are not tested.
Bounded synthetic diagnostic evidence is retained under the printed temporary path.
No live model or file attachment capture is required.

### Bridge lifecycle public contract check

Run this historical reference check with an explicit Pi 1.3.0 CLI path:

```bash
node scripts/test-bridge-lifecycle-reference.mjs /path/to/pi-coding-agent/dist/cli.js
```

Use this offline check to test bridge lifecycle transitions without credentials or model calls.
This is a Pi RPC check, not a native VS Code UI or macOS validation.

### Direct-shell public contract check

After compiling, run this historical reference check with an explicit Pi 1.3.0 CLI path:

```bash
node scripts/test-shell-contract.mjs /path/to/pi-coding-agent/dist/cli.js
```

This check uses disposable HOME/config directories, offline mode, no MCP servers, no credentials, and no model calls.
It is a separate explicit-installation reference check; the default runtime is the pinned bundled production dependency.

The integrated Linux results, exact checked versions, packaging evidence, and unverified platform/provider limits are in [Native parity validation](NATIVE_PARITY_VALIDATION.md).
These are historical records; earlier tool/shell approval results do not describe the current permission behavior.

### Local installation and debugging

These commands run local processes or change the installed extension; they are not isolated checks:

- `npm run dev` rebuilds and installs the extension, removes legacy bridge files, then opens the current directory in a new VS Code window.
- `npm run dev:pi` starts Pi with `resources/pi-bridge.ts` in the current terminal.

## Release

1. Add a repository Actions secret named `PAT_TOKEN`.
   Use a fine-grained personal access token with **Contents: Read and write** and **Pull requests: Read and write** access to this repository.
2. Create a [Trusted Publishing policy][marketplace-trusted-publishing] for publisher `narumi` in [Visual Studio Marketplace](https://marketplace.visualstudio.com/manage).
   - **Policy name:** `Pi release`
   - **Repository owner:** `narumiruna`
   - **Repository:** `pi-vscode`
   - **Workflow:** `publish.yml`
   - **Environment:** Leave blank because the publishing job does not use a GitHub environment.
3. For each release-worthy pull request, run `npm run changeset` and commit the generated `.changeset/*.md` file.
4. Merge the pull request into `main`.
   The [Publish workflow](../.github/workflows/publish.yml) creates or updates a Version PR when pending changesets exist.
5. Review and merge the Version PR to publish the release.

Before upload or publication, verify the bundled runtime in the extracted release VSIX.
Review [bundled runtime release gates](BUNDLED_RUNTIME_VALIDATION.md#release-gates-and-external-handoff), target coverage, dependency/license findings, archive size, and runtime update ownership before release.
The Marketplace job uses GitHub Actions OIDC, not `VSCE_PAT`.

If Marketplace publication fails, the GitHub release remains available.
If the original workflow already uses OIDC, use **Re-run failed jobs** to retry `publish` after correcting the policy, while the VSIX artifact is still available in that run.
[A re-run uses the original workflow revision][github-rerun], so it cannot apply later workflow changes.
If the original workflow still used a PAT, you can upload the verified `pi.vsix` from the existing GitHub release to the extension's Marketplace listing without creating another release.

[marketplace-trusted-publishing]: https://code.visualstudio.com/api/working-with-extensions/publishing-extension#publish-with-github-actions-and-trusted-publishing
[github-rerun]: https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs
