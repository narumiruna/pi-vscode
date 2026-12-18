# Native Pi configuration contract

Pi 1.3.0 is the reference implementation, not a new minimum version.
Native file controls edit Pi's strict JSON files, not a separate settings database.
The Extension Host does not import Pi.
Unsupported RPC commands fail instead of sending a model prompt.

## Targets and effects

Choose a command in the Command Palette.
The Pi view title's **⋯** menu also lists **Extension Settings** and **Pi Configuration**.

1. **Pi: Extension Settings** opens VS Code Settings for `pi.*`.
   VS Code owns validation, scopes, incomplete input, array controls, and save-on-edit.
   The former custom page's string and list limits do not apply.
   Editing a setting does not bypass runtime trust or project-resource checks.
2. **Pi: Pi Configuration** edits Pi's `settings.json` and `mcp.json` files.
   Native Pi controls require a trusted, file-backed workspace, even for Global Pi.
   Choose **Global Pi** or **Project Pi** under **Save to** and save each override explicitly.
   Saving does not change running sessions or connect MCP servers.
   See [Apply and recovery](#apply-and-recovery) to reload resources or restart Pi.
3. **Pi: Native Runtime Controls (Global Save)** changes queue grouping, automatic compaction, or retry in a running, idle foreground session.
   - Changing queue grouping does not reorder or clear pending messages.
   - Pi also queues a Global Pi save, so the change is not session-only.
     An RPC acknowledgment does not prove that the disk write succeeded.
   - Pi 1.3.0 has no public flush/error-drain RPC or authoritative way to read whether retry is enabled.

## Resolution and approval

In remote windows, both scopes use remote host paths, not browser or client paths.

- **Global Pi** uses `PI_CODING_AGENT_DIR` from the Extension Host environment or defaults to `.pi/agent` in the host home directory.
  A leading `~/` expands to that home directory; a relative override resolves against Pi's launch directory.
- **Project Pi** uses `.pi` in the first workspace folder, even in a multi-root workspace.
  Without project-resource approval, you can inspect and edit Project Pi settings and MCP entries, but saved Project overrides remain inactive.
  Inherited Global values are not subject to this restriction.

**Review project approval setting** opens `pi.approveProjectResources` in VS Code Settings.
Neither opening the setting nor saving an override grants trust, approves project resources, or installs packages or extensions.

### Settings and model patterns

Project settings override Global settings for common fields.
Nested objects merge.
Resource lists combine differently and are not editable with the common controls.

Use one `enabledModels` pattern per line, in order.
Pi applies its own matching rules (exact, fuzzy, provider, glob, and thinking suffix).
These patterns are startup and cycling preferences, not access control.
The form does not check for matching models, and Pi 1.3.0 has no supported live setter for the list.

### MCP server inheritance

- A Project transport entry replaces the Global entry.
- Without `command`, `url`, or `type`, a Project entry overrides only `enabled`, `exposure`, and `toolExposure`.
  It inherits the Global transport and credentials.
- Removing a Project override leaves the Global server and authentication intact.
- You cannot add server names that differ only in `-` and `_` to the same file.

## Editing boundaries

### Drafts and overrides

Choose **Set global override** or **Set project override** to edit an inherited value.
[Enter Provider ID and Model ID manually](#current-change-implementation-evidence).
Changes to any field, including checkboxes, selects, and MCP fields, remain drafts until you choose **Save**.
Drafts are separate by scope and setting and survive scope changes and failed saves.
Neither drafts nor saved values verify the active session configuration.

| Action | Effect |
| --- | --- |
| **Save** | Creates an explicit override even if the value matches the inherited value. |
| **Discard changes** | Drops only the local draft. |
| **Remove global override** or **Remove project override** in the row menu | Restores inheritance without copying the inherited value. |
| **Reload row** | Discards the conflicting draft and reads the current saved value before you try again. |
| **Reload saved values** | Preserves unrelated drafts without reloading Pi resources. |

The form edits MCP enabled state and server exposure, not transport or credentials.
Use **Advanced** to open the native Pi settings or MCP management dialogs, including server setup and diagnostics.
These dialogs are also available in the Command Palette.

### Webview data

The Extension Host determines which files, members, and commands are allowed.
Only validated common settings and safe MCP metadata may appear in the webview.

- Keep raw files, unlisted settings, transport commands, URLs, arguments, environment and header values, OAuth data, credentials, invalid values, and raw errors in the Extension Host.
- Do not read `auth.json` or `mcp-auth.json` for configuration management.
- Recovery may retain bounded, validated common-setting drafts, never full snapshots, MCP data, or restart authority.

### File limits and write checks

Only an explicit override save may create the selected file and missing Pi directories.
Inspection, drafting, and resetting an absent override must create nothing.

- Each file must contain a strict JSON object encoded in UTF-8, with a maximum size of 128 KiB and a maximum depth of 32.
  Do not rewrite JSONC or invalid JSON.
- Model patterns are limited to 100 entries of at most 256 characters each.
- Edited object paths cannot contain duplicate or unsafe keys.
  Preserve unrelated members, including unknown settings and sibling tuning values.

Reject unsafe or stale writes, including changes to inherited values, workspace, approval, or agent directory.
These checks cannot guarantee atomicity across VS Code windows or external processes.

- Use regular, single-link files and canonical directories.
  Workspace-root aliases are supported, but nested links and agent-directory links are not.
- The editor check covers at most 1,000 open file-backed editors.
  Dirty or changed target buffers, retargeted aliases, and unverifiable editor paths block writes.
  This includes edits made through another alias.
- After an external edit, choose **Reload row** or reopen the native dialog.
  Do not restore an old file over newer content.
- An I/O error can leave a partial write or newly created file.
  Inspect the file before retrying.

### Advanced native editor

If the file does not exist, create a common override first.
After a warning, the advanced native editor opens an existing `settings.json` or `mcp.json` in VS Code.
It is not a credential form or schema validator.
Editor Save uses normal VS Code save and backup behavior, independent of the bounded common controls.

## MCP execution and authentication

Opening the form or native dialogs starts no Pi process or connection.
Saving does not run servers, resources, packages, or commands in headers and environment values.

### Diagnostics

The explicit `pi mcp list --json` diagnostic requires approval for **all** enabled file-configured servers, credential commands, and network access.
It uses separate temporary connections, not the current session's connections.

Pi 1.3.0's MCP CLI consults saved native Pi project trust, not the VS Code project-resource switch.
The extension does not write native trust.

- If a project MCP file exists and project-resource approval is off, the extension blocks diagnostics.
- Even with approval, the CLI can skip a project that native Pi does not trust.
  A diagnostic result does not prove that the CLI checked every configured project entry.
- CLI operations do not load replacement extensions.

The check supports cancellation and has a 30-second deadline and a 128 KiB combined output limit.
POSIX group cleanup cannot establish that escaped descendants or remote effects stopped; Windows descendant cleanup is not guaranteed.
Do not retain or display raw transport or error output.
Treat results as stale if the workspace, approval, agent directory, or configuration files change.

### Terminal authentication

A missing, duplicate, or third-party `/mcp` command does not establish native support.
After the controlled terminal handoff, type `/mcp` in Pi to sign in, sign out, or reconnect.
Pi owns URLs, remote redirects, token storage, and cancellation.
Signing out deletes Pi's stored authentication data but does not revoke access at the provider.
Returning from the terminal does not prove authentication succeeded.

### Connection state and permissions

Pi 1.3.0 has no dedicated public RPC for MCP management or current connection state.
The extension does not parse arbitrary `/mcp` output as verified state or add an MCP client.
Full in-panel OAuth and an authoritative live inventory of connections, tools, and resources are unavailable without public upstream contracts.

Pi defines direct, deferred, codemode, hidden, and per-tool exposure.
Common controls set server exposure; configure individual tools in native Pi configuration.
Server annotations are unverified hints.
Pi and installed extensions own tool permissions, including MCP permissions.
The extension adds no tool-confirmation policy and retains focused read-only enforcement.

## Apply and recovery

1. **Apply Saved Native Configuration (Reload Resources)** is a separate, explicit action for an idle foreground session.
   Approved resources can execute code and MCP servers can connect.
   Reload does not apply startup defaults or scoped models, and it leaves background agents unchanged.
   If reload fails, saved files remain but the active configuration is uncertain.
   Check the runtime before retrying.
2. **Restart Pi…** restarts the same session with the current launch policy and loads startup preferences.
   Resumed-session values and VS Code launch overrides can still take precedence.
   - Saving or removing an override never authorizes a restart.
     Authorization is valid once, for the current workspace, runtime, and launch policy only.
   - Keep the separate confirmation, trust, session, ownership, queue, dialog, and cleanup checks.
     Do not create a second session writer.
   - Cancellation or failure retains saved files and drafts without rollback or automatic retry.
     If restart fails, inspect the runtime before retrying.
   - Closing the panel does not cancel an accepted restart.
     Restoring restart feedback must never repeat the action.

## Current-change implementation evidence

**Manual entry:** The runtime can retain model choices after disconnect without proof of which workspace supplied them.
A safe cached picker would require a new ownership contract outside this change.
Manual **Provider ID** and **Model ID** entry is the approved fallback.
Do not fetch a catalog, start a helper, or read credentials to populate these fields.

**Review fixes:** Independent diff review found lost restart feedback on webview recreation and an incorrect fallback-value diagnostic.
The fixes added bounded feedback recovery and result replay and distinguished invalid saved or inherited values from the displayed draft.

## Validation and support limits

### Current validation

These Linux x64 results cover the configuration usability change after merging `origin/main` (`37758e4`).
Conflict resolution preserved the adjacent overflow-menu entries, the Open Extension Settings cross-link, and the revised inherited/override/draft controls.
`npm ci` installed the locked dependencies without dependency or version changes.
All checks in the table passed on rerun after fixes to restart recovery, the invalid-inheritance diagnostic, and the Advanced menu.
The checks used local fixtures, not a live provider or external MCP server.

| Check | Result |
| --- | --- |
| `npm test` | 102 files and 1,596 tests passed, three skipped; covered host action/token guards, malformed launch-setting recovery, result replay, same-value override/reset regressions, and the upstream overflow-menu contract. |
| `npm exec --yes --package=@biomejs/biome@2.5.13 -- biome check src resources` | Passed with warnings and informational diagnostics; no errors. |
| `npm run test:settings` | Passed all eight controls and MCP fields at both scopes, inherited/override/draft states, explicit saves/removal, local discard, failures, conflicts, bounded recovery, restart result recovery/replay, DOM status semantics, focus, CSP, and no discovery. |
| Settings layout matrix | Popup bounds and visible keyboard focus passed for 36 row-menu states and 18 Advanced menu layouts across light, dark, and high-contrast themes at widths 280, 360, 400, 650, 1100, and 1150. |
| `npm run test:rich-content` | Passed rich-content, interface, and lifecycle browser fixtures. |
| `xvfb-run -a npm run test:native -- 1.140.0` | Passed isolated trusted Extension Host checks, including native configuration lifecycle/scopes and fixture-only process workflows. |
| `xvfb-run -a npm run test:native -- 1.140.0 untrusted` | Passed Restricted Mode guards before Pi process launch. |
| `xvfb-run -a npm run test:native-ui -- 1.140.0 settings` | Passed native Settings and Pi Configuration UI checks on VS Code 1.140.0. |
| `xvfb-run -a npm run test:native-ui -- stable settings` | Passed the same checks on stable VS Code 1.143.0. |

#### Native UI coverage and limits

- **Extension Settings:** All 11 native `pi.*` controls, native arrays, User/Workspace save-on-edit, and scoped Reset.
- **Pi Configuration:** A separate singleton panel in three native themes, all eight Pi file fields at both scopes, inherited-to-draft editing, local discard, stable Save, scoped removal, keyboard focus, and hide/reveal draft recovery.
- **Navigation:** Passive Settings and Pi Configuration routes started no Pi process or model prompt.
  After one fixture-only Sidebar startup, title-menu checks verified adjacent ordered destinations, keyboard opening and Escape, the renamed cross-link, and no extra process or model request.

Host and browser fixtures covered restart outcomes and webview recreation, not live-provider restarts.
DOM status assertions do not test screen readers.
These results do not verify installed VSIX, Windows/macOS, remote-host, native virtual-workspace, live-provider, or external MCP behavior.
See [External handoff](#external-handoff) for outstanding checks and usability review.

#### Fixture correction and local evidence

A browser rerun exposed a race between synthetic recovery injection and current-document persistence.
The mock now holds injected host recovery for the next document.
Three consecutive pre-merge `npm run test:settings` runs passed, followed by a successful merged-source run.
See `/tmp/pi-configuration-usability/browser-settings-state-injection-race.log` for the failure and `browser-settings-repeat-{1,2,3}.log` in the same directory for the reruns.

Other captures and logs under `/tmp/pi-configuration-usability/`, outside Git:

- `before-project-inactive-inherited-1150x859.png` and `after-project-inactive-inherited-1150x859.png`: matching dark fixture views, Project scope, inherited Global values, inactive approval, 1150 × 859.
- `after-project-draft-360x859.png`: unsaved Project override with inherited Global source and explicit Save/Discard.
- `after-saved-override-360x859.png`: saved Project override marked inactive, with stable disabled Save.
- `after-stale-recovery-360x859.png`: retained stale draft with disabled Save and explicit Reload row.
- `native-{1.140.0,1.143.0}-{vscode-dark,vscode-light,vscode-high-contrast}.png`: native workbench captures in three themes on both versions.
- `browser-settings-final.log`, `native-settings-1.140.0-final.log`, and `native-settings-stable-final.log`: pre-merge browser and native UI command evidence.

Merged-source evidence:

- Unit tests and lint: `/tmp/pi-config-merge-npm-test.log` and `/tmp/pi-config-merge-biome.log`.
- Browser: `/tmp/pi-config-merge-settings.log` and `/tmp/pi-config-merge-rich.log`.
- Extension Host: `/tmp/pi-config-merge-native.log` and `/tmp/pi-config-merge-untrusted.log`.
- Native UI: `/tmp/pi-config-merge-ui-1.140.0.log` and `/tmp/pi-config-merge-ui-stable.log`.
- New native overflow captures: `/tmp/pi-settings-overflow-1.140.0.png` and `/tmp/pi-settings-overflow-1.143.0.png`.

These temporary files are not durable repository assets or proof of user acceptance.

### Historical evidence

These earlier checks do not validate the revised usability controls, host routes, or merged source.

#### Native dialogs and previous inline form

These checks predated the native Settings route and compact Pi Configuration layout.

- **Native dialogs:** Linux checks covered Quick Picks, passive MCP metadata, scoped writes and reset, dirty-buffer rejection, workspace aliases, and packaged behavior.
- **Inline form:** Offline model and host regressions and local Chromium fixtures covered explicit saves, scopes, inheritance, secret exclusion, stale drafts, recovery, keyboard focus, themes, and layout.
- The macOS arm64 Extension Host fixture exercised all eight controls at both scopes and MCP metadata inheritance on VS Code 1.140.0 and 1.143.0.
  It used the production form protocol and cold operation owner, disposable profiles and files, and no live provider or external MCP server.
- The default package test run failed with macOS temporary-directory aliases and concurrent fixtures.
  The documented canonical temporary-directory and single-worker workaround passed.
  The local VSIX build passed, and archive inspection confirmed the new host modules and bundled settings assets.
- The offline Pi 1.3.0 reference verified inherited tools and resources, direct/deferred/codemode/hidden and per-tool exposure, resource list/read, disabled and replacement ownership, connection errors, and focused read-only denial against local stdio fixtures.
  See [Integrated validation](native-parity-validation.md).

For the inline form, native webview interaction, Windows/Linux native behavior, remote hosts, packaged installation, live providers, and external MCP servers remained unverified.

#### Native Settings route and compact layout

- **Offline:** The macOS arm64 suite passed 1,466 tests across 99 files, with three skipped.
- **Browser:** The standalone Settings fixture passed native file scope and inheritance, explicit saves, action menus, stale recovery with field focus, migration and recovery bounds, safe projections, CSP, and 24 width/theme combinations.
  The rich-content suite also passed.
- **Extension Host:** Checks passed on VS Code 1.140.0 and stable 1.143.0.
  Separate Restricted Mode checks rejected untrusted execution.
- **Native UI:** Both versions passed checks for all 11 native settings, array edits, categories, User/Workspace save-on-edit, and scoped Reset.
  Checks of the singleton Pi Configuration panel covered three native themes, draft-only edits, keyboard actions, hide/reveal, explicit Save/focus, and Reset.
- **Packaging:** A default-concurrency attempt failed on an existing one-second RPC fixture timeout.
  The final local package and extracted bundled-runtime smoke check passed with a single test worker.
  No dependency versions changed; npm audit reported three existing development-only transitive advisories.

Unit tests covered virtual-workspace rejection, not a native virtual window.
This run did not cover the full Linux UI and annotation suites, Windows native behavior, actual remote-user scopes, Remote SSH/WSL/container, screen readers, live providers, or external MCP servers.

#### Upstream overflow menu

The Linux x64 offline suite passed 1,494 tests across 99 files, with three skipped.
Settings browser and rich-content checks passed.
Focused native Settings UI checks passed on VS Code 1.140.0 and 1.143.0 for direct adjacent menu entries, keyboard opening/Escape, no standalone settings gear, both destinations, and the renamed cross-link.
The command declarations used gear icons, but these native overflow menus displayed text labels without icons.
Passive settings routes started no Pi process.
Opening Sessions established one fixture-only startup baseline; menu actions added no process or model request.
Temporary menu captures used the same paths as the [merged-source captures](#fixture-correction-and-local-evidence).
Maintainer visual and usability review is separate from automated checks.

This change did not cover remote targets, native virtual workspaces, Windows/macOS, real screen readers, live providers, or installed-package UI.
Native UI checks from source do not verify an installed package.

### Upstream support limits

- Public upstream contracts are required for equivalent in-panel support for authoritative structured live MCP state, retry-enabled reads, applying general native settings and scoped models at runtime, and durable setter results.
- Interactive MCP authentication remains in Pi.
  Tests covered terminal ownership and recovery, not real sign-in, redirects, or provider-side cancellation.
  Local stdio fixtures are not external-server evidence.

## External handoff

1. **Product owner or requesting user: usability review**
   - Start with a tested implementation and the [before/after fixture captures](#fixture-correction-and-local-evidence).
   - Check whether value ownership, Save, discard, saved-override removal, and restart are understandable without detailed file help.
   - Record concrete task feedback; automated assertions cannot establish ease of use.
     User acceptance remains unverified; this review is not a mandatory release-approval gate.
2. **Maintainer with Windows/macOS, remote-host, and screen-reader access: additional coverage**
   - Start with passing local fixtures and the [recorded test matrix](#current-validation) for this change.
   - Check remote file-scope wording and actions, platform keyboard behavior, and screen-reader announcements without live provider requests.
   - Record evidence separately by operating system, remote target, and assistive technology.
     Windows/macOS, Remote SSH/WSL/container, and screen-reader behavior remain unverified for this change until recorded.
   - Local Linux, browser, and native results do not establish cross-platform, remote, screen-reader, or installed-package behavior.
3. **Live providers and external MCP servers** remain outside fixture validation.
   - Obtain explicit approval before a live-provider check and record its scope separately.
   - Do not present configured or fixture state as provider connectivity, credential validity, or current-session MCP connection evidence.
