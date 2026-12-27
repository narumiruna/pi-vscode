# Development and release

Run commands from the repository root.
Use Node.js 22.19 or newer, npm, and a POSIX shell available as `sh`.
On Windows, install Git for Windows and add its `sh` command to `PATH`.

| Task | Instructions |
| --- | --- |
| Build or check a change without installing | [Development](#development) · [Build and package](#build-and-package) · [Browser checks](#browser-checks) · [Native VS Code checks](#native-vs-code-checks) |
| Test a workflow | [Sidebar concurrency](#sidebar-concurrency-validation) · [Checkpoints](#checkpoint-capture-validation) · [File completion and rendering](#settlement-file-completion-and-streamed-rendering-validation) · [Diagnostics](#operation-diagnostics-validation) |
| Check compatibility | [Bundled runtime](#bundled-runtime-validation) · [Pi SDK](#isolated-pi-public-sdk-check) · [Remote drafts](#remote-draft-storage-check) · [Screen reader](#real-screen-reader-check) |
| Install or publish | [Install from source](#install-from-source) · [Local debugging](#local-installation-and-debugging) · [Release](#release) |

For regular use, follow the [Marketplace instructions](../README.md#install) or [installation alternatives](user-guide.md#installation-alternatives).

## Development

Install the locked dependencies, run the tests, and check formatting and lint rules.
These steps do not install the extension.
Run build and test commands one at a time because they share generated assets.

```bash
npm ci
npm test
npm exec --yes --package=@biomejs/biome@2.5.13 -- biome check src resources
```

The [module tests](../src/test/moduleBoundaries.test.ts) check cross-module imports with the Node16 resolver and load the compiled extension with a mock VS Code API.
After moving a module, check browser fixtures, native coordinators and archived worker paths separately.
The background result tests simulate linked worktrees.
They do not verify removal of a real linked worktree.

### Build and package

#### Build order

- Run `npm run compile` to check host and browser TypeScript and build the bundled renderer assets.
- `npm run watch` watches only host TypeScript.
  Rerun `npm run compile` after renderer or style changes.
- `npm run package` runs the full test suite and **overwrites `pi.vsix`**.
- `npm run test:bundled-runtime` checks an existing archive without rebuilding it.
  The smoke test starts the archived checkpoint worker and verifies a before-image and the settled change.

To keep an existing `pi.vsix`, first run `npm test`, then use a fresh output path:

```bash
artifact="$(mktemp -d)/pi.vsix"
npm exec -- vsce package --out "$artifact"
node scripts/test-bundled-runtime.mjs "$artifact"
```

#### Dependency versions

Keep `@types/vscode` aligned with the minimum VS Code version and `@vscode/test-electron` on 3.1.0 for Node.js 22 support.
The `package.json` overrides pin Pi's `minimatch` to 11.0.18 and `semver` to 7.8.6.
The separate `@vscode/vsce` override requires `minimatch` 11.0.18 or newer within major version 11.
Pi's prebuilt CLI embeds its own copies, so the extension starts `dist/cli.js` and excludes `dist/bundle` from the VSIX.
Recheck the overrides and CLI entry when updating Pi or `@vscode/vsce`.

### Listing screenshots

Compile the extension and [install Playwright Chromium](#browser-checks) before capturing the README images:

```bash
node scripts/capture-readme.mjs
```

This overwrites the two PNG assets in `resources/screenshots/`.
It does not start Pi, request a model, open a native diff, or apply an edit.
The screenshots show the sidebar renderer, not the complete VS Code workbench.
Review both images after changing the renderer or capture data.

### Browser checks

Install local Playwright Chromium before running browser checks.
On WSL, the test launchers pass `--ozone-platform=wayland`.
Check WSL before any other Chromium or VS Code launch and use that argument when applicable.

```bash
npm exec -- playwright-core install chromium
npm run test:rich-content
npm run test:thinking-picker
npm run test:settings
```

Run `npm run test:rich-content` after renderer changes and `npm run test:thinking-picker` after thinking-picker changes.
None of these checks uses a live model.

**Earlier results:** The fixed status relocation passed unit and browser checks and full Linux native UI suites on VS Code 1.106.0 and 1.142.0.
Real screen-reader, remote, and Windows/macOS UI checks were not rerun for this relocation; see [Composer behavior and validation](composer-ux.md) for evidence and coverage limits.

### Native VS Code checks

Native checks download a VS Code test build into the system temporary cache and use disposable profiles and workspaces.
UI checks use a deterministic Pi RPC fixture.
Playwright connects only to the disposable profile's loopback debugging endpoint.
These checks do not use a live model, your VS Code profile, or your workspace.
Report browser, native, remote, platform, and live-provider results separately.

| Command | Purpose |
| --- | --- |
| `npm run test:native -- 1.146.0` | Isolated Extension Host assertions against the minimum supported VS Code version. |
| `xvfb-run -a npm run test:native-ui -- 1.146.0` | Linux workbench UI checks with fixture Pi responses. |

On headless Linux, also prefix `test:native` with `xvfb-run -a`.
Replace `1.146.0` with `stable` to check the current VS Code release.
Append `untrusted` to `test:native` for Restricted Mode.

#### Native UI selectors

Append a selector after the VS Code version in the `test:native-ui` command.
The `annotations` and `output-diagnostics` fixtures select the initial conversation if **Open Sessions** displays the launcher.
The launcher has a separate composer and does not show the foreground client's connection state.
Only `settings` supports both Linux and macOS.
The other native UI modes are Linux-only.

| Selector | What it checks |
| --- | --- |
| `alias` | A workspace opened through a directory symlink |
| `packaged` | Installation and testing of the local `pi.vsix` in a disposable profile |
| `settings` | Native Settings and Pi Configuration with fixture-only file edits |
| `transfer` | Export, import, sharing, and authentication dialogs with fake credentials and cancelled browser and upload approvals, without contacting a provider or GitHub |
| `annotations` | The production editor-annotation workflow in isolation |
| `annotation-prototype` | A test-only native comment thread, not production authorization or lifecycle handling |
| `selection` | **Ask About Selection** before the Sidebar opens, then **Ask Pi**, **Send** and **Explain Selection** in a second conversation |
| `editor` | Multiline editor and timed confirmation fixtures |
| `session-switch` | [Session switching](#sidebar-concurrency-validation) during development, not a substitute for the full UI suite |
| `output-diagnostics` | [Show Output](#operation-diagnostics-validation) in a source development profile |

**Settings:** On macOS, run `TMPDIR=/private/tmp npm run test:native-ui -- 1.146.0 settings` and repeat with `stable`.
This local mode does not cover remote-user targets or native virtual workspaces.
Earlier Linux x64 checks on VS Code 1.140.0 and 1.143.0 verified the order of **Extension Settings** and **Pi Configuration** in the overflow menu.
They also covered keyboard opening and Escape, both destinations, and the renamed panel cross-link.
Both commands declare gear icons, but the tested native overflow menus render text labels without icons.

**Annotations:** The foreground Pi fixture sends loopback requests.
Unit tests check registered-tool execution separately.
The prototype failed the earlier no-navigation check when VS Code opened the Comments panel.
With explicit user authorization, the revised check permits the panel to open and the layout, visible range, or scroll position to change.
It still checks source tabs, selections, buffers, files, and editor focus.
Explicit tab, selection, focus, reveal, or scroll operations and settings overrides remain prohibited.

The initial-state production fixture passed on Linux x64 with VS Code 1.140.0 and 1.143.0.
Earlier prototype checks covered initially expanded threads, but the prototype was not rerun for this setting change.
See [Native annotation thread validation](annotation-thread-feasibility.md) for commands, historical failures, and remaining platform and accessibility checks.

### Isolated Pi public-SDK check

After compilation, run `node scripts/test-isolated-sdk.mjs <configured-pi-executable>` to verify the packaged helper against an explicit Pi 1.3.0, 1.5.2, or 1.10.0 installation.
This offline check uses disposable directories and a fixture session.
It requires no authentication, model calls, or uploads.

### Bundled runtime validation

Use [Pi 1.10.0 regression checks](bundled-runtime-validation.md#pi-1100-regression-checks) for current evidence.
The Pi 1.3.0 and 1.5.2 results are historical.
These checks do not establish remote or live-provider compatibility.

Do not infer platform compatibility from a Linux build or the presence of assets.
Do not prune required runtime assets without testing the extracted archive.
Offline checks do not authorize model requests, logins, live MCP services, installation into existing profiles, or publication.

#### Check the extracted archive

After `npm ci`, run these commands in order:

```bash
npm test
npm exec --yes --package=@biomejs/biome@2.5.13 -- biome check src resources
npm run test:settings
npm run package
npm run test:bundled-runtime
```

The recorded macOS run used `TMPDIR=/private/tmp npm test -- --maxWorkers=1` to avoid temporary-directory symlink rejection and concurrent-fixture timeouts.
The smoke check uses disposable stores and workspaces.
It does not look up global Pi or Node.js commands, contact providers, or call a model.
The commands above do not install or publish the extension.

#### Check the bundled runtime in VS Code

Use the native runner only on an authorized desktop test host after compilation.
On headless Linux, prefix each command with `xvfb-run -a`.

**Stop if a Keychain or credential-store prompt appears.**
Do not accept a reset or repair.
Keep the real GUI `HOME` on macOS.
An earlier probe with a substitute home triggered a login Keychain prompt and stopped without a reset.

```bash
node scripts/test-bundled-native.mjs 1.146.0
node scripts/test-bundled-native.mjs stable
node scripts/test-bundled-native.mjs 1.146.0 untrusted
node scripts/test-bundled-native.mjs stable untrusted
```

The runner preserves the GUI process's real HOME and uses disposable VS Code profiles and Pi stores.
Before launch, it verifies the installed build's in-memory secret-storage bypass and disables built-in authentication and Copilot extensions.

Record the actual VS Code, Electron, Node.js, OS, and architecture versions.
Report native results separately from extracted-archive smoke checks, browser fixtures, remote hosts, and live providers.
Resolve outstanding distribution and runtime requirements before release.
See [Bundled runtime validation](bundled-runtime-validation.md) for discovery, local results, and remaining release checks.

### Sidebar concurrency validation

Earlier quick-switch and editor-panel checks do not cover concurrent Sidebar selection or the shared session pool.

1. Prepare locked dependencies, local Chromium, and VS Code test artifacts before disabling network access.
2. Use a disposable sandbox with isolated stores and profiles, no host credentials or home mounts, and only the required toolchain.
   Report setup failures separately from test results.
   A missing prerequisite leaves the check pending.
3. Disable network access for fixture runs.
   Run the following commands sequentially because they share generated assets.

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

Record the resolved stable version and the actual Electron, Node.js, OS, and architecture versions.
On Linux, omit `xvfb-run -a` only if you intend to use an available desktop display.
See [Browser checks](#browser-checks) for the WSL launch argument.
Local Linux under WSL does not validate Remote WSL.

Use `session-switch` for focused checks, then run the full native UI suites.
Sidebar concurrency requires no runtime or distribution changes.
Package only if you need to inspect assets separately.
Do not install into an existing profile, authenticate, call a live provider, or publish a package for these scenarios.

#### Manual and native scenarios

Use deterministic Pi fixtures and disposable profiles.
A, B, and C are separate conversations.
Compare the results with [Current verification](#current-verification) to identify checks that still require another platform or a human reviewer.

1. **Run two Sidebar requests.**
   Start a request in A, select a live B through **Sessions**, submit in B, and return to A while both run.
   Repeat through **View all**, native **Switch Session**, and **Previous/Next**.
   Check that streams, drafts, model and thinking choices, history windows, and **Stop** remain independent.
   Queue identical text with different attachment snapshots and verify that each session keeps its own attachments.
   Selection must not send an RPC `switch_session` or abort to A.
   Stop A and verify that B continues.
2. **Open a saved or new session while A runs.**
   Open a saved B that is not already loaded, then create C from **New Session** and from the Sessions composer.
   Repeat with **Resume Session** and local `/new` and `/resume`, without attachments or prepared actions.
   Check that no opening confirmation appears and each session keeps its own writer and composer.
   Cancel the Resume picker and verify that the selection and draft do not change.
   Test revealing editor-owned files, sharing capacity with editor panels, cancelling **Close Session**, and completing verified cleanup.
   If cleanup is uncertain, check that the writer, slot, and root stay blocked.
3. **Check activity and input routing.**
   Expect **Running** through startup, tools, retry, compaction, and queue settlement.
   Expect **Waiting for input** during a source-labelled input or approval dialog.
   Select B while A waits, then answer A's dialog.
   Check that the reply and **Stop** still target A, even if B has the same request ID.
   Verify **Completed**, **Failed**, and **Stopped** for their respective outcomes.
   Do not infer completion from saved history or combine activity with connection, delivery, or cleanup warnings.
4. **Check unread results.**
   Let A finish while B or **Sessions** is visible.
   Verify an accessible unread marker on A.
   Open A with earlier history or paused following and check that the marker remains.
   Verify acknowledgement only when the visible conversation follows the latest output and renders the exact result.
   Deliver a newer result while an older acknowledgement is pending, then hide and reopen the Sidebar so its view resolves again.
   Stale acknowledgements and acknowledgements from other sessions must not clear the new marker.
5. **Check selection and reload.**
   Select B, switch to a source file, and run **Ask Pi**.
   Verify that only B receives the attachment, with no prompt or draft replacement.
   Repeat with an editor session and check review, repair, restart, annotations, transfer and bridge broadcasts after focus changes.
   Check that terminal recovery follows the original handoff, and that changing the selected session does not change the terminal environment.
   Close the first and last Sidebar conversations and verify that the next command can start a new one.
   Keep session and resource mutations over RPC, direct shell, Apply, import, restore, and background operations exclusive while allowing display selection.
   Test canonical aliases, duplicate writers, changed headers, workspace, trust and policy changes, checkpoint overlap, keyboard focus, narrow themes, CSP, and unexpected network requests.
   Reload and verify that only the last selected saved Sidebar conversation resumes, queues do not replay, and status and unread markers do not persist.
   Verify that no new persistent transcript keys appear and that consent and aggregate draft limits still apply.

#### Current verification

The 2026-11-17 run used network-disabled `bwrap` copies, isolated stores and profiles, Node.js 26.8.2, and a private Wayland compositor with a virtual input seat.
Native fixtures wait for file-watcher reloads and picker transitions without replaying writes or weakening production checks.
The concurrency fixture ran after the exact prompt and history checks to avoid changing their inputs.
See [the feature matrix](feature-matrix.md#concurrent-sidebar-sessions) for scenario results and remaining checks.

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

**Historical results, 2026-10-22.**
These checks predate the Pi 1.5.2 and VS Code 1.146.0 update and were not rerun with the new dependencies.
They used Node.js 26.8.2 and a Linux x64 Extension Host under a WSL2 kernel, not VS Code Remote WSL.
See [Sidebar concurrency validation](#sidebar-concurrency-validation) for current results and limits.

| Check | Result |
| --- | --- |
| `npm test` | 101 files passed; 1,585 tests passed and 3 skipped. |
| Documented Biome 2.5.13 check | Passed with warnings and informational diagnostics; no errors. |
| `xvfb-run -a npm run test:native -- 1.140.0` and `stable` | Passed; stable resolved to 1.143.0. |
| The same Extension Host commands with `untrusted` | Passed; all three navigation handlers reject Restricted Mode before process launch. |
| `xvfb-run -a npm run test:native-ui -- 1.140.0` and `stable` | Full suites passed, including session search, authoritative history, three-session cycling, editor/composer chords, terminal/Quick Pick exclusion, and changed-workspace rejection. |
| `npm run test:rich-content` | Passed, including clipboard success/failure IPC and lifecycle assertions. |
| `npm run package` | Passed full tests and extracted bundled-runtime smoke; ZIP inspection confirmed all three commands and guarded shifted chords. |

#### Shortcut and fixture findings

Generated native default-keybinding JSON showed no Linux built-in conflicts for the shifted chords.
The original unshifted chords conflicted with Git and macOS editor-group shortcuts in static checks of VS Code 1.140.0 and 1.143.0.
The final chords avoid those known conflicts.

Full-suite checks identified stale fixture expectations.
The fixes did not change production rendering or native settings behavior.

- The dirty-native-settings picker timed out on unmodified `origin/main` at `1affb5a`.
  The fixture now checks rejection before scope selection and verifies retained editor text through an explicit save.
- Clipboard assertions now read the VS Code host clipboard instead of replacing the unused browser API.
  Unit and browser tests still cover deterministic failure.
- Composer navigation consumes prior fixture output before testing blocker-only changes.
  Message-heading assertions include the existing Tool role.
- The first 1.143.0 run timed out while reopening the **More** picker.
  Two later full runs passed without a code change for that timeout.

#### Remaining quick-switch checks

- **Windows and macOS:** Use a disposable native VS Code profile and the fixture build to check OS-level shortcut dispatch and platform-specific conflicts.
  Verify searchable selection and stable cycling without capturing terminal input or another Quick Pick.
- **Remote SSH, WSL, and containers:** Use an authorized environment to verify session discovery on the remote host and rejection of mismatched canonical workspaces.

These paths and live-provider behavior remain unverified.
The local checks do not establish release readiness or human usability.
They involved no live-provider request, login, upload, user-profile installation, release, or publication.

### Checkpoint capture validation

From the repository root, compare foreground checkpoint capture with the original implementation:

```bash
npm run compile
node scripts/benchmark-checkpoint-capture.cjs 49a7f26
```

The timings measure Node.js behavior, not native UI latency.
Run this benchmark separately from compilation and other system-intensive checks.
To check the packaged worker:

1. Run `npm run package`.
   The offline smoke test verifies capture, settlement and shutdown with the worker extracted from `pi.vsix`.
2. Inspect `extension/out/workspace/checkpoints/checkpointWorker.js` in `pi.vsix`.
   The archive must not contain root-level checkpoint modules under `extension/out/`.
3. Run the [native UI suite](#native-vs-code-checks) with the `packaged` selector in a disposable profile.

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

**Historical results, 2026-10-21.**
The following checks ran sequentially on Linux x64 with Node.js 26.8.2 before the dependency update:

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

The passing runs used corrected constructor and action fixtures and an updated narrow-panel tab selector.
Native Output checks use the active **Pi - Output** document and channel selector because narrow panels can collapse the Output tab into **Additional Views**.

Review also found missing history-generation correlation and a late settlement-refresh failure that could warn a replacement client.
The fixes tied history to its originating generation and RPC commands to the active request ID where applicable.
Runtime request diagnostics received the Sidebar retry contract.
Stale refresh failures were discarded with Debug metadata for the old client.
Regression tests and all required checks passed after these fixes.
The checks did not publish a package, install the extension, or use a live provider.

#### Remaining diagnostics checks

Routing, log levels, and focus remain unverified on Windows, macOS, Remote SSH, WSL, and containers.
Do not infer those results from the Linux checks.
In each environment, use an isolated profile and an offline failure to verify that:

- The Pi channel belongs to the workspace Extension Host.
- Logging does not reveal Output or change focus.
- **Show Output** selects Pi and leaves the Sidebar warning visible.

These deterministic checks do not need a live provider.

### Remote draft storage check

The runner accepts the supplied VS Code Server **web** build's license terms through `--accept-server-license-terms`.
Supply only a build whose terms you accept.
After compilation, with local Playwright Chromium installed, run:

```bash
npm run test:remote-drafts -- /path/to/vscode-server-web/bin/code-server
```

The runner uses a loopback-only, token-authenticated server, a remote Node Extension Host, and a disposable Chromium profile.
It uses a synthetic Pi executable with no model calls.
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

The integrated Linux results, exact checked versions, packaging evidence, and unverified platform/provider limits are in [Native parity validation](native-parity-validation.md).
These are historical records; earlier tool/shell approval results do not describe the current permission behavior.

## Install from source

**This changes the installed extension.**
If you only want to build or test, use [Development](#development).
If you still have the old extension ID, [remove it before installation](user-guide.md#upgrade-from-the-old-extension-id).

```bash
npm ci
npm run install:extension
```

`npm run install:extension` packages and installs the VS Code extension, then removes the exact legacy global bridge filenames created by older releases.
It does not install a Pi extension under `${PI_CODING_AGENT_DIR:-~/.pi/agent}`.
Use `npm run install:vsix` to package and install without the legacy global bridge cleanup.
Bundled Pi needs no global Pi or Node.js command at runtime.

Run **Developer: Reload Window** after installation.
Use **More… → Open in Terminal** for an automatically bridged Pi session.
For an ordinary integrated terminal, see [Extension bridge](user-guide.md#extension-bridge).

### Local installation and debugging

These commands run local processes or change the installed extension; they are not isolated checks:

- `npm run dev` rebuilds and installs the extension, removes legacy bridge files, then opens the current directory in a new VS Code window.
- `npm run dev:pi` starts Pi with `resources/pi-bridge.ts` in the current terminal.

## Release

### Configure publishing

The Marketplace job uses GitHub Actions OIDC, not `VSCE_PAT`.

1. Add a repository Actions secret named `PAT_TOKEN`.
   Use a fine-grained personal access token with **Contents: Read and write** and **Pull requests: Read and write** access to this repository.
2. Create a [Trusted Publishing policy][marketplace-trusted-publishing] for publisher `narumi` in [Visual Studio Marketplace](https://marketplace.visualstudio.com/manage).
   - **Policy name:** `Pi release`
   - **Repository owner:** `narumiruna`
   - **Repository:** `pi-vscode`
   - **Workflow:** `publish.yml`
   - **Environment:** Leave blank because the publishing job does not use a GitHub environment.

### Publish a release

1. For each release-worthy pull request, run `npm run changeset` and commit the generated `.changeset/*.md` file.
2. Merge the pull request into `main`.
   The [Publish workflow](../.github/workflows/publish.yml) creates or updates a Version PR when pending changesets exist.
3. Before upload or publication, verify the bundled runtime in the extracted release VSIX.
   Review [bundled runtime release gates](bundled-runtime-validation.md#release-gates-and-external-handoff), target coverage, dependency and license findings, archive size, and runtime update ownership.
4. Review and merge the Version PR to publish the release.

### Recover from a Marketplace failure

If Marketplace publication fails, the GitHub release remains available.
[A re-run uses the original workflow revision][github-rerun], so it cannot apply later workflow changes.

- **Original workflow used OIDC:** Correct the policy, then choose **Re-run failed jobs** to retry `publish` while that run's VSIX artifact is still available.
- **Original workflow used a PAT:** Upload the verified `pi.vsix` from the existing GitHub release to the extension's Marketplace listing without creating another release.

[marketplace-trusted-publishing]: https://code.visualstudio.com/api/working-with-extensions/publishing-extension#publish-with-github-actions-and-trusted-publishing
[github-rerun]: https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs
