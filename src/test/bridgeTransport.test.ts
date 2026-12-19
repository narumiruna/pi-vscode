import assert from "node:assert/strict";
import net from "node:net";
import { createInterface } from "node:readline";
import {
  type BridgeOperations,
  createBridge,
  maxBridgeLineBytes,
  vscodeAnnotationTokenEnvironmentKey,
  vscodeBridgePortEnvironmentKey,
  vscodeBridgeTokenEnvironmentKey,
} from "../pi/bridge";

function connect(environment: NodeJS.ProcessEnv, method: string, params = {}) {
  const socket = net.createConnection({ host: "127.0.0.1", port: Number(environment[vscodeBridgePortEnvironmentKey]) });
  const lines = createInterface({ input: socket })[Symbol.asyncIterator]();
  const token = environment[vscodeBridgeTokenEnvironmentKey];
  socket.write(`${JSON.stringify({ id: "test", token, method, params })}\n`);
  return {
    socket,
    async read() {
      const line = await lines.next();
      assert.equal(line.done, false);
      return JSON.parse(line.value);
    },
  };
}

async function request(environment: NodeJS.ProcessEnv, method: string, params = {}) {
  const connection = connect(environment, method, params);
  try {
    return await connection.read();
  } finally {
    connection.socket.destroy();
  }
}

const operations: BridgeOperations = {
  editorContext: () => ({ editor: "fixture" }),
  openFile: async () => assert.fail("unexpected file open"),
  codeContext: async () => assert.fail("unexpected provider query"),
  notify: () => assert.fail("unexpected notification"),
};

test("each bridge authenticates requests and subscriptions before routing", async () => {
  const first = createBridge(operations);
  const second = createBridge(operations);
  try {
    const environment = await first.start();
    const other = await second.start();
    assert.equal(environment[vscodeAnnotationTokenEnvironmentKey], undefined);
    const stale = { ...environment, [vscodeBridgeTokenEnvironmentKey]: other[vscodeBridgeTokenEnvironmentKey] };
    for (const method of ["context", "subscribe", "annotate"]) {
      const denial = await request(stale, method);
      assert.equal(denial.ok, false);
      assert.match(denial.error, /authentication failed/);
    }
    assert.equal(first.broadcast("sample", {}), 0);
    for (const method of ["executeCommand", "write", "annotationOrigin", "annotate"]) {
      const denial = await request(environment, method);
      assert.equal(denial.ok, false);
      assert.match(denial.error, /Unsupported/);
    }
    assert.deepEqual(await request(environment, "context"), { id: "test", ok: true, result: { editor: "fixture" } });
    const subscription = connect(environment, "subscribe");
    try {
      assert.deepEqual(await subscription.read(), { id: "test", ok: true, result: { connected: true } });
      assert.equal((await subscription.read()).event, "bridge.connected");
      assert.equal(second.broadcast("sample", {}), 0);
      assert.equal(first.broadcast("sample", { n: 1 }), 1);
      assert.deepEqual(await subscription.read(), { type: "event", event: "sample", data: { n: 1 } });
    } finally {
      subscription.socket.destroy();
    }
  } finally {
    first.dispose();
    second.dispose();
  }
});

test("the bridge bounds host responses and validates parameters before editor calls", async () => {
  const notify = vi.fn();
  const bridge = createBridge({
    ...operations,
    editorContext: () => ({ editor: "λ".repeat(maxBridgeLineBytes / 2) }),
    notify,
  });
  try {
    const env = await bridge.start();
    const response = await request(env, "context");
    assert.deepEqual(response, { id: "test", ok: false, error: "VS Code bridge response exceeded 1 MiB." });
    assert.match((await request(env, "open", { path: "relative" })).error, /absolute/);
    assert.match((await request(env, "codeContext", { path: process.cwd(), line: -1 })).error, /positive/);
    assert.equal((await request(env, "notify", { message: "a".repeat(4_001), level: "other" })).ok, true);
    assert.deepEqual(notify.mock.calls, [["a".repeat(4_000), "information"]]);
  } finally {
    bridge.dispose();
  }
});

test("disposal revokes a pending annotation and cannot restore the bridge", async () => {
  let started!: (cancelled: () => boolean) => void;
  const pending = new Promise<() => boolean>((resolve) => {
    started = resolve;
  });
  let finish!: () => void;
  const validation = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const bridge = createBridge({
    ...operations,
    async annotations(_method, _params, cancelled) {
      started(cancelled);
      await validation;
    },
  });
  const env = await bridge.start();
  const { socket } = connect(env, "annotate");
  try {
    const cancelled = await pending;
    assert.equal(cancelled(), false);
    bridge.dispose();
    assert.equal(cancelled(), true);
    await assert.rejects(bridge.start(), /disposed/);
  } finally {
    finish();
    socket.destroy();
    bridge.dispose();
  }
});

test("disposal during startup cannot publish a late listening port", async () => {
  const bridge = createBridge(operations);
  const starting = bridge.start();
  bridge.dispose();
  await assert.rejects(starting, /disposed/);
});
