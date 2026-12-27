import assert from "node:assert/strict";
import { installVscodeMock } from "./vscodeMock";

const vscode = installVscodeMock();
const subscribe = () => ({ dispose() {} });
vscode.debug = {
  onDidChangeActiveStackItem: subscribe,
  registerDebugAdapterTrackerFactory: subscribe,
  onDidTerminateDebugSession: subscribe,
};
const restored: (() => void)[] = [];
function replace(module: string, name: string, value: unknown): void {
  const exports = require(module);
  const original = exports[name];
  exports[name] = value;
  restored.push(() => {
    exports[name] = original;
  });
}

replace(
  "../vscode/views/sidebarSessions",
  "SidebarSessions",
  class {
    async shutdown() {}
    dispose() {}
  },
);

let failMigration = false;
let failBridge = false;
let createdRuntime = 0;
let migrationChannelCounts: number[] = [];
replace("../legacyBridge", "removeLegacyGlobalBridgeExtensions", async () => {
  migrationChannelCounts.push(vscode.outputChannels.length);
  if (failMigration) throw Object.assign(new Error("PRIVATE_ACTIVATION_SENTINEL"), { code: "EACCES" });
});
replace("../runtimeHost", "createVscodeRuntime", (_context: unknown, logger: unknown) => {
  createdRuntime++;
  return {
    logger,
    async initializeControlOwnership() {},
    clearAnnotations() {},
    broadcastToPi() {
      return 0;
    },
    dispose() {},
  };
});
replace("../runtimeHost", "registerTerminalBridge", async (ctx: ReturnType<typeof context>) => {
  if (failBridge) throw new Error("PRIVATE_ACTIVATION_SENTINEL");
  return { bridge: { broadcast: ctx.terminalBroadcast }, environment: {} };
});
replace(
  "../vscode/views/sidebar",
  "registerPiSidebar",
  (ctx: ReturnType<typeof context>, runtime: unknown, _logger: unknown, window: any) => {
    ctx.window = window;
    window.selectSidebar({ runtime, controller: {} });
  },
);
for (const [module, method] of [
  ["../vscode/chat/chat", "registerPiChat"],
  ["../vscode/commands/editorActions", "registerEditorActions"],
  ["../vscode/views/extensionUiDialogs", "registerExtensionUiDialogs"],
  ["../vscode/settings/nativePiController", "registerNativePiManagement"],
  ["../vscode/commands/piCompatibility", "registerPiCompatibility"],
  ["../vscode/commands/providerAuth", "registerProviderAuthentication"],
  ["../vscode/settings/settingsPanel", "registerSettingsPanel"],
])
  replace(module!, method!, () => undefined);
const { activate } = require("../extension") as typeof import("../extension");
afterAll(() => {
  for (const restore of restored.reverse()) restore();
  vscode.restore();
});

function context(): any {
  return {
    extensionUri: vscode.Uri.file(process.cwd()),
    workspaceState: { get: () => undefined },
    subscriptions: [],
    terminalBroadcast: vi.fn(() => 0),
    extension: { packageJSON: { version: "0.12.0" } },
  };
}

beforeEach(() => {
  failMigration = false;
  failBridge = false;
  createdRuntime = 0;
  migrationChannelCounts = [];
  vscode.outputChannels.length = 0;
});

test("activation registers each workflow command exactly once", async () => {
  const ctx = context();
  const register = vi.spyOn(vscode.commands, "registerCommand");
  try {
    await activate(ctx);
    for (const id of [
      "pi.fixWorkspaceDiagnostics",
      "pi.repairFailedTest",
      "pi.askDebugContext",
      "pi.askReviewFinding",
      "pi.fixReviewFinding",
      "pi.reviewChanges",
      "pi.reviewStagedChanges",
      "pi.showReviewFindings",
      "pi.showStagedFindings",
    ]) {
      assert.equal(register.mock.calls.filter(([command]) => command === id).length, 1, id);
    }
  } finally {
    register.mockRestore();
    for (const subscription of ctx.subscriptions) subscription.dispose();
  }
});

test("broadcast reaches the current client and terminal bridge, never another conversation", async () => {
  const ctx = context();
  const api = await activate(ctx);
  try {
    ctx.terminalBroadcast.mockReturnValue(2);
    const first = ctx.window.sidebar;
    const previous = vi.spyOn(first.runtime, "broadcastToPi");
    const selected = vi.fn(() => 1);
    ctx.window.selectEditor({ runtime: { broadcastToPi: selected, clearAnnotations() {} }, controller: {} });
    assert.equal(api.broadcast("update", { id: 1 }), 3);
    assert.deepEqual(selected.mock.calls, [["update", { id: 1 }]]);
    assert.equal(previous.mock.calls.length, 0);
    ctx.window.selectSidebar(first);
    assert.equal(api.broadcast("update", { id: 2 }), 2);
    assert.deepEqual(previous.mock.calls, [["update", { id: 2 }]]);
    assert.equal(selected.mock.calls.length, 1);
    assert.equal(ctx.terminalBroadcast.mock.calls.length, 2);
  } finally {
    for (const subscription of ctx.subscriptions) subscription.dispose();
  }
});

test("activation owns exactly one Pi log channel before migration and inline completion reuses it", async () => {
  const ctx = context();
  const api = await activate(ctx);
  assert.deepEqual(migrationChannelCounts, [1]);
  assert.equal(createdRuntime, 1);
  assert.equal(vscode.outputChannels.length, 1);
  const channel = vscode.outputChannels[0];
  assert.equal(channel.name, "Pi");
  assert.deepEqual(channel.options, { log: true });
  assert.equal(api.broadcast("test", {}), 0);
  assert.deepEqual(channel.shown, []);
  assert.match(channel.records[0].message, /"extensionVersion":"0.12.0"/);
  assert.match(channel.records.at(-1).message, /"result":"ready"/);
  for (const subscription of ctx.subscriptions) subscription.dispose();
  assert.equal(channel.disposeCalls, 1);
});

test.each(["migration", "bridge"])(
  "activation failure logs safe %s stage without masking the original failure",
  async (stage) => {
    failMigration = stage === "migration";
    failBridge = stage === "bridge";
    const ctx = context();
    await assert.rejects(activate(ctx), /PRIVATE_ACTIVATION_SENTINEL/);
    const channel = vscode.outputChannels[0];
    const failure = channel.records.at(-1);
    assert.equal(failure.level, "error");
    assert.match(failure.message, new RegExp(`"stage":"${stage}"`));
    assert.match(failure.message, /"result":"failed"/);
    assert.ok(!JSON.stringify(channel.records).includes("PRIVATE_ACTIVATION_SENTINEL"));
    assert.deepEqual(channel.shown, []);
    if (stage === "migration") assert.equal(createdRuntime, 0);
    for (const subscription of ctx.subscriptions) subscription.dispose();
  },
);

test("channel creation failure does not prevent activation", async () => {
  const create = vscode.window.createOutputChannel;
  vscode.window.createOutputChannel = () => {
    throw new Error("channel unavailable");
  };
  const ctx = context();
  try {
    await activate(ctx);
    assert.equal(createdRuntime, 1);
    assert.deepEqual(migrationChannelCounts, [0]);
  } finally {
    vscode.window.createOutputChannel = create;
    for (const subscription of ctx.subscriptions) subscription.dispose();
  }
});
