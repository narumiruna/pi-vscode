# Native extension dialog validation

At handoff, the focused native UI check had passed on VS Code 1.106.0, but the full integration checks were pending.
Later integration results: [Native parity validation](native-parity-validation.md).
Current guidance: [requirements](../README.md#requirements), [development commands](development.md), and [security limits](security.md).

## Contract

Use the native multiline editor only for non-secret text.
It is not a secret store.
VS Code can retain untitled text in hot-exit backups, and the extension cannot guarantee backup deletion.

- Each use requires confirmation before the editor creates a document.
- Use **Submit** to send the text.
  **Save** does not submit it.
- To discard unsaved text, close the tab and choose **Don't Save**.
  If you cancel the close, the document stays open but inactive.

The implementation used Pi 1.3.0 public RPC extension UI records as its reference.
It added no Pi import, runtime dependency, or protocol probe and did not change the minimum version.

## Local evidence

The worktree used Linux, Node.js 26.8.2, and the locked dependencies.

| Command | Result |
| --- | --- |
| `npm test` | Passed: 51 files, 442 tests passed, 3 skipped; host and browser compilation and bundled asset build included. |
| `npm exec --yes --package=@biomejs/biome@2.5.13 -- biome check src resources` | Passed with no errors, 497 warnings, and 19 informational diagnostics; no automatic fixes. |
| `npm run test:rich-content` | Passed: renderer, CSP, lifecycle, and 72 interface layout cases across four themes; browser regressions only. |
| `xvfb-run -a npm run test:native-ui -- 1.106.0 editor` | Passed on the cached minimum VS Code build with a disposable workspace and profile, a deterministic Pi RPC fixture, and no provider call. |
| `git diff --check` | Passed. |

### Unit fixtures

- **Requests and responses:** Limits on prefill, results, and requests; duplicate IDs; a single response; failed writes; exact text and empty values.
- **Access:** Active-document guards, declining the per-use privacy prompt, overlapping permissions, and trust.
- **Lifecycle:** Cancellation with Stop, races between opening and timeout, delayed timer callbacks, disposal, origin replacement, and disconnect.

### Native multiline editor

The native fixture checked LF and CRLF in prefill and results, leading and trailing whitespace, tabs, empty submission, and the full edited revision.
It preserved Unicode line and paragraph separators by selecting **Ignore** at the VS Code unusual-line-terminators prompt.
The RPC fixture used only LF to delimit JSONL records so Unicode separators could not end a record.

The run covered keyboard Submit and Cancel, declining the privacy prompt, closing and discarding text, and local timeout.
It also checked rejection of actions on arbitrary documents, process exit, and reconnect.

### Native timed confirmation

The same run verified that users could review the full multiline Unicode text and explicitly approve it with the keyboard.
It also checked rejection of approval from unrelated documents and cleanup after timeout.

The fixture compared the text before and after API edits and native typing attempts to verify that it stayed unchanged.
For a content-provider document, `TextEditor.edit` can return `true` without changing the text.

## Checks still required after integration

The worktree handoff listed these checks for integration:

- Run the full native Extension Host and UI suites on minimum and current VS Code with the combined sidebar changes.
- Launch Restricted Mode separately.
  The branch had deterministic host trust guards but did not run this native check.
- Run alias and packaged variants where the combined changes require them.
  This branch did not change canonical workspace path handling or packaged Pi resources.

The worktree did not test Windows, macOS, remote hosts, screen readers, live providers, or actual hot-exit backup retention and deletion.
No plan was marked complete or removed on the basis of these checks.
