import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type * as vscode from "vscode";
import type { PiRpcClient, PiRpcEvent } from "../pi/rpc";
import type { PiRuntimeState } from "../pi/runtime";
import { hasOperation } from "../workspace/operations";
import { installVscodeMock } from "./vscodeMock";

const mock = installVscodeMock();
afterAll(() => mock.restore());

for (const outcome of ["success", "cancelled", "switch-failed", "refresh-failed", "wrong-session"] as const) {
  test(`import activation ${outcome} stays in captured ownership and reconciles without replay`, async () => {
    const root = await realpath(await mkdtemp(path.join(tmpdir(), "pi-runtime-import-")));
    const target = path.join(root, "import.jsonl");
    await writeFile(target, `${JSON.stringify({ type: "session", cwd: root })}\n`);
    mock.workspace.workspaceFolders = [{ uri: mock.Uri.file(root) }];
    const { createVscodeRuntime } = require("../runtimeHost") as typeof import("../runtimeHost");
    const runtime = createVscodeRuntime({
      extensionUri: mock.Uri.file(process.cwd()),
      workspaceState: { get: () => undefined, update: async () => {} },
      environmentVariableCollection: { clear() {} },
    } as unknown as vscode.ExtensionContext);
    const internal = runtime as unknown as {
      client: PiRpcClient;
      state: PiRuntimeState;
      control: { clientStarted(): void };
      activateImportedSession(client: PiRpcClient, target: string, assertCurrent: () => Promise<void>): Promise<void>;
      refreshState: (catalog: boolean, strict?: boolean) => Promise<void>;
    };
    const events: PiRpcEvent[] = [];
    runtime.onEvent((event) => events.push(event));
    const order: string[] = [];
    let switches = 0;
    let running = true;
    const client = {
      get isRunning() {
        return running;
      },
      getState: async () => ({ sessionId: "old", sessionFile: path.join(root, "old.jsonl") }),
      switchSession: async (destination: string) => {
        assert.equal(destination, target);
        assert.equal(hasOperation(root), true);
        switches++;
        order.push("switch");
        assert.equal(events.at(-1)?.type, "extension_ui_reset", "old dialogs must reset before switch");
        if (outcome === "switch-failed") throw new Error("fixture failure");
        return { cancelled: outcome === "cancelled" };
      },
      onEvent: () => ({ dispose() {} }),
      stop: async () => {
        running = false;
      },
    } as unknown as PiRpcClient;
    internal.client = client;
    internal.state = {
      ...runtime.currentState,
      sessionId: "old",
      sessionFile: path.join(root, "old.jsonl"),
      connected: true,
    };
    internal.control.clientStarted();
    internal.refreshState = async (_catalog, strict) => {
      assert.equal(hasOperation(root), true);
      order.push(strict ? "refresh-strict" : "refresh-recovery");
      if (outcome === "refresh-failed" && strict) throw new Error("catalog failure");
      if (outcome !== "cancelled" && outcome !== "switch-failed")
        internal.state = {
          ...internal.state,
          sessionId: "imported",
          sessionFile: outcome === "wrong-session" ? "wrong.jsonl" : target,
        };
    };
    try {
      await assert.rejects(
        internal.activateImportedSession(client, target, async () => {}),
        /no longer owns/,
      );
      const action = () => runtime.withSessionTransfer("import", (transfer) => transfer.activate(target));
      if (outcome === "success") {
        await action();
        assert.equal(events.at(-1)?.type, "session_imported");
        assert.deepEqual(order, ["switch", "refresh-strict"]);
      } else {
        await assert.rejects(action());
        assert.ok(!events.some((event) => event.type === "session_imported"));
        assert.equal(order.at(-1), "refresh-recovery");
      }
      assert.equal(switches, 1, "uncertain or cancelled activation must not be replayed");
      assert.equal(runtime.currentState.busy, false, "operation ownership must be released");
      assert.equal(hasOperation(root), false);
    } finally {
      runtime.dispose();
      await rm(root, { recursive: true, force: true });
    }
  });
}

