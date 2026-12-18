# Thinking transcript validation

At handoff, the thinking transcript worktree had passed unit and browser checks, but native UI runs were still pending.
Later integration results: [Native parity validation](native-parity-validation.md).
Current guidance: [requirements](../README.md#requirements), [development commands](development.md), and [security limits](security.md).

## Protocol and boundaries

The checks used the installed Pi 1.3.0 public documentation and matching exported declarations.
The reference documents were `docs/json.md`, `docs/message-types.md`, `docs/rpc.md`, and `docs/rpc-commands.md`.
This did not change the Pi minimum version or add a runtime dependency.
The Extension Host does not import a Pi package.

- **Content:** The presentation adapter does not retain redacted text or opaque signatures.
  Thinking stays separate from answer extraction, prompt construction, images, and edit proposals.
- **Storage:** The extension keeps thinking only in memory and recovers it from Pi history, not VS Code workspace storage.
  Existing cached messages remain valid.
- **Disclosure state:** The extension does not save the user's choice to expand or collapse a block.
  Without timestamps, replacing history can reset that choice.

## Executed checks

The Linux worktree used Node.js 26.8.2 and the shared, previously installed dependencies.
The checks used no live provider and involved no package installation, authentication, upload, or release.

| Command | Result |
| --- | --- |
| `npm test` | Passed: 51 files, 426 tests passed, 3 skipped; host and browser TypeScript compilation and bundled renderer build included. |
| `npm exec --offline --yes --package=@biomejs/biome@2.5.13 -- biome check src resources` | Passed with no errors, 471 warnings, and 17 informational diagnostics; the offline run used the cached pinned package. |
| `npm run test:rich-content` | Passed: existing interface, rich-content, CSP, and lifecycle checks plus the new thinking browser fixtures. |
| `node --check scripts/fixtures/native-pi.cjs` | Passed. |
| `node --check scripts/fixtures/thinking.cjs` | Passed. |
| `node --check scripts/test-native-ui.mjs` | Passed. |
| `node --check scripts/test-rich-content.mjs` | Passed. |
| `node --check scripts/thinking-fixture.mjs` | Passed. |
| `git diff --check` | Passed. |

### Unit and process fixtures

Unit fixtures covered multiple indexed blocks, replacement by the authoritative end result, thinking-only and redacted responses, and absent signatures.
They checked malformed and oversized content, control characters, HTML, and character and block limits.
They also covered tools, retry, abort, settlement, process exit, session changes, and stale history responses.

An isolated Node.js subprocess ran the native Pi fixture and verified history recovery in a replacement fixture process.
This was not a VS Code Extension Host check.

### Browser fixtures

The fixtures used the real sidebar document and bundled renderer with simulated VS Code IPC.
They verified these behaviors:

- Enter and Space expand or collapse thinking.
  Layout checks covered four theme classes and 200-pixel panels.
- HTML-like thinking content stays inert, and signatures do not appear.
- Live updates preserve disclosure state and focus.
  Readers who scroll away from the bottom retain their position.
- Updates work in connected and disconnected states.
  Replacing history does not duplicate content.

## Pending integration checks

The shared native UI harness included disclosures for streamed thinking, authoritative history replacement, keyboard access, and thinking-only and redacted content.
It also included recovery from fixture history after a real window reload.
The handoff listed these commands for the integration team to run on minimum and current VS Code after merging the other sidebar branches:

1. `xvfb-run -a npm run test:native-ui -- 1.106.0`
2. `xvfb-run -a npm run test:native-ui -- stable`

The thinking-level picker and Settings page were unchanged, so their separate browser checks did not apply.
No VS Code API, trust, canonical-path, bridge, packaged resource path, or dependency contract changed.
Alias, Restricted Mode, and packaged checks were part of the broader integration plan where applicable.

The worktree did not verify remote hosts, Windows or macOS UI, assistive technology, live providers, or packaged VSIX behavior.
Pending checks did not establish plan completion or platform support.

## Integration notes

The handoff specified these merge requirements:

- Preserve indexed `contentIndex` values when merging event fixtures.
  The queued-delivery host fixture and native tool fixture both included that public field.
- Keep the thinking browser call in `test-rich-content.mjs`.
- Keep the native thinking scenario at the end of `test-native-ui.mjs`.
  The native fixture writes only disposable fixture history.

The feature and aggregate plans stayed unchanged and open pending native integration evidence.
