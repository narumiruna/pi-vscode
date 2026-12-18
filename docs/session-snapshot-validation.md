# Read-only session snapshot validation

At handoff, the snapshot regression tests and the combined auth-transfer SDK check had passed.
Native and packaged checks were pending.
Later integration results: [Native parity validation](native-parity-validation.md).
Current guidance: [requirements](../README.md#requirements), [development commands](development.md), and [security limits](security.md).

## Contract

The snapshot commit extended the control foundation at `40ee22d6117812b032172fa3cabf14fff8b2e351`.
Its scope was limited to the `session-location` action, its typed host adapter, and regression tests.
It added no general query endpoint, bridge mutation route, transcript response, UI reset, generation change, or resources-reloaded event.

Before transfer or upload, the host caller must hold its foreground operation.
It must revalidate the source bytes, canonical paths, session identity, active leaf, and entry digest.
The caller must check the active leaf separately from the digest.
A matching leaf alone is not sufficient.

## Passing checks

### Snapshot worktree

`npm test` passed in `/tmp/pi-parity-worktrees/session-snapshot`: 52 files, 458 tests passed, 3 skipped.
The worktree used Node.js 26.8.2, the exact committed control foundation, and a symlink to the main worktree's locked dependencies.
Husky stayed enabled.

The regression tests verified these outcomes:

- The authoritative directory differed from the resumed file's parent.
- Per-entry serialization for SHA-256 matched the expected bytes.
- The bounded response contained no entry bodies.
  The UI did not reset.
- Malformed results, wrong tokens, and unhandled results caused a disconnect without replay.
- Missing or shadowed commands caused rejection before dispatch.
- The snapshot operation failed closed when the entry count or serialized byte count exceeded its limit.

### Combined auth-transfer worktree

The public SDK runner passed against the explicitly selected local Pi 1.3.0 executable.
It opened a disposable external JSONL session for the same working directory.
The packaged command had to report that it handled the request.

The runner verified the canonical directory and the digest of all persisted entries, including abandoned branches.
It checked separately that the active leaf was among those entries and observed no `agent_start`.
The check used only disposable fixture data and changed no real credential store or external service.
See [authentication and transfer validation](auth-transfer-validation.md) in the companion auth commit for the exact command and related results.

## Integration and open checks

The handoff called for the snapshot commit to follow the control foundation.
The companion auth-transfer commit also required the native path resolver.
Its runtime wrapper and transfer controller use the snapshot adapter.
Neither commit alone provided end-to-end transfer.

The handoff assigned native checks on minimum and current VS Code to the integration team.
Untrusted, UI, alias, and packaged UI checks and VSIX inspection were also pending.
The worktrees did not test remote hosts, Windows, macOS, live authorization, provider calls, or uploads.
