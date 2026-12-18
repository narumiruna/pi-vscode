# Native Pi configuration contract

The reference implementation is Pi 1.3.0.
This is not a new minimum Pi version.
The extension does not import Pi in the Extension Host.
Unsupported RPC commands fail instead of falling through to a model prompt.
Native file controls implement the documented strict JSON format, not an independent Pi settings database.

## Targets and effects

Choose a command in the Command Palette.
**Extension Settings** and **Pi Configuration** are also in the Pi view title's **⋯** menu.

1. **Pi: Extension Settings** opens VS Code Settings for `pi.*`.
   VS Code owns validation, scopes, incomplete input, array controls, and save-on-edit.
   The former custom page's string and list limits do not apply.
   Editing a setting does not bypass runtime trust or project-resource checks.
2. **Pi: Pi Configuration** edits Pi's `settings.json` and `mcp.json` files.
   Choose **Global Pi** or **Project Pi** under **Save to** and save each override explicitly.
   Saving does not change running sessions or connect MCP servers.
3. **Pi: Native Runtime Controls (Global Save)** changes queue grouping, automatic compaction, or retry in an already running, idle foreground session.
   It also requests a Global Pi save, so this is not a session-only change.

Pi queues Global Pi settings persistence separately.
An RPC setter acknowledgment does not prove that the disk write succeeded.
Pi 1.3.0 has no public flush/error-drain RPC and no authoritative retry-enabled state read.
Changing queue grouping does not reorder or clear pending messages.

## Resolution and approval

The Global Pi agent directory is `PI_CODING_AGENT_DIR` from the Extension Host environment, or the host home directory's `.pi/agent`.
A leading `~/` expands to that home directory; a relative override resolves against Pi's launch directory.
In remote windows these are remote host paths, not browser/client paths.

Project Pi uses `.pi` in the first workspace folder, even in a multi-root workspace.
You can inspect and edit inactive Project Pi settings and MCP entries without approving them.
Without project-resource approval, saved Project overrides are inactive.
This restriction does not apply to inherited Global values.
**Review project approval setting** opens `pi.approveProjectResources` in VS Code Settings.
Neither opening the setting nor saving an override grants trust, approves project resources, or installs packages or extensions.

Common settings use project-over-global inheritance; nested objects merge.
Resource lists have different combination semantics and are not edited by common controls.
Use one `enabledModels` pattern per line, in order.
Pi applies its own matching rules (exact, fuzzy, provider, glob, and thinking suffix).
These patterns are startup and cycling preferences, not access control.
The form does not check for matching models, and Pi 1.3.0 has no supported live setter for the list.

MCP project transport entries replace global entries.
A project entry without `command`, `url` or `type` overrides only `enabled`, `exposure` and `toolExposure` and inherits the global transport/credentials.
Removing a project override leaves the global server and auth intact.
Server names differing only in `-` and `_` cannot be added in the same file.

## Editing boundaries

