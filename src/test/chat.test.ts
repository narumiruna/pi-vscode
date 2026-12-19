import assert from "node:assert/strict";
import path from "node:path";
import type * as vscode from "vscode";
import { alive, fixturePid, launchFixture, waitUntil } from "./piLaunchFixtures";
import { installVscodeMock, MockUri } from "./vscodeMock";

test("@pi registers once, launches a scoped tool-free request and cancels the next process", async () => {
  const fixture = await launchFixture();
  const mock = installVscodeMock();
  const source = new mock.CancellationTokenSource();
  const participant = { dispose: vi.fn(), iconPath: undefined as vscode.ThemeIcon | undefined };
  const register = vi.fn((_id: string, _handler: vscode.ChatRequestHandler) => participant);
  mock.chat = { createChatParticipant: register };
  mock.ThemeIcon = class {
    constructor(public id: string) {}
  };
  const resource = MockUri.file(path.join(fixture.root, "example.ts"));
  mock.window.activeTextEditor = { document: { uri: resource } };
  mock.workspace.getWorkspaceFolder = () => ({ uri: MockUri.file(fixture.root) });
  const settings = new Map([
    ["executablePath", fixture.executable],
    ["provider", "fixture-provider"],
    ["model", "fixture-model"],
  ]);
  mock.workspace.getConfiguration = (section: string, uri: unknown) => {
    assert.equal(section, "pi");
    assert.equal(uri, resource);
    return { get: (key: string, fallback: unknown) => settings.get(key) ?? fallback };
  };
  const subscriptions: vscode.Disposable[] = [];
  try {
    const { registerPiChat } = require("../vscode/chat") as typeof import("../vscode/chat");
    registerPiChat({ subscriptions } as vscode.ExtensionContext);
    assert.equal(register.mock.calls.length, 1);
    const [id, handler] = register.mock.calls[0];
    assert.equal(id, "pi.chat");
    assert.equal(participant.iconPath?.id, "sparkle");
    assert.deepEqual(subscriptions, [participant]);
    const output: string[] = [];
    const ask = () =>
      handler(
        { prompt: "chat-only sentinel", references: [] } as unknown as vscode.ChatRequest,
        { history: [] } as unknown as vscode.ChatContext,
        { progress() {}, markdown: (value: string) => output.push(value) } as unknown as vscode.ChatResponseStream,
        source.token,
      );
    assert.deepEqual(await ask(), {});
    assert.equal(output.length, 1);
    const { args, input } = JSON.parse(output[0]);
    assert.deepEqual(args, [
      "--print",
      "--no-session",
      "--no-tools",
      "--provider",
      "fixture-provider",
      "--model",
      "fixture-model",
    ]);
    assert.match(input, /chat-only sentinel/);

    settings.set("model", "hang");
    vi.stubEnv("PI_FIXTURE_PID", fixture.pidFile);
    const pending = ask();
    const pid = await fixturePid(fixture.pidFile);
    source.cancel();
    assert.deepEqual(await pending, {});
    await waitUntil(() => !alive(pid));
    assert.equal(output.length, 1, "cancellation must not write a reply");
  } finally {
    source.cancel();
    source.dispose();
    for (const subscription of subscriptions) subscription.dispose();
    vi.unstubAllEnvs();
    mock.restore();
    await fixture.cleanup();
  }
  assert.equal(participant.dispose.mock.calls.length, 1);
}, 15_000);
