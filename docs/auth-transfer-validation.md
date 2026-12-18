# Provider authentication and session transfer validation

At handoff, the auth-transfer worktree had passed fixture and SDK checks, but native and packaged checks were still pending.
Later integration results: [Native parity validation](native-parity-validation.md).
Current guidance: [requirements](../README.md#requirements), [development commands](development.md), and [security limits](security.md).

## Contract

The supported reference was Pi 1.3.0, loaded from the configured executable through the public extension loader and public package root.
The runtime does not depend on an installed SDK path.
The VS Code 1.106 baseline required a Node workspace Extension Host and a trusted, file-backed workspace.

- **Authentication:** Private configuration prompts for some providers can require Pi's terminal UI.
  This change added no terminal fallback for authentication.
- **Sharing:** GitHub sharing requires the separate `gh` CLI.
  A non-public gist is not confidential storage: anyone with the link can read it.
  Radius sharing was blocked because no public artifact-upload contract was established.
- **Recovery:** Cancellation or uncertain completion never triggers a retry of authentication, session switching, or upload.
  The extension does not delete retained import copies to undo an operation.

## Passing checks in the auth-transfer worktree

The worktree used Node.js 26.8.2 and the existing locked dependencies through the main worktree's `node_modules` symlink.
No dependencies or installations changed.

| Command | Result |
| --- | --- |
| `npm test` | Passed: 56 files, 487 tests passed, 3 skipped; compilation and bundled browser asset build included. |
| `npm exec --yes --package=@biomejs/biome@2.5.13 -- biome check src resources` | Passed with no errors, 514 warnings, and 20 informational diagnostics; not a clean lint result. |
| `npm run test:rich-content` | Passed: 72 layout cases, 4 image cases, 8 phases, and four themes. |

Unit tests covered the helper protocol, fake authentication, transfer validation, command approval, and retained imports.
Regression cases covered stale history, changed content at the same leaf, the canonical session directory, and snapshot queries.
The browser fixtures checked keyboard controls, status announcements, rich rendering, and asynchronous lifecycle behavior, not native authentication or transfer dialogs.

### Isolated SDK and RPC checks

The following command passed with disposable directories and fixture data.
It tested only the specified local reference:

`node scripts/test-isolated-sdk.mjs /home/narumi/.bun/install/global/node_modules/@earendil-works/pi-coding-agent/dist/cli.js`

- **Discovery:** Static provider discovery left the synthetic credential file in the selected store unchanged.
- **Transfer:** Export included active leaf `b` and excluded abandoned leaf `c`.
  Import through the public runtime included the complete tree and Pi initialization metadata.
  The helper preserved the source bytes through export and import.
- **Snapshot:** The same command started an isolated, ordinary RPC process with the packaged control and an independent read-only gate.
  After it resumed an external file for the same working directory, `getSessionDir()` differed from the file's parent.
  The read-only command returned a handled, bounded response with the location and SHA-256 digest.
  The digest matched all parsed, persisted entries, including abandoned branches.
  The runner verified the active leaf separately.
  No `agent_start` occurred.

The runner used no real authentication or server and made no provider request, model call, upload, or write to an external credential store.

## Dependency overlays and commit integration

Tests used the control foundation at `40ee22d6117812b032172fa3cabf14fff8b2e351` and the native path resolver series ending at `4358176`.
The auth commits excluded temporary copies, `.control-overlay`, generated output, `node_modules`, and `.husky/_`.
Husky stayed enabled.

The auth commit included only the runtime wrappers for import, history, and snapshots, not a copy of the control foundation.
The separate snapshot commit changed the packaged control resource and adapter against that foundation.
See [Read-only session snapshot validation](session-snapshot-validation.md).

The handoff specified this merge order:

1. Integrate the control foundation and native path resolver dependencies.
2. Integrate the auth and snapshot commits together.
3. Reconcile the shared manifest, sidebar, activation, and native test registrations with the independent feature changes.
   Do not replace entire files.

## Required checks not run here

The handoff assigned the following checks to integration:

- Run the native Extension Host and UI checks on minimum and current VS Code, plus Restricted Mode, alias, and packaged UI checks.
  `src/test/nativeAuthTransfer.ts` supplied deterministic command and helper fixtures, not full native dialog coverage.
- Package the VSIX and inspect its contents.

The worktree did not test Windows, macOS, or remote authorization.
It did not exercise real approvals through a browser, provider, or device, synchronize credentials, or perform real uploads.
The fixtures did not establish native support for every provider.
The thinking picker and Settings page were unchanged, so their separate browser checks did not run.

At handoff, the feature plans were unchanged and open pending successful integration checks or explicit acceptance of the support limits.
