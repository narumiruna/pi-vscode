# Pi for VS Code

Use your existing [Pi](https://pi.dev) providers, models, and tools in VS Code.
Ask about code in the Sidebar, an editor session, or native `@pi` chat.

**Permission boundary:** Focused edits use a read-only policy to generate proposals and require explicit **Apply**.
Ordinary agent sessions can run tools and change files without **Preview** or **Apply**.
Pi and installed extensions control tool and shell permissions.
Without a permission policy, actions can run without confirmation.

[Install](#install) · [Get started](#get-started) · [Workflows](#focused-workflows) · [Settings](#settings) · [Security](#security-and-limits) · [Documentation](#documentation)

## See the workflow

### Attach context and ask

![Pi sidebar with a sample file attachment and a question ready to send](resources/screenshots/attach-and-ask.png)

Choose **Attach** and inspect the captured context before sending your question.
To add multiple code selections, run **Pi: Ask About Selection** for each one.
The selection goes to the last Pi conversation you selected in the Sidebar or an editor tab.
Focus returns to its composer without sending or replacing your draft.

### Review a focused edit

![Pi sidebar with a sample edit proposal, Preview available, and Apply disabled until preview](resources/screenshots/review-proposal.png)

Select code, run **Pi: Modify Selection (Preview)**, describe the change in the Sidebar, and choose **Send**.
Use **Choose Hunks** if needed, then **Preview** to review the selected changes.
Choose **Apply** only after all selected diffs open.

The screenshots use offline sample data.
They do not show a live provider response or the native diff editor.

## Requirements

1. VS Code **1.146.0 or newer**.
2. A configured [Pi](https://pi.dev) provider for model requests.
3. A trusted, file-backed workspace for process-launching and mutation workflows.

Bundled Pi requires no separate Pi or Node.js installation.
Configure your provider on the workspace Extension Host, including in Remote SSH, WSL, and container windows.
Extension releases update bundled Pi, not your external installation.

To use bundled Pi after an upgrade, check for `pi.executablePath` overrides, including a saved `pi` command.
Reset removes only the selected scope's override.
See [Runtime selection and recovery](docs/user-guide.md#runtime-selection-and-recovery) and [Windows process launches](docs/user-guide.md#windows-process-launches).

No external Pi version range has been verified for chat or focused edits.
If your version does not support the [authentication helper](docs/user-guide.md#provider-authentication), use Pi's own authentication flow.
For resource reload and session-tree controls, see the [Pi 1.10.0 checks, earlier runtime evidence, and platform limits](docs/bundled-runtime-validation.md).

## Install

The extension ID is `narumi.narumi-pi`.
If the old `narumi.pi-coding-agent-vscode` extension is installed, complete the [upgrade steps](#upgrade-from-the-old-extension-id) first.

1. Open [Pi on Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=narumi.narumi-pi) and choose **Install**, or find `narumi.narumi-pi` in VS Code's Extensions view.
2. Run **Developer: Reload Window** after installation or an update.

If the VS Code `code` command is available, you can install from a terminal instead:

```sh
code --install-extension narumi.narumi-pi
```

Marketplace installation does not require `curl` or a POSIX shell.
For manual VSIX installation or the optional release script, see [installation alternatives](docs/user-guide.md#installation-alternatives).

## Get started

1. Open your project and run **Pi: Open Sessions** from the Command Palette.
   Choose a saved session or start a new one from the Sessions composer.
   You can start a new session even if Pi has not yet created a session directory for this project.
2. Choose **Attach** to add context.
   Use **Attach → View attachments** to inspect or redact it.
3. Choose a model and thinking level, enter your request, and send it.

To review changes before applying them, [request a focused edit](#review-a-focused-edit).
For shortcuts, see [slash commands](docs/user-guide.md#focused-workflows), [editor actions](docs/user-guide.md#editor-actions), and [session switching](docs/user-guide.md#switch-sessions).

### Concurrent Sidebar sessions

Use **Pi: Switch Session** to work in another conversation while a request runs.
Like Pi’s `/resume`, the Sidebar shows the session name or the first user message with text.
Editor actions, review, repair, debugging, and terminal handoff use the current conversation.
Switching sessions does not move work already in progress.
You can close any Sidebar conversation, including the first one.
Closing the last one returns to **Sessions** without starting a replacement process.
If the active request changes while Pi checks a queued instruction, Pi does not send it to the new request.
If Pi blocks a draft after replacing the session, verify the session and clear the retained text before sending.

See the [status icon legend](docs/user-guide.md#concurrent-sidebar-sessions) or use a screen reader to hear a session's status.
**Completed** means the request finished, not that the answer or file changes are correct.
See [Sidebar validation](docs/feature-matrix.md#concurrent-sidebar-sessions) for earlier checks and limits.

### Concurrent editor sessions

Run **Pi: New Concurrent Session** to work in a separate editor tab.
Concurrent Sidebar and editor sessions share workspace files, Pi credentials, configuration, and storage.
They are not isolated.
Concurrent changes can prevent checkpoint restoration.

If Pi cannot verify cleanup, inspect and stop remaining processes before reloading the window.
After closing a panel and verifying cleanup, resume its saved session through the Sidebar.
See [concurrent editor sessions](docs/user-guide.md#concurrent-editor-sessions) for ownership and recovery limits.

[Earlier editor-session checks](docs/feature-matrix.md#earlier-editor-session-validation) included offline host and Chromium tests.
A focused VS Code 1.146.0 test on macOS stopped one session while another continued.
Those checks did not cover concurrent Sidebar sessions or the shared session limit.
Other platforms, remote hosts, reload, and live providers require separate checks.

## Focused workflows

| Task | Entry point |
| --- | --- |
| Review Git changes | **Pi: Review Changes**, then **Pi: Show Review Findings**. |
| Review staged changes | **Pi: Review Staged Changes**, then **Pi: Show Staged Findings**. [Review again](docs/user-guide.md#review-changes) if the review session restarts. |
| Repair diagnostics | **Pi: Fix Workspace Diagnostics (Preview)**. |
| Repair a failed test | **Pi: Repair Failed Test (Preview)**. |
| Ask about paused Node.js values | **Pi: Ask Debug Context**. |
| Open a separate Git worktree | **Pi: New Worktree in New Window** in a local, trusted Git workspace. |
| Import isolated-agent results | **Review Results → Apply Selected** on an inactive worktree agent. |
| Recover files without rewinding Git | **More… → Request Checkpoints** (memory only). |

See [workflow instructions and limits](docs/user-guide.md#focused-workflows) and the [feature matrix](docs/feature-matrix.md).

[Temporary passage annotations](docs/user-guide.md#temporary-passage-annotations) do not change source files.
VS Code may open the Comments panel and change the editor layout or scroll position.

## Settings

1. Use **Pi: Extension Settings** for [VS Code settings](docs/user-guide.md#settings).
   Enable `pi.approveProjectResources` only for project-local Pi resources you trust.
2. Use **Pi: Pi Configuration** for [native Pi settings and MCP servers](docs/user-guide.md#native-pi-settings-and-mcp).
   In a multi-root workspace, **Project Pi** refers to the first workspace folder.

**Save** changes Pi files, not running sessions.
It does not approve project resources or connect MCP servers.
Use **Restart Pi…** to load saved settings in the current session.
Resumed-session values and VS Code launch overrides can still take precedence.

## Security and limits

Ordinary agent sessions are not a sandbox.
Preview checks do not protect unrelated tool calls.
Review worktree imports, test commands, and checkpoint restores before you approve them.

The selected provider receives prompts and approved context under its own data policy.
Inspect attachments before sending.
Sensitive-filename warnings are best-effort.

[JSONL export](docs/user-guide.md#session-transfer-and-sharing) saves only the active branch.
Do not rely on it to back up the entire session tree.

**Stop** or process exit does not prove that every detached process stopped.
Inspect remaining work before repeating an uncertain command.

Choose **Show Output** on a diagnostic notice to open **Output → Pi**.
Use VS Code's log-level controls for Debug or Trace command timing.
Log files can outlive the window.
Review them before sharing.

Decoding and parsing large history responses can increase memory use and pause the Extension Host.

Read [Security and Privacy](docs/security.md) for trust and logging boundaries, and [operational limits](docs/user-guide.md#security-and-limits) for attachment, review, repair, and history bounds.

## Upgrade from the old extension ID

Do not keep both extension IDs installed.
Stop old work and preserve sessions and worktree results before removing the old extension.
Follow the [complete migration instructions](docs/user-guide.md#upgrade-from-the-old-extension-id), including settings and bridge identifier changes.
Persistent Pi session files remain separate from VS Code extension state.

## Documentation

1. [User guide](docs/user-guide.md): conversation controls, session transfer, authentication, rendering, and operational limits.
2. [Extension bridge](docs/user-guide.md#extension-bridge): editor tools in sidebar sessions, concurrent editor sessions, and terminal handoffs.
3. [Pi terminology](docs/pi-terminology.md): Pi core and extension naming boundaries.
4. [Development and release](docs/development.md): builds, tests, screenshot capture, validation limits, and publishing.
   You can run the offline tests without installing or publishing the extension.
5. [Issues](https://github.com/narumiruna/pi-vscode/issues): report defects and request changes.

## License

[MIT](LICENSE)