Native Pi controls require a trusted, file-backed workspace, even for Global Pi.
Enter **Provider ID** and **Model ID** manually.
See the [manual-entry decision](#current-change-implementation-evidence).

1. Choose **Set global override** or **Set project override** to edit an inherited value.
   Changes are drafts until you choose **Save**, including checkbox, select, and MCP changes.
   Saving the same value as the inherited one still creates an explicit override.
2. Use **Discard changes** to drop only the local draft.
   Use **Remove global override** or **Remove project override** in the row menu to restore inheritance without copying the inherited value.
3. Drafts stay separate by scope and setting and survive scope changes and failed saves.
   If a draft conflicts with a saved value, **Reload row** discards that draft and reads the current value before you try again.
   **Reload saved values** preserves unrelated drafts and does not reload Pi resources.

Neither a saved value nor a draft verifies what is active in the current session.

The form edits MCP enabled state and server exposure, not transport or credentials.
Use **Advanced** to open the native Pi settings or MCP management dialogs, including server setup and diagnostics.
These dialogs are also available in the Command Palette.

Only validated common settings and safe MCP metadata may appear in the webview.
Keep raw files, unlisted settings, transport commands, URLs, arguments, environment and header values, OAuth data, credentials, invalid values, and raw errors in the Extension Host.
Do not read `auth.json` or `mcp-auth.json` for configuration management.
The host, not the webview, determines which files, members, and commands are allowed.
Recovery may retain bounded, validated common-setting drafts, never full snapshots, MCP data, or restart authority.

Only an explicit override save may create the selected file and missing Pi directories.
Inspection, editing a draft, and resetting an absent override must create nothing.

Each file is limited to 128 KiB, UTF-8, a strict JSON object, maximum depth 32.
Model patterns are limited to 100 entries of 256 characters each.
Duplicate and unsafe keys are not supported in edited object paths.
Preserve unrelated members, including unknown settings and sibling tuning values.
Do not rewrite JSONC or invalid JSON.

Guarded edits must reject unsafe or stale writes, including changes to the inherited values, workspace, approval, or agent directory.
They cannot guarantee atomicity against other VS Code windows or external processes.

- Use regular, single-link files and canonical directories.
  Workspace-root aliases are supported, but nested links and agent-directory links are not.
- The editor check covers at most 1,000 open file-backed editors.
  Dirty or changed target buffers, retargeted aliases, and unverifiable editor paths block writes.
  This includes edits made through another alias.
- After an external edit, choose **Reload row** or reopen the native dialog.
  Do not restore an old file over newer content.
- An I/O error can leave a partial write or newly created file.
  Inspect the file before retrying.

The explicit advanced native editor opens an existing `settings.json` or `mcp.json` through VS Code after warning.
It is not a credential form or a schema-validation service.
Normal editor Save is independent of the bounded common controls and has VS Code's ordinary backup and save behavior.
Create a common override first if the file does not exist.

## MCP execution and authentication

Opening the form or native dialogs starts no Pi process or connection.
Saving does not execute servers, resources, packages, or commands in headers and environment values.

The explicit `pi mcp list --json` diagnostic needs approval for **all** enabled file-configured servers, credential commands, and network access.
It uses separate temporary connections, not the current session's connections.
The check supports cancellation and has a 30-second deadline and a 128 KiB combined output limit.
Do not retain or display raw transport or error output.
Treat results as stale if the workspace, approval, agent directory, or configuration files change.
POSIX group cleanup cannot establish that escaped descendants or remote effects stopped; Windows descendant cleanup is not guaranteed.

Pi 1.3.0's MCP CLI consults saved native Pi project trust, not the VS Code project-resource switch.
The extension does not write native trust.
It blocks diagnostics if a project MCP file exists while project-resource approval is off.
With approval on, the CLI can still skip a project not trusted in native Pi; the diagnostic is not proof that every configured project entry was checked.
CLI operations do not load replacement extensions.

A missing, duplicate, or third-party `/mcp` command does not establish native support.
After the controlled terminal handoff, type `/mcp` in Pi to sign in, sign out, or reconnect.
Pi owns URLs, remote redirects, token storage and cancellation.
Signing out deletes Pi's stored auth, not provider-side revocation.
Returning from the terminal does not prove authentication succeeded.

No dedicated public MCP management/current-connection-state RPC exists in Pi 1.3.0.
Arbitrary `/mcp` text output is not parsed into verified native state.
Full in-panel OAuth and authoritative live connection/tool/resource inventory are not implemented without public upstream contracts.
The offline Pi reference fixture verifies direct/deferred/codemode/hidden and per-tool exposure, resource list/read, disabled/replacement ownership, connection errors and focused read-only denial against local stdio fixtures.
The extension does not add an MCP client.
Direct/deferred/codemode/hidden and per-tool exposure remain Pi semantics; common controls set server exposure while advanced per-tool configuration remains native Pi configuration.
Server annotations are unverified hints.
Pi and installed extensions own tool permissions, including MCP permissions; pi-vscode adds no tool-confirmation policy.
Focused read-only enforcement remains unchanged.

## Apply and recovery

Use **Apply Saved Native Configuration (Reload Resources)** as a separate, explicit action on an idle foreground session.
Approved resources can execute code and MCP servers can connect.
This does not apply startup defaults or scoped models and does not change background agents.
If reload fails, saved files remain but the active configuration is uncertain.
Retry only after checking the runtime.

Choose **Restart Pi…** to restart the same session with the current launch policy and load startup preferences.
Resumed-session values and VS Code launch overrides can still take precedence.
Saving or removing an override never authorizes a restart.
Restart authorization is valid once, for the current workspace, runtime, and launch policy only.
Keep the separate confirmation, trust, session, ownership, queue, dialog, and cleanup checks.
Do not create a second session writer.

Cancellation or failure retains saved files and drafts without rollback or automatic retry.
If restart fails, inspect the runtime before retrying.
Closing the panel does not cancel an already accepted restart.
Restoring restart feedback must never repeat the action.

## Current-change implementation evidence

Manual **Provider ID** and **Model ID** entry is the approved fallback.
The runtime can retain model choices after disconnect without proof of which workspace supplied them.
A safe cached picker would require a new ownership contract, outside the scope of this change.
Do not fetch a catalog, start a helper, or read credentials to populate these fields.

Independent diff review found lost restart feedback on webview recreation and an incorrect fallback-value diagnostic.
The fixes add bounded feedback recovery/result replay and distinguish invalid saved/inherited values from the value displayed in a draft.

## Validation and support limits

### Current validation

All checks below were rerun after merging `origin/main` (`37758e4`) and resolving the configuration usability and overflow-menu conflicts.
The merge preserves the direct adjacent menu entries, the Open Extension Settings cross-link, and the revised inherited/override/draft controls.
Validation ran on Linux x64 with local fixtures and no live provider or external MCP server.
`npm ci` installed the locked dependencies without dependency or version changes.
The final checks passed after the restart-recovery, invalid-inheritance diagnostic, and Advanced menu fixes.
A browser fixture rerun exposed a race between synthetic recovery injection and current-document persistence.
The mock now holds injected host recovery for the next document; three consecutive pre-merge `npm run test:settings` runs passed, followed by a successful merged-source run.
The failed attempt is retained in `/tmp/pi-configuration-usability/browser-settings-state-injection-race.log`; repeat logs are `browser-settings-repeat-{1,2,3}.log` in the same directory.

| Check | Result |
| --- | --- |
| `npm test` | 102 test files passed; 1,596 tests passed and three skipped. Includes host action/token guards, malformed launch-setting recovery, result replay, same-value override/reset regressions, and the upstream overflow-menu contract. |
| `npm exec --yes --package=@biomejs/biome@2.5.13 -- biome check src resources` | Passed with warnings and informational diagnostics; no errors. |
| `npm run test:settings` | Passed all eight controls and MCP fields at both scopes, inherited/override/draft states, explicit saves/removal, local discard, failures, conflicts, bounded recovery, restart result recovery/replay, DOM status semantics, focus, CSP, and no discovery. |
| Settings layout matrix | 36 row-menu states and 18 Advanced menu layouts passed across light, dark, and high-contrast themes at widths 280, 360, 400, 650, 1100, and 1150. Tests check popup bounds and visible keyboard focus. |
| `npm run test:rich-content` | Passed rich-content, interface, and lifecycle browser fixtures. |
| `xvfb-run -a npm run test:native -- 1.140.0` | Passed isolated trusted Extension Host checks, including native configuration lifecycle/scopes and fixture-only process workflows. |
| `xvfb-run -a npm run test:native -- 1.140.0 untrusted` | Passed Restricted Mode guards before Pi process launch. |
| `xvfb-run -a npm run test:native-ui -- 1.140.0 settings` | Passed native Settings and Pi Configuration UI checks on VS Code 1.140.0. |
| `xvfb-run -a npm run test:native-ui -- stable settings` | Passed the same checks on stable VS Code 1.143.0. |

The native UI fixtures exercised all 11 native `pi.*` controls, native arrays, User/Workspace save-on-edit and scoped Reset, and the separate configuration singleton in three native themes.
They also exercised all eight Pi file fields at both scopes, inherited-to-draft editing, local discard, stable Save, scoped removal, keyboard focus, and hide/reveal draft recovery.
Passive Settings and Pi Configuration routes started no Pi process or model prompt.
The subsequent title-menu checks established one fixture-only sidebar startup, then verified adjacent ordered destinations, keyboard opening/Escape, the renamed cross-link, and no extra process or model request.
Host and browser fixtures cover restart outcomes and webview recreation; these are not live-provider restart evidence.
DOM status assertions are not a screen-reader test.
No installed-VSIX, Windows/macOS, remote-host, native virtual-workspace, live-provider, or external-MCP verification is claimed for this change.

Local captures and logs are retained under `/tmp/pi-configuration-usability/`, outside Git:

- `before-project-inactive-inherited-1150x859.png` and `after-project-inactive-inherited-1150x859.png`: matching dark fixture views, Project scope, inherited Global values, inactive approval, 1150 × 859.
- `after-project-draft-360x859.png`: unsaved Project override with inherited Global source and explicit Save/Discard.
- `after-saved-override-360x859.png`: saved Project override marked inactive, with stable disabled Save.
- `after-stale-recovery-360x859.png`: retained stale draft with disabled Save and explicit Reload row.
- `native-{1.140.0,1.143.0}-{vscode-dark,vscode-light,vscode-high-contrast}.png`: native workbench captures in three themes on both versions.
- `browser-settings-final.log`, `native-settings-1.140.0-final.log`, and `native-settings-stable-final.log`: pre-merge browser and native UI command evidence.

Merged-source logs are `/tmp/pi-config-merge-npm-test.log`, `/tmp/pi-config-merge-biome.log`, `/tmp/pi-config-merge-settings.log`, `/tmp/pi-config-merge-rich.log`, `/tmp/pi-config-merge-native.log`, `/tmp/pi-config-merge-untrusted.log`, `/tmp/pi-config-merge-ui-1.140.0.log`, and `/tmp/pi-config-merge-ui-stable.log`.
Fresh native overflow captures are `/tmp/pi-settings-overflow-1.140.0.png` and `/tmp/pi-settings-overflow-1.143.0.png`.
These local temporary artifacts are not durable repository assets or proof of subjective user acceptance.
The external handoff below retains unverified targets and usability review after plan completion.

### Historical evidence

The results below cover earlier native configuration work and the separate upstream overflow-menu change.
They do not validate the revised usability controls, host routes, or merged source.
The first group covers earlier native dialogs and the previous inline form, before the native Settings route and compact Pi Configuration layout.
Earlier Linux native validation covers Quick Picks, passive MCP metadata, scoped writes/reset, dirty-buffer rejection, workspace aliases and packaged behavior.
The previous inline form had offline model/host regressions and local Chromium fixtures for explicit saves, scopes, inheritance, secret exclusion, stale drafts, recovery, keyboard focus, themes, and layout.
The earlier macOS arm64 Extension Host fixture exercised all eight controls at both scopes and MCP metadata inheritance through the production form protocol and cold operation owner on VS Code 1.140.0 and 1.143.0.
Those checks used disposable profiles and files without a live provider or external MCP server.
The earlier local VSIX build passed, and archive inspection confirmed the then-new host modules and bundled settings assets.
The initial default package test run failed under macOS temporary-directory aliases and concurrent fixtures; the documented canonical temporary-directory and single-worker workaround passed.
Those checks did not establish native webview interaction, remote-host behavior, or packaged installation behavior for the previous inline form.
The actual Pi 1.3.0 local stdio reference verifies inherited tools/resources and exposure.
See [Integrated validation](NATIVE_PARITY_VALIDATION.md).

In the historical native Settings route and compact-layout change, the macOS arm64 offline suite passed 99 files with 1,466 tests passed and three skipped.
The standalone Settings browser fixture passed native file scope/inheritance, explicit saves, action menus, stale recovery with field focus, migration and recovery bounds, safe projections, CSP, and 24 width/theme combinations.
The rich-content browser suite also passed.
Native Extension Host checks passed on VS Code 1.140.0 and stable 1.143.0, with separate Restricted Mode checks that rejected untrusted execution.
Focused native UI checks passed on both versions for all 11 native settings, array edits, categories, User/Workspace save-on-edit and scoped Reset, and the dedicated Pi Configuration panel's singleton, three native themes, draft-only edits, keyboard actions, hide/reveal, explicit Save/focus, and Reset.
The final local package and extracted bundled-runtime smoke check passed using a single test worker; an earlier default-concurrency package attempt failed on an existing one-second RPC fixture timeout.
No dependency versions were changed; npm audit reports three existing development-only transitive advisories.
Virtual-workspace rejection is covered by unit tests, not a native virtual-window check.
Full Linux UI and annotation suites, Windows native behavior, actual remote-user scopes, Remote SSH/WSL/container, screen readers, live providers, and external MCP servers were not checked in that historical run.

For the historical upstream overflow-menu change, the Linux x64 offline suite passed 1,494 tests with three skipped across 99 files.
Settings browser and rich-content checks passed.
Focused native Settings UI checks passed on VS Code 1.140.0 and 1.143.0 for direct adjacent menu entries, keyboard opening/Escape, no standalone settings gear, both destinations, and the renamed cross-link.
The command declarations use gear icons, but these native overflow menus render text labels without icons.
Passive settings routes started no Pi process; opening Sessions established one fixture-only startup baseline, and menu actions added no process or model request.
Temporary menu captures are `/tmp/pi-settings-overflow-1.140.0.png` and `/tmp/pi-settings-overflow-1.143.0.png`.
Maintainer visual/usability review remains separate from automated checks.
Remote targets, native virtual workspaces, Windows/macOS, real screen readers, live providers, and installed-package UI were not checked for that overflow-menu change.
Source-development native UI results are not installed-package UI evidence.

1. Structured authoritative live MCP state, retry-enabled reads, general native settings/live scoped-model apply and durable setter results need public upstream contracts before equivalent in-panel claims.
2. Interactive MCP authentication remains in Pi.
   Terminal ownership/recovery is tested; real sign-in, redirects and provider-side cancellation are not.
3. Remote hosts, Windows/Linux native behavior, live providers and external MCP servers were not tested for the inline form.
   macOS native protocol checks are not native UI or remote-host evidence.
   Local stdio fixtures are not external-server evidence.

## External handoff

1. User usability review — product owner or requesting user.
   - Prerequisite: a tested implementation and before/after fixture captures recorded above.
   - Review whether value ownership, Save, discard, saved-override removal, and restart are understandable without detailed file help.
   - Record concrete task feedback; automated assertions do not establish subjective ease of use.
   - User acceptance is unverified; this handoff does not add a mandatory release-approval gate.
2. Additional host and assistive-technology coverage — maintainer with Windows/macOS, remote-host, and screen-reader environments.
   - Prerequisite: passing local fixture suites and a recorded current-change test matrix.
   - Check remote file-scope wording and actions, platform keyboard behavior, and screen-reader announcements without live provider requests.
   - Record evidence for each tested operating system, remote target, and assistive technology separately.
   - Windows/macOS, Remote SSH/WSL/container, and screen-reader behavior remain unverified for this change until those checks are recorded.
   - Local Linux/browser/native results do not establish cross-platform, remote, screen-reader, or installed-package behavior.
3. Live providers and external MCP servers remain outside fixture validation.
   - Obtain explicit approval before a live-provider check and record its scope separately.
   - Do not present configured or fixture state as provider connectivity, credential validity, or current-session MCP connection evidence.
