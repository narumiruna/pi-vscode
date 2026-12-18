# Native annotation thread validation

## Current outcome

Production `vscode_annotate` adds read-only native comment threads below marked passages.
The `visible` result describes the text editor, not the thread.
VS Code comment visibility settings can hide the widget.

During thread expansion, replacement, or removal, VS Code can open the Comments panel or change the editor layout, visible range, or scroll position.
The user explicitly accepted these effects, so they no longer block production use.
The extension does not open documents or tabs, change selections, request focus, issue reveal or scroll commands, or override user settings.
Native controls follow VS Code behavior.
A removed Comments panel row cannot retain DOM focus.

The production fixture verified the collapsed default and the initial-state setting on Linux x64 with VS Code **1.140.0** and **1.143.0**.
The [earlier expanded-thread and prototype checks](#earlier-revised-validation) passed under the revised contract.
The [initial prototype runs](#historical-initial-gate) failed under the original contract.

The initial-state and revised-contract checks on Linux x64 used Node.js **26.8.2**, npm **11.19.1**, local Playwright Chromium, Xvfb, and disposable VS Code profiles.
Neither run installed or published an extension or used a live provider.
Unlike the Settings and rich-content browser checks, the native UI checks inspected the Electron workbench with fixture Pi responses.

## Initial-state setting validation

| Command | Result |
| --- | --- |
| `npm test` | Passed: **86 files, 1,327 passed, 3 skipped**, including compilation. |
| `npm run test:settings` | Passed: collapsed and expanded states, User and Workspace scopes, reset, inheritance, and existing Settings checks. |
| `npm run test:rich-content` | Passed: standalone browser renderer regressions. |
| `npm exec --yes --package=@biomejs/biome@2.5.13 -- biome check src resources` | Exit 0; no errors, **809 warnings and 24 informational diagnostics**. |
| `env -u ELECTRON_RUN_AS_NODE xvfb-run -a node scripts/test-native-ui.mjs 1.140.0 annotations` after compilation | Passed on the minimum version and with `stable`, which resolved to **1.143.0**. |
| Script syntax checks and `git diff --check` | Passed. |

The first minimum-version launch inherited `ELECTRON_RUN_AS_NODE` and failed before the UI started.
Removing that variable allowed the native check to run.

The production native fixture verified these behaviors:

- By default, threads start collapsed, with glyphs and highlights.
  Hovering shows literal text without expanding the thread.
  Clicking opens it.
- The Pi Settings page changes only the disposable Workspace override.
  Selecting the expanded state or resetting the setting affects replacement threads.
  Existing threads retain the user's choice to expand or collapse them across setting and tab changes.
- User settings remain byte-for-byte identical.
  Shared Comments settings and the Pi process identity do not change.

The existing production rendering, authorization, and cleanup checks also passed.
The Extension Host-only and separate prototype suites did not run again for this setting change.

The main unit, browser, rich-content, lint, and stable native logs used `/tmp/pi-annotation-settings-*.log`.
The runner removed the disposable native profiles.

## Earlier revised validation

This earlier run used the existing locked dependencies and tested expanded threads under the revised contract.
The logs record the actual VS Code version for the `stable` selector.

| Command | Result |
| --- | --- |
| `npm run compile` | Passed: host and browser TypeScript compilation and bundled renderer build. |
| `npm test` | Passed: **86 files, 1,320 passed, 3 skipped**. |
| `npm exec -- vitest run out/test/editorAnnotations.test.js` | Passed: **121 controller tests**. |
| `npm exec -- vitest run out/test/annotationTool.test.js` | Passed: **11 tool tests**. |
| `npm exec --yes --package=@biomejs/biome@2.5.13 -- biome check src resources` | Exit 0; no errors, **804 warnings and 24 informational diagnostics**. |
| `xvfb-run -a npm run test:native -- 1.140.0` | Passed: native Extension Host. |
| `xvfb-run -a npm run test:native -- stable` | Passed: native Extension Host on **1.143.0**. |
| `xvfb-run -a npm run test:native-ui -- 1.140.0 annotations` | Passed: production authenticated bridge and native UI. |
| `xvfb-run -a npm run test:native-ui -- stable annotations` | Passed: production native UI on **1.143.0**. |
| `xvfb-run -a npm run test:native-ui -- 1.140.0 annotation-prototype` | Passed under the revised contract. |
| `xvfb-run -a npm run test:native-ui -- stable annotation-prototype` | Passed under the revised contract on **1.143.0**. |
| `node --check scripts/annotation-native-fixture.mjs`; `git diff --check` | Passed. |

### Production coverage

- **Rendering:** Highlights appeared in code and Markdown, with threads below the last marked line, grouping at the same anchor, and entries in the Comments panel.
  Complete literal and multiline Chinese messages appeared without links, images, Markdown, or reply actions.
- **Editor state:** Checks covered inactive tabs, collapse retention after tab changes, four themes, files without a trailing newline, and the modified side of a diff.
  Source editor focus, selections, tabs, buffers, and files stayed intact.
- **Authorization and cleanup:** The extension rejected forged and stale requests.
  Cleanup cases included edits, Undo, closing the last tab, empty replacement, manual clear, resource reload, session clone, disconnect, and client replacement.

### Prototype and fixture limits

The separate test-owned prototype checked native collapse and reopening, replacement and removal, Chinese text wrapping in a narrow editor, and controller disposal.
It did not validate production authorization or runtime lifecycle handling.

The fixtures compared source tabs, active editor, selections, versions, dirty state, and complete buffer and file text.
They deliberately excluded visible ranges and pixel geometry.
Source editor snapshots omitted VS Code-owned `comment://` input editors.
Explicit fixture navigation represented user inspection, not production behavior.
The fixtures checked focus during disposal from the source editor, not from the panel row being removed.

The local logs were outside source control at `/tmp/pi-annotation-revised-*.log`.
The prototype saved screenshots before and after expansion in the system temporary directory as `pi-annotation-prototype-<selector>-annotations-prototype-{before,expanded}.png`.
The runner removed the disposable workspaces and profiles.

## Historical initial gate

The original no-navigation assertion failed on Linux arm64 with Xvfb.
VS Code **1.140.0** and **1.143.0** both opened the previously hidden Comments panel automatically.
Editor geometry and visible ranges changed.
Placement below the anchor, literal and Chinese text, and duplicate-anchor ordering passed before the failure.
Neither run reached the later native scenarios.

The initial draft stopped production integration and retained only a test-owned prototype.
The design revision removed the blocker, but the original runs remain failures.
The revised fixtures ran separately.

Initial local verification used two environments:

- **macOS arm64:** Node.js 26.10.0 and npm 11.19.1.
  The serial full suite passed: **87 files, 1,297 tests, 3 skipped**.
  Runs with default concurrency had unrelated RPC and fixture timing failures.
- **Linux arm64 container:** Node.js 24.18.1 and npm 11.16.0.

The initial locked install reported three dependency advisories.
The feature did not change dependencies or RPC timing.

## Remaining validation handoff

- Maintainers must check native rendering and cleanup on macOS, Windows, and remote hosts.
  Local Linux Extension Host checks do not establish remote behavior.
- Accessibility reviewers must check native keyboard and screen-reader behavior and coexistence with another comment provider.
- The checks did not cover all combinations of comment visibility settings.
  The extension must not override those settings.

The handoff reported no package installation, publication, or live-provider test.
The remaining platform and usability checks are separate from the resolved Comments panel issue.
