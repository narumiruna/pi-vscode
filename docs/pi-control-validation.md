# Foreground control validation

At handoff, the control worktree had passed unit, browser, and isolated Pi checks but had not run the native fixtures.
Later integration results: [Native parity validation](native-parity-validation.md).
Current guidance: [requirements](../README.md#requirements), [development commands](development.md), and [security limits](security.md).

## Checked contract

The checks used the public declarations and implementation of `@earendil-works/pi-coding-agent` 1.3.0 as an external reference.
The Extension Host does not import Pi or depend on a second runtime.

### Commands and terminal UI

- Extension commands run before input handlers.
  A handled command does not require `agent_settled`.
- A command exception can produce `extension_error` even with a successful handled response.
  Handled status alone does not establish success.
- `get_commands` identifies command ownership by canonical resource path.
- RPC does not carry arbitrary terminal components, renderer callbacks, terminal input, overlays, or Pi theme changes.
  The accepted design uses terminal fallback instead of a PTY or a new component protocol.

### Session branches and reloads

- Fork and clone create separate sessions.
  Pi 1.3.0 includes abandoned user entries in both fork discovery and execution, despite the RPC reference's active-branch wording.
  Clone copies the selected active position.
- Navigating to a user entry selects its parent and returns the user text for a draft.
  Navigation without a summary does not, by itself, preserve the selected leaf across a process restart.
- An empty Pi session has an assigned path but no saved header.
  Resources can reload without a model call.
  Pi can reopen that path, but the session ID from before the first save is not durable.

## Deterministic checks

The worktree used Node.js 26.8.2 and a symlink to the main checkout's locked dependencies.
No dependencies were installed.

| Command | Result |
| --- | --- |
| `npm test` | Passed: 51 files, 451 tests passed, 3 skipped. |
| `npm exec --yes --package=@biomejs/biome@2.5.13 -- biome check src resources` | Passed with no errors, 474 warnings, and 17 informational diagnostics; no global lint cleanup. |
| `npm run test:rich-content` | Passed in Chromium: 72 interface layout cases, four image cases, eight foreground phases, and four themes. |

- **Unit tests:** Cases included discovery conflicts, handled responses, errors, timeouts, disconnects, refresh when a policy is missing, and stale approvals.
  Tests covered guards for busy state, queues, dialogs, trust, and virtual workspaces.
  They also covered branch identity and cancellation, canonical lock retention, restart, and uncertain terminal cleanup.
- **Ownership:** Metadata survives disposal and is restored before automatic startup.
  Unit tests reconstructed the host and verified that Return required confirmation and corrupt metadata did not resume an unknown session.
- **Browser tests:** Local reload owned its alias, and internal command metadata did not appear as composer commands.
  Stale branch drafts could not overwrite newer drafts.

### Isolated Pi reference

`node scripts/test-pi-control-reference.mjs <installed-pi-1.3.0>/dist/cli.js` passed with a minimal environment and explicit offline mode.
The script used an isolated temporary HOME, agent directory, working directory, and session files.
It discovered no extensions or MCP servers and used no provider credentials.
The script is neither an installed runtime dependency nor an automatic capability probe.

- **Reload:** Three reloads preserved session identity and history.
  Each exposed one command per packaged control, bridge, and policy resource without extension errors.
- **Fork and clone:** Fork accepted abandoned and first-turn user messages.
  Clone succeeded at a selected position and rejected a null leaf.
  Fixture history included images, compaction, and duplicate labels.
- **Navigation:** Navigation without a summary moved the leaf.
  A new process restored the persisted position, not that temporary selection.
- **Missing control:** The independent policy handled the input.
  No `agent_start` or model call occurred.
- **Empty session:** A separate fixture reloaded without a saved header and safely reopened the assigned unsaved path with a new, non-durable ID.

Reference result: `reloads=3`, `forkAbandoned=true`, `firstTurnFork=true`, `clone=true`, `emptyCloneRejected=true`, `navigationDurableWithoutNewEntry=false`, `missingControlBlocked=true`, `modelCalls=0`.

## Native and packaged checks still open at branch handoff

The handoff required the integration team to run the extended native fixtures after merging the shared runtime and sidebar changes.
Pending checks covered the native Extension Host and UI on minimum and current VS Code, untrusted and alias variants, package inspection, and the packaged native UI.

The worktree did not test remote hosts, Windows or macOS terminal behavior, assistive technology, real provider requests, real MCP servers, or authentication.
It used no live model or external service and performed no upload, installation, or release.

The checks did not inspect terminal descendants or establish that they stopped.
Uncertain cleanup still requires explicit inspection and a decision about process ownership.

## Integration notes

The original handoff specified these merge requirements:

- **Editor:** Replace the temporary runtime Set with the editor agent's registry of pending dialogs bound to their origin.
  Keep `hasPendingExtensionDialogs` and invalidate dialogs before transitions.
- **Widgets:** Merge the widget agent's `resetExtensionUi()` implementation.
  Call it before dispatching a reload or branch transition, never after the new `session_start` UI appears again.
- **Shell:** The shell agent can add public VERSION capability metadata to the existing permission and read-only discovery markers.
  Do not register duplicate markers or dispatch them as probes.

The handoff did not change or delete plan files.
Integrated checks stayed open pending separate evidence.

### Host method names

At handoff, the host methods were `initializeControlOwnership`, `withWorkspaceOperation`, `withForegroundOperation`, `reloadResources`, `restartResources`, `getSessionTree`, `chooseSessionBranch`, `branchSession`, `openInTerminal`, and `returnFromTerminal`.
The internal restart method later became `restartSessionProcess`.
The `pi.restartResources` command ID did not change.
See [Pi terminology](pi-terminology.md).
