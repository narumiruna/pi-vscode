import assert from "node:assert/strict";
import { installVscodeMock, MockUri } from "./vscodeMock";

function sidebarFixture() {
  const vscode = installVscodeMock();
  vscode.window.registerWebviewViewProvider = () => ({ dispose() {} });
  const { registerPiSidebar } = require("../vscode/views/sidebar") as typeof import("../vscode/views/sidebar");
  let stateChanged = () => {};
  const runtime: any = {
    currentState: { connected: true, sessionId: "one" },
    currentCwd: process.cwd(),
    onEvent: () => ({ dispose() {} }),
    onDidChangeState: (listener: () => void) => {
      stateChanged = listener;
      return { dispose() {} };
    },
    ensureStarted: async () => {},
    getMessages: async () => [],
    prompt: async () => undefined,
  };
  const persisted: unknown[] = [];
  const context: any = {
    workspaceState: { get: () => undefined, update: async (_key: string, value: unknown) => persisted.push(value) },
    extensionUri: MockUri.file("/extension"),
    subscriptions: [],
  };
  const provider = registerPiSidebar(context, runtime) as any;
  return {
    provider,
    runtime,
    persisted,
    stateChanged: () => stateChanged(),
    event: (value: unknown) => provider.handleRuntimeEvent(value),
    dispose: () => {
      for (const disposable of context.subscriptions) disposable.dispose();
      vscode.restore();
    },
  };
}

test("process_exit applies the character budget and clears the deferral flag", () => {
  const fixture = sidebarFixture();
  const { provider, event } = fixture;
  try {
    provider.messages = [];
    event({ type: "agent_start" });
    for (let i = 0; i < 30; i++) {
      event({ type: "message_start", message: { role: "assistant", timestamp: i } });
      event({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: "x".repeat(20_000) } });
      event({
        type: "message_end",
        message: { role: "assistant", content: [{ type: "text", text: "x".repeat(20_000) }] },
      });
    }
    assert.equal(provider.messages.length, 30, "a crash does not settle the turn first");
    event({ type: "process_exit", expected: true });
    assert.ok(provider.messages.length < 30, "process_exit applies the character budget");
    const total = provider.messages.reduce(
      (sum: number, message: { content: string }) => sum + message.content.length,
      0,
    );
    assert.ok(total <= 250_000, "the disconnected transcript fits the stored-character budget");
    event({
      type: "message_end",
      message: { role: "assistant", content: [{ type: "text", text: "x".repeat(20_000) }] },
    });
    const after = provider.messages.reduce(
      (sum: number, message: { content: string }) => sum + message.content.length,
      0,
    );
    assert.ok(after <= 250_000, "the deferral flag is cleared, so later posts obey the budget");
  } finally {
    fixture.dispose();
  }
});

test("a disconnect without process_exit still applies the character budget", () => {
  const fixture = sidebarFixture();
  const { provider, runtime, stateChanged, event } = fixture;
  try {
    provider.messages = [];
    event({ type: "agent_start" });
    for (let i = 0; i < 30; i++) {
      event({ type: "message_start", message: { role: "assistant", timestamp: i } });
      event({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: "x".repeat(20_000) } });
      event({
        type: "message_end",
        message: { role: "assistant", content: [{ type: "text", text: "x".repeat(20_000) }] },
      });
    }
    assert.equal(provider.messages.length, 30, "the turn stays untrimmed mid-stream");
    runtime.currentState = { connected: false, sessionId: "one" };
    stateChanged();
    assert.ok(provider.messages.length < 30, "the disconnect applies the character budget");
    const total = provider.messages.reduce(
      (sum: number, message: { content: string }) => sum + message.content.length,
      0,
    );
    assert.ok(total <= 250_000, "the disconnected transcript fits the stored-character budget");
    assert.equal(provider.characterBudgetDeferred, false, "the deferral flag is cleared");
  } finally {
    fixture.dispose();
  }
});

test("the persisted transcript copy stays within the character budget mid-turn", async () => {
  const fixture = sidebarFixture();
  const { provider, persisted, event } = fixture;
  try {
    provider.messages = [];
    event({ type: "agent_start" });
    for (let i = 0; i < 30; i++) {
      event({ type: "message_start", message: { role: "assistant", timestamp: i } });
      event({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: "x".repeat(20_000) } });
      event({
        type: "message_end",
        message: { role: "assistant", content: [{ type: "text", text: "x".repeat(20_000) }] },
      });
    }
    await provider.persistMessages();
    const stored = persisted[persisted.length - 1] as { content: string }[];
    const total = stored.reduce((sum, message) => sum + message.content.length, 0);
    assert.ok(total <= 250_000, "the cached copy fits the stored-character budget");
    const live = provider.messages.reduce(
      (sum: number, message: { content: string }) => sum + message.content.length,
      0,
    );
    assert.ok(live > 250_000, "the visible transcript stays untrimmed mid-turn");
  } finally {
    fixture.dispose();
  }
});

test("a session identity change clears the deferred character budget", () => {
  const fixture = sidebarFixture();
  const { provider, runtime, stateChanged, event } = fixture;
  try {
    event({ type: "agent_start" });
    assert.equal(provider.characterBudgetDeferred, true, "agent_start defers the budget");
    runtime.currentState = { connected: true, sessionId: "two" };
    stateChanged();
    assert.equal(provider.characterBudgetDeferred, false, "the identity change clears the deferral");
  } finally {
    fixture.dispose();
  }
});

test("resetConversation clears the deferred character budget", async () => {
  const fixture = sidebarFixture();
  const { provider, event } = fixture;
  try {
    event({ type: "agent_start" });
    assert.equal(provider.characterBudgetDeferred, true, "agent_start defers the budget");
    await provider.resetConversation("test");
    assert.equal(provider.characterBudgetDeferred, false, "reset clears the deferral");
  } finally {
    fixture.dispose();
  }
});

test("the character budget trims the transcript head only at the turn boundary", () => {
  const fixture = sidebarFixture();
  const { provider, event } = fixture;
  try {
    provider.messages = [];
    event({ type: "agent_start" });
    for (let i = 0; i < 30; i++) {
      event({ type: "message_start", message: { role: "assistant", timestamp: i } });
      event({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: "x".repeat(20_000) } });
      event({
        type: "message_end",
        message: { role: "assistant", content: [{ type: "text", text: "x".repeat(20_000) }] },
      });
    }
    assert.equal(provider.messages.length, 30, "head messages survive until the turn boundary");
    assert.equal(provider.messages[0].content.length, 20_000, "streaming content stays untruncated mid-turn");
    event({ type: "agent_settled" });
    assert.ok(provider.messages.length < 30, "the settled boundary applies the character budget");
    const total = provider.messages.reduce(
      (sum: number, message: { content: string }) => sum + message.content.length,
      0,
    );
    assert.ok(total <= 250_000, "the settled transcript fits the stored-character budget");
  } finally {
    fixture.dispose();
  }
});
