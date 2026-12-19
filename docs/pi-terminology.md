# Pi terminology

Use these mappings to distinguish Pi core APIs from the extension's wrappers, display types, and helper protocol.
The names follow the public `@earendil-works/pi-coding-agent` and `@earendil-works/pi-ai` contracts in Pi 1.3.0 where the concepts match.
The naming changes neither add an SDK dependency to the Extension Host nor change the supported Pi versions.

## Core terms and local boundaries

| Core concept | Extension name | Boundary |
| --- | --- | --- |
| `AgentSession.executeBash()`; `RpcClient.bash()` | `RuntimeRequests.executeBash()`; `PiRpcClient.bash()` | The host checks trust, read-only policy, ownership, and stale state for [direct shell](#direct-shell). |
| `BashResult`; `BashExecutionMessage` | `BashResultView`, `parseBashResultView()`, `formatBashExecutionText()` | The extension bounds and sanitizes the [displayed result](#presentation-and-metadata). |
| `AuthType` | `IsolatedPiAuthType` | The helper uses the same `api_key` and `oauth` values. |
| `AuthPrompt`; `AuthInteraction` | `IsolatedPiAuthPrompt`; `IsolatedPiAuthInteraction` | The helper exposes a subset of the protocol with different fields and callbacks, not the SDK interfaces. |
| Provider authentication metadata | `IsolatedPiProviderAuthSummary` | The [summary](#presentation-and-metadata) contains only IDs and available authentication types. |
| Public SDK calls in a separate process | `runIsolatedPiHelper()`, `IsolatedPiRequest`, `IsolatedPiResult`, `IsolatedPiHelperError` | These names belong to the extension's helper protocol, not Pi core. |
| `ModelRuntime`; `AgentSessionRuntime` | `modelRuntime`; `sessionRuntime` in the packaged helper | These variables hold the SDK classes. |
| Resource reload versus process restart | `reloadResources()`; `restartSessionProcess()` | A restart stops and starts the RPC process instead of reloading resources through the SDK. |
| Session JSONL and active-branch export | `ValidatedSessionJsonl`, `assertSessionJsonlWorkspace()`, `prepareActiveBranchExport()` | Parsed files and staged exports are not live sessions or `SessionManager` instances. |

### Direct shell

The host checks do not provide a sandbox or add an approval step.
Pi and installed extensions control tool and shell permissions.
Without a permission policy, commands can run without confirmation.
See [Direct shell](security.md#direct-shell) for the full contract.

### Presentation and metadata

- `BashResultView` represents a result for display, not the raw SDK result.
- `IsolatedPiProviderAuthSummary` describes authentication options, not a provider instance or an MCP `AuthProvider`.
- **Thinking** blocks display content from `ThinkingContent`, not hidden provider reasoning.

## Names that remain distinct

- **Runtime:** The extension’s [Runtime](../src/pi/runtime/index.ts) groups lifecycle, request, control and window operations separately from the SDK classes `ModelRuntime` and `AgentSessionRuntime`.
- **Transport:** `PiRpcClient` is the extension's bounded transport.
  Its launch, permission, and cleanup rules differ from those of the SDK's `RpcClient`.
- **Shared labels:** Keep **Direct shell**, **Sign In/Sign Out**, and **Global Pi/Project Pi**.
  Pi also uses these terms, and its public settings APIs use global and project scopes.
- **Queues:** **Steer** and **Follow-up** are composer actions that use Pi's steering and follow-up queues.
- **Sessions:** A session tree, a branch, a fork, and a clone are distinct concepts.
  The bounded tree in the UI is not the raw SDK `SessionTreeNode` type.
- **Extension concepts:** Checkpoints, Preview/Apply, ownership, and view state belong to the extension.

## Stable identifiers

Only internal TypeScript names and selected labels changed.
Command IDs such as `pi.restartResources`, configuration and storage keys, reserved command names, helper protocol fields, RPC records, event names, and resource filenames remain unchanged.
No data migration is needed.

## Public references

These paths refer to files in the installed packages, not to runtime imports in the Extension Host.

- Coding agent: `docs/sdk.md`, `docs/rpc-commands.md`, `docs/message-types.md`, and `docs/settings.md`.
- Coding agent declarations: `core/agent-session.d.ts`, `core/bash-executor.d.ts`, `core/agent-session-runtime.d.ts`, `core/model-runtime.d.ts`, and `modes/rpc/rpc-client.d.ts`.
- Pi AI declarations: `auth/types.d.ts`.
- Pi MCP declarations: `auth-provider.d.ts`.