test("late transfer callbacks cannot borrow a later foreground operation on the same client", async () => {
  mock.workspace.workspaceFolders = [{ uri: mock.Uri.file(process.cwd()) }];
  const { createVscodeRuntime } = require("../runtimeHost") as typeof import("../runtimeHost");
  const runtime = createVscodeRuntime({
    extensionUri: mock.Uri.file(process.cwd()),
    workspaceState: { get: () => undefined },
    environmentVariableCollection: { clear() {} },
  } as unknown as vscode.ExtensionContext);
  const internal = runtime as unknown as {
    client: PiRpcClient | undefined;
    control: { clientStarted(): void };
  };
  const getState = vi.fn(async () => ({}));
  const exportHtml = vi.fn(async (output: string) => output);
  const client = { isRunning: true, getState, exportHtml };
  internal.client = client as unknown as PiRpcClient;
  internal.control.clientStarted();
  try {
    const previous = await runtime.withSessionTransfer("prepare import", async (transfer) => transfer);
    await assert.rejects(previous.assertCurrent(), /expired/);
    await runtime.withSessionTransfer("export", async (current) => {
      const reads = getState.mock.calls.length;
      await assert.rejects(previous.snapshot(null), /expired/);
      await assert.rejects(previous.activate("old.jsonl"), /expired/);
      await assert.rejects(previous.exportHtml("old.html"), /expired/);
      assert.equal(getState.mock.calls.length, reads);
      const cancelled = new AbortController();
      getState.mockImplementationOnce(async () => {
        cancelled.abort();
        return {};
      });
      await assert.rejects(current.snapshot(null, cancelled.signal), /cancelled/);
      assert.equal(await current.exportHtml("new.html"), "new.html");
      internal.client = { ...client } as unknown as PiRpcClient;
      await assert.rejects(current.exportHtml("replacement.html"), /expired/);
    });
    assert.deepEqual(exportHtml.mock.calls, [["new.html"]]);
  } finally {
    internal.client = undefined;
    runtime.dispose();
  }
});

for (const role of ["sidebarSession", "editorSession"] as const) {
  test(`${role} cannot start a transfer without workspace trust`, async () => {
    const { createVscodeRuntime } = require("../runtimeHost") as typeof import("../runtimeHost");
    const context = {
      extensionUri: mock.Uri.file(process.cwd()),
      workspaceState: { get: () => undefined },
      environmentVariableCollection: { clear() {} },
    } as unknown as vscode.ExtensionContext;
    const runtime = createVscodeRuntime(context, undefined, { [role]: true });
    const trusted = mock.workspace.isTrusted;
    mock.workspace.isTrusted = false;
    try {
      const action = vi.fn(async () => {});
      await assert.rejects(runtime.withSessionTransfer("import", action), /trusted workspace/);
      assert.equal(action.mock.calls.length, 0);
    } finally {
      mock.workspace.isTrusted = trusted;
      runtime.dispose();
    }
  });
}

test("history reads reject active execution before and after the RPC response", async () => {
  const { createVscodeRuntime } = require("../runtimeHost") as typeof import("../runtimeHost");
  const runtime = createVscodeRuntime({
    extensionUri: mock.Uri.file(process.cwd()),
    environmentVariableCollection: { clear() {} },
  } as unknown as vscode.ExtensionContext);
  const internal = runtime as any;
  internal.ensureStarted = async () => {};
  let reads = 0;
  internal.client = {
    isRunning: true,
    onEvent: () => ({ dispose() {} }),
    stop: async () => {},
    getMessages: async () => {
      reads++;
      internal.state.busy = true;
      return [{ role: "assistant", content: "stale" }];
    },
  };
  try {
    internal.state.busy = true;
    await assert.rejects(runtime.getMessages(), /Wait for Pi execution/);
    assert.equal(reads, 0);
    internal.state.busy = false;
    await assert.rejects(runtime.getMessages(), /active execution/);
    assert.equal(reads, 1);
  } finally {
    runtime.dispose();
  }
});

test("history from a replaced client cannot be applied to the current session", async () => {
  const { createVscodeRuntime } = require("../runtimeHost") as typeof import("../runtimeHost");
  const runtime = createVscodeRuntime({
    extensionUri: mock.Uri.file(process.cwd()),
    environmentVariableCollection: { clear() {} },
  } as unknown as vscode.ExtensionContext);
  const internal = runtime as unknown as { client: PiRpcClient | undefined; ensureStarted(): Promise<void> };
  internal.ensureStarted = async () => {};
  const oldClient = {
    isRunning: true,
    getMessages: async () => {
      internal.client = undefined;
      return [{ role: "user", content: "old private data" }];
    },
  } as unknown as PiRpcClient;
  internal.client = oldClient;
  try {
    await assert.rejects(runtime.getMessages(), /expired client or session/);
  } finally {
    runtime.dispose();
  }
});
