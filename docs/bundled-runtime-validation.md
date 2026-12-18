# Bundled runtime validation

[Pi 1.10.0](#pi-1100-regression-checks) · [Pi 1.5.2](#pi-152-regression-checks) · [Pi 1.3.0](#pi-130-implementation-record) · [Release gates and external handoff](#release-gates-and-external-handoff)

The original plan, `docs/plans/2026-10-22_bundled-pi-runtime-plan.md`, was removed after local acceptance checks passed.

## Contract and evidence status

Extension releases update bundled Pi.
Pi 1.10.0 has no built-in TUI `/update` route.
External Pi behavior and ordinary terminals are unchanged.

Ordinary bundled launches reuse user configuration, credentials, provider environment, resources, and sessions without migration or a separate store.
Missing or invalid assets stop the launch without PATH fallback, replacement sessions, or automatic replay.
Trust, permissions, read-only policy, Preview/Apply, stale-content checks, credential separation, and process ownership remain required.
See [Runtime selection and recovery](user-guide.md#runtime-selection-and-recovery) and [Security](security.md#runtime-selection-and-update-ownership).

Pending checks do not count as passes.
These results do not establish compatibility across all platforms, remote hosts, or live providers.

## Pi 1.10.0 regression checks

Pi's prebuilt CLI embeds `minimatch` and `semver`.
The VSIX excludes `dist/bundle`, including the upstream npm binary and `./rpc-entry` bundle.
The extension uses the public SDK root and starts RPC through the module-based CLI, `dist/cli.js --mode rpc`.
The extracted VSIX check verified that this entry resolves `minimatch` 11.0.18 and `semver` 7.8.6 from the shipped dependencies.
Isolated helpers and direct-shell discovery accept exactly Pi 1.3.0, 1.5.2, and 1.10.0.

**Passed locally on Linux x64 in WSL:**

- `npm ci`, `npm audit`, and `npm audit --omit=dev` reported no vulnerabilities.
- `npm test` passed on Node.js 22.19.0 and 26.8.2.
  The Windows-1252 diagnostic fixture checks rejection when Node decodes byte `0x80` differently from the editor.
- `npm run package` on Node.js 26.8.2 created `pi.vsix`.
- Extracted VSIX checks on Node.js 22.19.0 and 26.8.2 covered all 122 production package notices, six native prebuilds, local native loading, and image and QuickJS workers.
  RPC, read-only shell enforcement, updater refusal, and session transfer passed.
  The checks detected no network attempts, model calls, login, live MCP calls, or changes to the extracted extension.
- The isolated SDK check used the installed `dist/cli.js` and a disposable session directory.
- Chromium checks covered rich content, settings, and the model and thinking picker.

**Not established for Pi 1.10.0:** native VS Code, remote Extension Host, Windows, macOS, or live-provider compatibility.

## Pi 1.5.2 regression checks

PR #141 updated bundled Pi to 1.5.2 and raised the minimum VS Code version to 1.146.0.
The 124 production packages included the new Pi MCP and schema packages.
The package-count assertion and exact-source license supplements matched these dependencies and embedded marked 18.0.11.

**Passed locally on Linux x64 with Node.js 26.8.2:**

- `npm test`: 105 files, 1,702 tests passed, 3 skipped.
- `npm run package`: full regression suite, VSIX packaging, and extracted archive smoke test.
  The smoke test verified all 124 production notices, public imports, six native prebuilds, local native loading, and image and QuickJS workers.
  It also verified policy ownership, harmless shell execution, updater refusal, helper discovery, active-branch export, complete-tree import, and missing-asset rejection.
- The extracted extension, source, source session, and dummy credential bytes remained unchanged.
- The network guard detected no attempts, and there were no model, login, or live MCP calls.

**CI requirement:** The original three-platform run failed because the smoke fixture still expected Pi 1.3.0.
The corrected fixture checks the pinned version.
Three-platform extracted-runtime CI must pass for the updated commit; no passing rerun is recorded here.

**Not established for Pi 1.5.2:** native Extension Host or UI behavior, remote deployment, Windows or macOS execution, or live-provider compatibility.

## Pi 1.3.0 implementation record

These historical results do not validate the Pi 1.5.2 or 1.10.0 archives.

### Baseline

Before bundled-runtime edits, `TMPDIR=/private/tmp npm test -- --maxWorkers=1` passed 1,417 tests with 3 skipped across 95 test files.
This baseline did not validate the implementation or archive.
See the [final gates](#final-implementation-gates) for the separate `npm ci`, regression, browser, packaging, and native results.

### Production dependency discovery

Discovery used Node.js 26.5.0 and npm 11.17.0 on macOS arm64.
It did not test the minimum Node.js runtime or a native Extension Host.
The full report reviewed at `/private/tmp/pi-runtime-1.3.0-discovery.pSu7cD/DISCOVERY.md` and its temporary artifacts are local evidence, not release dependencies.

The Pi 1.3.0 npm package required Node.js 22.19 or newer.
It provided the CLI at `dist/bundle/cli.js`, the public ESM root at `dist/index.js`, and a separate `./rpc-entry` export.
The 118-package production lock had no OS/CPU pruning metadata.
The offline install with scripts enabled produced 14,985 regular files byte-identical to the `--ignore-scripts` tree.
Discovery used disposable stages, not a clean checkout:

```sh
# Disposable production stage, not the repository or a global install.
npm install --omit=dev --ignore-scripts --no-audit --no-fund
# Separate disposable stage using the same staged package.json and package-lock.json.
npm ci --offline --omit=dev --no-audit --no-fund --foreground-scripts
node /private/tmp/pi-runtime-1.3.0-discovery.pSu7cD/smoke.mjs
```

The smoke harness used absolute Node and CLI paths, an empty PATH, disposable HOME/agent/session/workspace directories, offline flags, and no inherited credentials.
The test-only network guard detected no attempts.

- The bridge, read-only gate, control extension, and isolated helper loaded from staged dependencies outside the checkout.
- Canonical command ownership, idle RPC state, harmless direct-shell `printf`, and clean RPC and helper shutdown passed.
- Static discovery returned 42 provider metadata entries without login or provider validation.
- The public root exposed 157 runtime exports.

These checks did not establish authenticated native bridge operation, complete terminal handoff, branch transfer, or compatibility with all user-installed extensions.

Direct asset checks passed for bundled image-worker Photon WASM resizing, QuickJS default and bundled codemode workers, and loading the macOS arm64 native addon.
No native clipboard read/write or user input was requested.
Required assets present in staging:

1. Bundled CLI/RPC entries, lazy chunks, image and codemode workers, and public export entries.
2. Unbundled image utilities and the public codemode worker.
3. Photon WASM and QuickJS WASM with adjacent loaders.
4. Pi themes, interactive images, HTML export templates and embedded vendor assets.
5. Six Pi TUI native prebuilds: Linux, Windows and macOS, each arm64 and x64.
6. Provider catalogs/data, schemas and the complete production dependency closure.

A prebuild in the archive does not prove that it runs on its target.
Linux's native addon requires `libxcb.so.1`; Wayland clipboard paths can require external commands such as `wl-paste`.
Do not assume that the archive includes all tool, clipboard, or shell dependencies.

The unpruned discovery ZIP was 32,191,249 bytes (30.70 MiB), from 111,451,785 regular-file bytes (106.3 MiB).
The earlier combined size of 33.3 MiB was an estimate, not a VSIX measurement.

### Distribution and license disposition

The universal VSIX included all pinned production dependencies and six native prebuilds.
It excluded `examples/extensions/doom-overlay` because the npm tree did not meet the GPL obligations for the embedded Doom WASM.
This unused example contained no required runtime assets.

**License checks:** npm license metadata alone does not cover embedded vendor files.
Discovery found missing notices for Pi package roots, embedded marked 18.0.5 and highlight.js 11.9.0, proxy-agent-negotiate, standardwebhooks, and three AWS SDK packages.
This list is not a vulnerability audit.

- Pi's `v1.3.0` tag resolves to `71023aec1546d6d677a65669c5665c0927ce0dd0`.
  The archive included its root MIT text with the vendor and missing-dependency supplements under `resources/runtime-licenses`.
- Dependency-provided notices must remain in the archive.
  All 118 production packages had shipped notices or documented supplements.
- Extracted archive checks passed for exact-source license correspondence, supplemental coverage, and notice inclusion.
  See `resources/runtime-licenses/README.md` for sources and coverage.

**Final Pi 1.3.0 VSIX:** 15,159 files, 34,504,716 bytes (32.91 MiB).
SHA-256: `1c2cff7ed88e85191484f3bb054dc5c937b2c0355a97b687f88b046837af10c1`.

`npm audit --omit=dev --json` reported zero vulnerabilities.
The full development install reported three advisories in `launch-editor`, `qs`, and `shell-quote`; these packages are not in the production closure.
No automatic dependency fix or legal approval is claimed.

### Host-runtime discovery and environment correction

**Launch probes:** Disposable macOS arm64 probes tested the launch strategy, not production activation or extracted archive acceptance.

| Requested VS Code | Actual VS Code | Electron | Node.js | Probe result |
| --- | --- | --- | --- | --- |
| `1.140.0` | 1.140.0 | 43.7.3 | 24.21.0 | Version, RPC, TUI, workers and cleanup bootstrap passed. |
| `stable` | 1.143.0 | 43.7.7 | 24.21.0 | Version, RPC, TUI, workers and cleanup bootstrap passed. |

The environment probe found `ELECTRON_RUN_AS_NODE=1` in a shell child.
The bootstrap removes it before importing upstream code.
**Requirement:** Final regression and native checks must confirm this correction.
Descendants still inherit `PI_SKIP_VERSION_CHECK=1`; it is not a network sandbox.
No model call or provider login was required.

- The 1.140.0 worker probe launched standalone Electron 43.7.3 through Pi's real bash tool after bootstrap cleanup.
  It reported `app: true`, no `ELECTRON_RUN_AS_NODE`, and exit 0.
- The 1.143.0 worker probe passed the image and QuickJS asset checks.
  The earlier attempt to use the VS Code helper as a GUI trapped and does not count as a generic Electron pass.

**Credential safety:** Stop on any credential-store prompt; never reset or repair the user's Keychain for validation.
An earlier GUI probe with a temporary HOME triggered a macOS login Keychain prompt and stopped without a reset or repair command.

**Final native checks:** All four passed with disposable Pi stores and unchanged GUI and Extension Host HOME.
No credential prompt appeared, and no owned native test processes remained.
These temporary paths are evidence, not runtime or release dependencies:

| VS Code | Trusted | Restricted Mode |
| --- | --- | --- |
| 1.140.0 (minimum at the time) | `/private/tmp/pi-bundled-native-h6nnos` | `/private/tmp/pi-bundled-native-H7u3Kz` |
| 1.143.0 (`stable` at the time) | `/private/tmp/pi-bundled-native-1poVWW` | `/private/tmp/pi-bundled-native-4O8h3N` |

The trusted checks used real RPC, direct shell, static helper discovery (42 providers), canonical policy ownership, and a seeded disposable persistent session.
A confirmed restart retained the session ID and path.
Native TUI handoff stopped RPC before terminal construction and blocked Sidebar startup until the terminal PID exited and ownership explicitly returned.
Launching an explicit external wrapper and resetting to bundled Pi retained the same session.
Restricted Mode rejected process launch and shell dispatch before any Pi session-start event.
No model or login request was made.

### Final implementation gates

Run build-based commands sequentially and use local Playwright Chromium for the Settings check.
On headless Linux, prefix native commands with `xvfb-run -a`.
No command below installs into an existing profile, publishes a package, calls a provider or model, or logs in.

| Gate | Command | Recorded result for Pi 1.3.0 |
| --- | --- | --- |
| Locked checkout install | `npm ci` | Passed with Node.js 26.5.0 / npm 11.17.0; production resolution matches staging. |
| Full regression | `TMPDIR=/private/tmp npm test -- --maxWorkers=1` | Passed: 99 files, 1,466 tests, 3 skipped. |
| Formatting/lint | `npm exec --yes --package=@biomejs/biome@2.5.13 -- biome check src resources` | Passed: no errors; 973 warnings and 24 information diagnostics. |
| Settings browser | `npm run test:settings` | Passed with local Playwright Chromium, including executable reset and saved overrides. |
| Package and extracted smoke | `TMPDIR=/private/tmp npm run package` | Passed, including the default four-worker full suite and offline artifact smoke. |
| Same-artifact smoke rerun | `TMPDIR=/private/tmp npm run test:bundled-runtime` | Passed against the exact hash recorded above. |
| Minimum native trusted | `TMPDIR=/private/tmp node scripts/test-bundled-native.mjs 1.140.0` | Passed: VS Code 1.140.0 / Electron 43.7.3 / Node.js 24.21.0, macOS arm64. |
| Stable native trusted | `TMPDIR=/private/tmp node scripts/test-bundled-native.mjs stable` | Passed: VS Code 1.143.0 / Electron 43.7.7 / Node.js 24.21.0, macOS arm64. |
| Minimum native Restricted Mode | `TMPDIR=/private/tmp node scripts/test-bundled-native.mjs 1.140.0 untrusted` | Passed; no Pi process launched. |
| Stable native Restricted Mode | `TMPDIR=/private/tmp node scripts/test-bundled-native.mjs stable untrusted` | Passed; no Pi process launched. |

These gates omitted the rich-content and thinking-picker browser checks because their renderers and controls did not change.

**Required coverage:**

- Test the actual extracted archive outside the checkout without global Pi or Node lookup.
  Check the version, RPC shutdown, policy ownership, helper discovery, active-branch export/import, required assets, and harmless direct shell execution.
  Verify updater refusal with a custom `npmCommand` and conflicting package and managed-install variables.
  Check child environment cleanup and missing-asset failure without fallback.
- Test native production startup, restart, helper and policy loading, controlled terminal handoff and recovery, explicit external override, and Restricted Mode without model requests.
- Record actual versions, commands, evidence paths, failures, and corrections.
  Do not replace failed evidence with an unexplained pass.

**Final smoke test:** Exact version, public imports, RPC initialization and shutdown, command ownership, real read-only denial, helper discovery, and branch export/import passed.
Required workers, WASM and native assets, harmless shell execution, updater refusal, and missing-asset rejection also passed.
No guarded network attempts or model, login, or live MCP calls occurred.
Extension, credential, source, and source-session bytes were unchanged.

#### Observed failures and corrections

**Activation fixtures:** Legacy mocks omitted the extension installation root or assumed the old external default.
One full-suite run reached the 300-second deadline; a later run reported five remaining activation and workflow fixture failures.
Corrected fixtures supplied normal activation ownership or explicitly selected external Pi to test legacy fallback.
The final full and package suites passed without waiving a failing test.

**Configuration form:** The rebase onto `efcfea4` added the scoped Pi configuration form.
Passive launch-settings reads in shared native file access let the form open without runtime validation.
A regression test covered form reads with missing packaged assets.
The expanded Settings browser fixture and all final gates passed after the rebase.

**Runtime selection:** Independent review found that a lexical bootstrap path comparison rejected installation-root aliases.
Switching from external to bundled Pi could also create a fresh fallback session.
The resolver now emits canonical installation paths; startup refuses fallback after any launch-policy change.
Regression tests cover aliases and junctions, both runtime-selection transitions, unchanged external recovery, and saved-session pointer preservation.

**Archive extraction:** The first smoke test failed with CommonJS resolution for import-only public exports.
It now reads each public ESM entry from the extracted package's export metadata.
After sequential extraction exceeded an early command deadline, the test switched to bounded parallel extraction and snapshot reads with a whole-run deadline.

**Expected failures:** Negative checks replaced only the CLI in disposable archive copies with malformed-RPC and hanging-version fixtures.
Both checks failed as required, and their owned Pi PIDs exited.
This does not guarantee descendant termination; cleanup of Windows or escaped descendants remains unverified.
The command was `node /private/tmp/pi-bundled-smoke-failures.mjs`; local results are in `/private/tmp/pi-smoke-negative-KUUP6Y/results.json`.
No malformed archive or binary fixture is committed.

## Release gates and external handoff

Before release, pass all mandatory local gates and record the resolution of each distribution or runtime question.
Do not waive unknowns or infer a pass from asset inclusion.
Do not release an artifact known to omit a supported target's required assets.
If an external check is unavailable, limit support claims and retain its owner and expected result.
The local [Pi 1.10.0 checks](#pi-1100-regression-checks) on Linux x64 under WSL do not replace the packaged desktop and remote checks below.
This document does not authorize publication or writes to external systems.

1. **Platform maintainer:** Linux, Windows, x64, and remaining OS/architecture combinations are unverified for the real bundled runtime.
   Use the packaged artifact with disposable profiles on each target.
   Verify startup without global Pi or Node, native/worker/WASM assets, helper loading, child environment, updater refusal, bounded shutdown, and controlled terminal recovery.
   Expect no fallback, leaked Electron bootstrap flag, or second session writer.
   Windows external npm shims and descendant-cleanup limits still require platform-specific checks.
2. **Remote maintainer:** Remote SSH, WSL, and container execution are unverified.
   Use authorized remote hosts and disposable profiles with the artifact installed on the workspace Extension Host.
   Verify host-local package/store resolution, startup without remote Pi/Node lookup, provider environment preservation, helper isolation and terminal ownership return.
   Expect no use of a local UI installation or local UI user store.
   Desktop results do not establish remote support.
3. **Release maintainer:** Record the actual packaged archive size before release.
   Review remote CI results, archive contents, size, and license coverage.
   Confirm the pinned dependency and lockfile, all required assets, exclusion of the Doom example, supplemental notices, and a smoke test on the same artifact.
   Resolve compatibility and distribution defects before publishing through the existing extension release workflow, not Pi's updater.
   Separate GitHub release and Marketplace jobs let maintainers retry Marketplace publication without recreating the release.
4. **Provider/account owner:** Live-provider requests, login, OAuth, and live MCP services are unverified and need separate authorization.
   No provider/model/login call is authorized for this work.
   If later authorized, use disposable credentials and a minimal request without exposing secrets.
   Offline metadata discovery is not live-provider compatibility evidence.

**Recovery:** Resolve cleanup and terminal ownership first.
Then explicitly choose a compatible external Pi and use the existing confirmed restart flow.
Never replay uncertain work automatically or reset user settings, credentials or sessions as a repair step.
An extension downgrade is not a shared-store/session-format rollback.
