import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, readFile, realpath, rename, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gitEnvironment } from "../gitSnapshots";
import { installVscodeMock, MockUri } from "./vscodeMock";

const mock = installVscodeMock();
mock.QuickPickItemKind = { Separator: -1 };
const { SessionWindow } = require("../vscode/views/sessionWindow") as typeof import("../vscode/views/sessionWindow");
const { SidebarSessions } =
  require("../vscode/views/sidebarSessions") as typeof import("../vscode/views/sidebarSessions");
const { ConcurrentSessions } =
  require("../vscode/views/concurrentSessions") as typeof import("../vscode/views/concurrentSessions");
const { InteractiveSessionSlots } = require("../pi/sessions") as typeof import("../pi/sessions");
const { Runtime } = require("../pi/runtime/manager") as typeof import("../pi/runtime/manager");
const { PiChatViewProvider, registerPiSidebar } =
  require("../vscode/views/sidebar") as typeof import("../vscode/views/sidebar");
const { WorkspaceChangeTracker } =
  require("../vscode/views/changeTracker") as typeof import("../vscode/views/changeTracker");
const { registerExtensionUiDialogs } =
  require("../vscode/views/extensionUiDialogs") as typeof import("../vscode/views/extensionUiDialogs");
const { SessionWriters } = require("../pi/sessions") as typeof import("../pi/sessions");
const { nullLogger } = require("../logging") as typeof import("../logging");

// Only process creation is replaced. Prompts, events, history, dialogs, writer claims, and shutdown use the real hosts.
afterAll(() => mock.restore());

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

async function fixture(
  action: (f: any) => Promise<void>,
  options: { resolveView?: boolean; lowercaseDrive?: boolean } = {},
): Promise<void> {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), "pi-sidebar-sessions-")));
  const workspacePath = options.lowercaseDrive ? root.replace(/^[A-Z](?=:)/, (drive) => drive.toLowerCase()) : root;
  const folder = { uri: MockUri.file(workspacePath) };
  mock.workspace.workspaceFolders = [folder];
  mock.workspace.getWorkspaceFolder = (resource: MockUri) => {
    const relative = path.relative(root, resource.fsPath);
    return resource.scheme === "file" &&
      (relative === "" || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`)))
      ? folder
      : undefined;
  };
  mock.workspace.isTrusted = true;
  mock.workspace.getConfiguration = () => ({ get: (_key: string, fallback: unknown) => fallback });
  mock.window.activeTextEditor = undefined;
  mock.window.registerWebviewViewProvider = () => ({ dispose() {} });
  const warning = vi.fn(async (_message: string, _options: unknown, ...choices: string[]) => choices[0]);
  mock.window.showWarningMessage = warning;
  mock.window.showQuickPick = async () => undefined;
  mock.window.showInputBox = async () => undefined;
  const state = new Map<string, unknown>([
    ["pi.sidebar.messages.v1", [{ id: "cached", role: "user", content: "First cached text" }]],
  ]);
  const environment = { replace: vi.fn(), clear: vi.fn() };
  const context: any = {
    extensionUri: MockUri.file(process.cwd()),
    globalStorageUri: MockUri.file(root),
    subscriptions: [],
    workspaceState: {
      get: (key: string) => state.get(key),
      update: async (key: string, value: unknown) => {
        if (value === undefined) state.delete(key);
        else state.set(key, value);
      },
    },
    environmentVariableCollection: environment,
  };
  const writers = new SessionWriters();
  const slots = new InteractiveSessionSlots();
  const clients = new Map<any, any>();
  const starts: any[] = [];
  const acceptances = new Map<any, ReturnType<typeof deferred<string>>>();
  let sequence = 0;
  const start = vi.spyOn(Runtime.prototype, "ensureStarted").mockImplementation(async function (
    this: any,
    resource?: import("vscode").Uri,
  ) {
    if (this.disposed) throw new Error("Pi runtime disposed.");
    if (this.client?.isRunning) return;
    if (this.fixtureStarting) return this.fixtureStarting;
    this.resource = resource ?? this.resource ?? mock.window.activeTextEditor?.document.uri;
    this.fixtureStarting = (async () => {
      const initial = this.options.initialSession;
      let id = `session-${++sequence}`;
      const sessionFile = initial?.file ?? path.join(root, `${id}.jsonl`);
      let history: any[] = [];
      if (initial) {
        const records = (await readFile(sessionFile, "utf8"))
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        id = records[0].id;
        history = records.filter((record) => record.type === "message").map((record) => record.message);
      } else {
        await writeFile(sessionFile, `${JSON.stringify({ type: "session", id, cwd: this.currentCwd })}\n`);
      }
      const events = new EventEmitter();
      const client: any = {
        isRunning: true,
        active: false,
        stops: 0,
        aborts: 0,
        prompts: [] as string[],
        replies: [] as { id: string; fields: unknown }[],
        onEvent: (listener: (event: unknown) => void) => {
          events.on("event", listener);
          return { dispose: () => events.off("event", listener) };
        },
        getState: async () => ({ sessionId: id, sessionFile, isStreaming: client.active }),
        getMessages: async () => history,
        getSessionStats: async () => ({}),
        getAvailableModels: async () => [],
        getAvailableThinkingLevels: async () => [],
        getCommands: async () => [],
        clearQueue: async () => ({ steering: [], followUp: [] }),
        sendExtensionUiResponse: (requestId: string, fields: unknown) => client.replies.push({ id: requestId, fields }),
        prompt: async (text: string) => {
          client.prompts.push(text);
          const message = { role: "user", content: text };
          history.push(message);
          client.active = true;
          events.emit("event", { type: "agent_start" });
          events.emit("event", { type: "message_start", message });
          return (await acceptances.get(this)?.promise) ?? "submitted";
        },
        emit: (event: unknown) => events.emit("event", event),
        complete: (text?: string) => {
          client.active = false;
          if (text) {
            const message = { role: "assistant", content: [{ type: "text", text }] };
            history.push(message);
            events.emit("event", { type: "message_end", message });
          }
          events.emit("event", { type: "agent_settled" });
        },
        abort: async () => {
          client.aborts++;
          client.complete();
        },
        stop: async () => {
          client.stops++;
          client.active = false;
          client.isRunning = false;
          events.emit("event", { type: "process_exit", expected: true });
        },
      };
      await writers.commit(client, sessionFile);
      this.client = client;
      this.clientGenerations.set(client, ++this.nextClientGeneration);
      this.clientSubscription = client.onEvent((event: any) => this.handleEvent(event));
      this.state = { ...this.state, connected: true, sessionId: id, sessionFile };
      this.stateEmitter.fire(this.state);
      clients.set(this, client);
      starts.push({ runtime: this, resource, initial });
    })();
    try {
      await this.fixtureStarting;
    } finally {
      this.fixtureStarting = undefined;
    }
  });
  const window = new SessionWindow();
  const runtime = window.createRuntime(context, nullLogger, {
    sidebarSession: true,
    restoreOnStartup: true,
    sessionWriters: writers,
  });
  const first = registerPiSidebar(context, runtime, nullLogger, window);
  const dialogs = registerExtensionUiDialogs(context);
  const editors = new ConcurrentSessions(context, window, dialogs, writers, nullLogger, slots);
  const manager = new SidebarSessions({
    context,
    window,
    dialogs,
    writers,
    slots,
    logger: nullLogger,
    revealEditorSession: (sessionFile) => editors.revealSession(sessionFile),
    createConversation: (ownedRuntime, resource, label) =>
      new PiChatViewProvider(
        context,
        ownedRuntime,
        new WorkspaceChangeTracker(),
        window.sidebar.controller.backgroundAgents,
        nullLogger,
        { resource, label, reveal: () => {} },
        window.sidebar.controller.draftStore,
      ),
  });
  const events = new EventEmitter();
  const listen = (name: string, listener: (...args: any[]) => void) => {
    events.on(name, listener);
    return { dispose: () => events.off(name, listener) };
  };
  const view = {
    visible: true,
    webview: {
      html: "",
      options: {},
      cspSource: "https://mock.invalid",
      messages: [] as any[],
      asWebviewUri: (uri: MockUri) => uri,
      postMessage: async (message: unknown) => {
        view.webview.messages.push(message);
        return true;
      },
      onDidReceiveMessage: (listener: (...args: any[]) => void) => listen("message", listener),
    },
    dispose: () => events.emit("dispose"),
    receive: (message: unknown) => events.emit("message", message),
    onDidDispose: (listener: () => void) => listen("dispose", listener),
    onDidChangeVisibility: (listener: () => void) => listen("visibility", listener),
  };
  const entries = () => [...(manager as any).entries.values()] as any[];
  const displayed = () => (manager as any).displayed;
  const latest = () => [...view.webview.messages].reverse().find((message) => message.type === "state");
  const binding = () => {
    assert.ok(latest()?.sidebar, "outgoing state must supply the renderer's origin envelope");
    return {
      entryId: latest().sidebar.entryId,
      bindingGeneration: latest().sidebar.bindingGeneration,
      composerContext: latest().sidebar.composerContext,
    };
  };
  const dispatch = (message: Record<string, unknown>, envelope = binding()) =>
    view.receive({ ...message, ...envelope });
  const rows = () =>
    [...view.webview.messages].reverse().find((message) => Array.isArray(message.sessions))?.sessions ?? [];
  const row = (entry: any) => rows().find((item: any) => item.id === entry.id);
  const open = async () => {
    await manager.create();
    const entry = displayed();
    await entry.controller.connectSidebarSession();
    return entry;
  };
  const compose = (text: string, revision = 1, followingLatest = true, detailVisible = true) => {
    dispatch({ type: "sidebarViewState", text, revision, followingLatest, detailVisible });
  };
  const send = async (entry: any, text: string, revision = 1) => {
    assert.equal(displayed(), entry);
    compose(text, revision);
    dispatch({ type: "send", text, revision });
    await vi.waitFor(() => assert.equal(clients.get(entry.runtime)?.active, true));
  };
  const complete = async (entry: any, text: string) => {
    clients.get(entry.runtime).complete(text);
    await vi.waitFor(() => assert.equal(row(entry)?.activity, "completed"));
  };
  const resolveView = async (waitForHistory = true) => {
    manager.resolveWebviewView(view as any);
    view.receive({ type: "ready" });
    if (waitForHistory) await vi.waitFor(() => assert.equal(displayed().controller.historyAvailable, true));
  };
  try {
    if (options.resolveView !== false) await resolveView();
    await action({
      context,
      root,
      state,
      environment,
      runtime,
      first,
      window,
      manager,
      editors,
      slots,
      writers,
      clients,
      starts,
      acceptances,
      entries,
      displayed,
      view,
      resolveView,
      latest,
      binding,
      dispatch,
      rows,
      row,
      open,
      compose,
      send,
      complete,
      warning,
      a: entries()[0],
    });
  } finally {
    for (const acceptance of acceptances.values()) acceptance.resolve("submitted");
    await editors.shutdown();
    await manager.shutdown();
    await runtime.shutdown();
    for (const disposable of context.subscriptions) disposable.dispose();
    start.mockRestore();
    await nextTurn();
    await rm(root, { recursive: true, force: true });
  }
}

function selectCode(root: string, text: string) {
  mock.window.activeTextEditor = {
    document: {
      uri: MockUri.file(path.join(root, "selection.ts")),
      languageId: "typescript",
      version: 1,
      getText: () => text,
    },
    selection: { isEmpty: false, start: { line: 0, character: 0 }, end: { line: 0, character: text.length } },
  };
}

test("Ask Pi follows the last selected conversation across Sidebar, source editor and Pi tabs", async () => {
  await fixture(async (f) => {
    const ask = mock.registrations.get("pi.askSelection");
    f.compose("draft A");
    const b = await f.open();
    f.compose("draft B");
    selectCode(f.root, "code for B");
    await ask();
    assert.equal(f.displayed(), b);
    assert.equal(b.controller.attachments.textContexts[0].content, "code for B");
    assert.equal(f.latest().sidebar.composer.text, "draft B");
    assert.deepEqual(f.first.attachments.textContexts, []);
    const stale = f.binding();
    await f.manager.select(f.a.id);
    assert.equal(f.latest().sidebar.composer.text, "draft A");
    await f.editors.open();
    const tab = [...f.editors.sessions][0];
    tab.panel.hide();
    f.dispatch({ type: "focusSession" }, stale);
    selectCode(f.root, "code for tab");
    await ask();
    assert.equal(tab.provider.attachments.textContexts[0].content, "code for tab");
    assert.equal(tab.panel.reveals, 1);
    f.dispatch({ type: "focusSession" });
    selectCode(f.root, "code for A");
    await ask();
    assert.equal(f.first.attachments.textContexts[0].content, "code for A");
    assert.equal(b.controller.attachments.textContexts[0].content, "code for B");
    assert.equal(f.latest().sidebar.composer.text, "draft A");
    for (const client of f.clients.values()) assert.deepEqual(client.prompts, []);
  });
});

test("close any conversation, including the first and last, then ask without a spare writer", async () => {
  await fixture(async (f) => {
    assert.equal(f.latest().sidebar.canClose, true);
    const b = await f.open();
    await f.manager.select(f.a.id);
    f.dispatch({ type: "closeSidebarSession" });
    await vi.waitFor(() => assert.equal(f.slots.count, 1));
    assert.equal(f.displayed(), b);
    assert.equal(f.clients.get(f.runtime).stops, 1);
    assert.equal(f.window.current.runtime, b.runtime);
    assert.equal(
      f.rows().some((row: any) => row.primary || row.title.includes("Primary session")),
      false,
    );
    f.view.dispose();
    await f.resolveView();
    assert.ok(f.view.webview.html.includes("const conversationOnly = false"));
    f.dispatch({ type: "closeSidebarSession" });
    await vi.waitFor(() => assert.equal(f.slots.count, 0));
    assert.equal(f.latest().sidebar.view, "sessions");
    assert.equal(f.latest().sidebar.canClose, false);
    assert.equal(f.displayed().controller.drafts.scope, "sessions");
    assert.equal(
      f.rows().some((row: any) => row.current),
      false,
    );
    assert.equal(f.starts.length, 2);
    assert.equal(f.state.has("pi.rpc.sessionPath.v1"), false);
    selectCode(f.root, "new context");
    await mock.registrations.get("pi.askSelection")();
    assert.equal(f.slots.count, 1);
    assert.equal(f.latest().sidebar.view, "session");
    assert.equal(f.displayed().controller.attachments.textContexts[0].content, "new context");
    assert.equal(f.displayed().controller.drafts.scope, "session");
    assert.equal(f.starts.length, 2);
    const c = f.displayed();
    await f.send(c, "send once");
    assert.match(f.clients.get(c.runtime).prompts[0], /new context/);
    await f.complete(c, "ready");
  });
});

async function openSecondFolder(f: { root: string; resolveView(): Promise<void> }) {
  const first = { uri: MockUri.file(path.join(f.root, "A")) };
  const second = { uri: MockUri.file(path.join(f.root, "B")) };
  await Promise.all([mkdir(first.uri.fsPath), mkdir(second.uri.fsPath)]);
  mock.workspace.workspaceFolders = [first, second];
  mock.workspace.getWorkspaceFolder = (uri: MockUri) =>
    mock.workspace.workspaceFolders.find(
      ({ uri: folder }: typeof first) =>
        uri.fsPath === folder.fsPath || uri.fsPath.startsWith(folder.fsPath + path.sep),
    );
  selectCode(second.uri.fsPath, "source B");
  await f.resolveView();
  return { first, second };
}

test("a detached terminal recovers only in the original trusted folder, not the selected Sidebar folder", async () => {
  await fixture(
    async (f) => {
      const { first, second } = await openSecondFolder(f);
      assert.equal(f.runtime.currentCwd, second.uri.fsPath);
      const key = "pi.control.externalOwnership.v1";
      f.state.set(key, { version: 1, root: first.uri.fsPath });
      mock.workspace.workspaceFolders = [second];
      await assert.rejects(f.window.returnFromTerminal(), /original .*workspace/);
      assert.equal(f.slots.count, 1);
      assert.equal(f.runtime.ownsTerminal, false);

      mock.workspace.workspaceFolders = [first, second];
      mock.window.showWarningMessage = async () => undefined;
      await f.window.returnFromTerminal();
      const recovery = f.displayed().runtime;
      assert.equal(recovery.ownsTerminal, true);
      assert.equal(recovery.currentCwd, first.uri.fsPath);
      assert.equal(f.slots.count, 2);
      await f.window.returnFromTerminal();
      assert.equal(f.displayed().runtime, recovery, "cancelling and retrying retains the same owner");
      assert.ok(f.state.has(key));
    },
    { resolveView: false },
  );
});

test("cold terminal recovery hides another folder's saved sessions but keeps its live conversation", async () => {
  await fixture(
    async (f) => {
      const { first, second } = await openSecondFolder(f);
      const saved = path.join(f.root, "saved-b.jsonl");
      await writeFile(saved, `${JSON.stringify({ type: "session", id: "saved-B", cwd: second.uri.fsPath })}\n`);
      await f.manager.refresh();
      const row = f.rows().find((item: { sessionId: string }) => item.sessionId === "saved-B");
      assert.ok(row);

      f.state.set("pi.control.externalOwnership.v1", { version: 1, root: first.uri.fsPath });
      mock.window.showWarningMessage = async () => undefined;
      await f.window.returnFromTerminal();
      assert.equal(f.displayed().runtime.currentCwd, first.uri.fsPath);
      assert.equal(f.displayed().runtime.currentState.sessionFile, undefined);
      assert.ok(f.row(f.a), "the live conversation in B is still selectable");
      assert.ok(!f.row(row), "cached results from B must not appear in A");
      await f.manager.refresh();
      assert.ok(!f.row(row), "a new scan must not borrow B's session directory");
      await assert.rejects(f.manager.select(row.id), /no longer in this index/);

      const recovery = f.displayed();
      mock.window.showQuickPick = async (choices: { id: string }[]) => choices.find((item) => item.id === f.a.id);
      for (const command of ["pi.switchSession", "pi.previousSession", "pi.nextSession"]) {
        await mock.registrations.get(command)();
        assert.equal(f.displayed(), f.a);
        assert.equal(f.starts.length, 1, "navigation must not try to start the terminal-owned conversation");
        assert.equal(recovery.runtime.ownsTerminal, true);
        await f.manager.select(recovery.id);
      }
    },
    { resolveView: false },
  );
});

test.each(["Sidebar", "pi.switchSession", "pi.nextSession", "pi.previousSession"])(
  "%s can leave a removed recovery folder for an open folder without starting Pi",
  async (command) => {
    await fixture(
      async (f) => {
        const { first, second } = await openSecondFolder(f);
        mock.workspace.workspaceFolders = [second, first];
        f.state.set("pi.control.externalOwnership.v1", { version: 1, root: first.uri.fsPath });
        mock.window.showWarningMessage = async () => undefined;
        await f.window.returnFromTerminal();
        const recovery = f.displayed();
        mock.workspace.workspaceFolders = [second];
        mock.workspaceEvents.emit("folders", { added: [], removed: [first] });
        mock.window.showQuickPick = async (items: { id: string }[]) => items.find((item) => item.id === f.a.id);

        if (command === "Sidebar") await f.manager.select(f.a.id);
        else await mock.registrations.get(command)();
        assert.equal(f.displayed(), f.a);
        assert.equal(f.starts.length, 1);
        assert.equal(recovery.runtime.ownsTerminal, true);
        assert.equal(recovery.runtime.currentCwd, first.uri.fsPath);
      },
      { resolveView: false },
    );
  },
);

test("an empty Sessions composer follows the available folder without taking over a live conversation", async () => {
  await fixture(
    async (f) => {
      const { first, second } = await openSecondFolder(f);
      await f.manager.showSessions();
      const old = f.displayed();
      assert.equal(old.runtime.currentCwd, second.uri.fsPath);
      await f.manager.select(f.a.id);
      mock.workspace.workspaceFolders = [first];
      mock.workspaceEvents.emit("folders", { added: [], removed: [second] });
      await vi.waitFor(() => assert.ok(!f.entries().includes(old)));
      assert.equal(f.displayed(), f.a);
      assert.equal(f.window.current.runtime, f.a.runtime);
      assert.equal(f.slots.count, 1);

      await f.manager.create();
      const live = f.displayed();
      await f.manager.showSessions();
      const fresh = f.displayed();
      assert.equal(fresh.runtime.currentCwd, first.uri.fsPath);
      assert.equal(f.window.current.runtime, live.runtime);
      f.compose("start in A");
      f.dispatch({ type: "sendNewSession", text: "start in A", revision: 1 });
      await vi.waitFor(() => assert.equal(f.clients.get(fresh.runtime)?.active, true));
      assert.equal(f.starts.at(-1)?.resource.fsPath, first.uri.fsPath);
      await f.complete(fresh, "done");
    },
    { resolveView: false },
  );
});

test("a Sessions draft cannot be promoted under a different conversation's workspace", async () => {
  await fixture(
    async (f) => {
      const { first, second } = await openSecondFolder(f);
      await f.manager.showSessions();
      const old = f.displayed();
      f.compose("keep in B");
      mock.workspace.workspaceFolders = [first];
      mock.workspaceEvents.emit("folders", { added: [], removed: [second] });
      await f.manager.create();
      const live = f.displayed();
      await f.manager.showSessions();
      assert.equal(f.displayed(), old);
      await assert.rejects(f.manager.admitLauncher(old), /workspace/);
      assert.equal(f.window.current.runtime, live.runtime);
      assert.equal(f.slots.count, 2);
      assert.equal(old.composer.text, "keep in B");
      assert.equal(f.clients.has(old.runtime), false);
    },
    { resolveView: false },
  );
});

test("cold Sidebar conversations stay selectable during editor handoff and after the editor closes", async () => {
  await fixture(async (f) => {
    await f.manager.create();
    const first = f.displayed();
    await f.manager.create();
    const second = f.displayed();
    await f.manager.select(f.a.id);
    f.dispatch({ type: "closeSidebarSession" });
    await vi.waitFor(() => assert.equal(f.slots.count, 2));
    assert.equal(f.displayed(), second);

    const editor = f.window.createRuntime(f.context, nullLogger, { editorSession: true, sessionWriters: f.writers });
    try {
      f.state.set("pi.control.externalOwnership.v1", { version: 1, root: f.root });
      await editor.initializeControlOwnership();
      assert.equal(editor.ownsTerminal, true);
      mock.window.showQuickPick = async (choices: { id: string }[]) => choices.find((item) => item.id === first.id);
      await mock.registrations.get("pi.switchSession")();
      assert.equal(f.displayed(), first);
      assert.equal(f.starts.length, 1);

      await editor.shutdown();
      assert.equal(editor.ownsTerminal, false);
      await mock.registrations.get("pi.nextSession")();
      assert.equal(f.displayed(), second);
      await mock.registrations.get("pi.previousSession")();
      assert.equal(f.displayed(), first);
      assert.equal(f.starts.length, 1);
    } finally {
      await editor.shutdown();
    }
  });
});

test("removing the last closed conversation's folder leaves a usable empty launcher", async () => {
  await fixture(
    async (f) => {
      const { first, second } = await openSecondFolder(f);
      f.dispatch({ type: "closeSidebarSession" });
      await vi.waitFor(() => assert.equal(f.slots.count, 0));
      const old = f.displayed();
      assert.equal(old.runtime.currentCwd, second.uri.fsPath);
      mock.workspace.workspaceFolders = [first];
      mock.workspaceEvents.emit("folders", { added: [], removed: [second] });
      await vi.waitFor(() => assert.equal(f.window.current.runtime.currentCwd, first.uri.fsPath));
      assert.equal(f.slots.count, 0);
      assert.equal(f.starts.length, 1);
      assert.equal(f.entries().includes(old), false);
      selectCode(first.uri.fsPath, "source A");
      await mock.registrations.get("pi.askSelection")();
      assert.equal(f.slots.count, 1);
      assert.equal(f.displayed().controller.attachments.textContexts[0].content, "source A");
      assert.equal(f.starts.length, 1);
      await f.manager.create();
      assert.equal(f.displayed().runtime.currentCwd, first.uri.fsPath);
    },
    { resolveView: false },
  );
});

test("a promoted conversation can close after its folder disappears, without moving context", async () => {
  await fixture(
    async (f) => {
      const { first, second } = await openSecondFolder(f);
      f.dispatch({ type: "closeSidebarSession" });
      await vi.waitFor(() => assert.equal(f.slots.count, 0));
      selectCode(second.uri.fsPath, "private to B");
      await mock.registrations.get("pi.askSelection")();
      const promoted = f.displayed();
      assert.equal(promoted.runtime.currentCwd, second.uri.fsPath);
      assert.equal(f.slots.count, 1);

      mock.workspace.workspaceFolders = [first];
      mock.workspaceEvents.emit("folders", { added: [], removed: [second] });
      assert.equal(f.displayed(), promoted);
      f.dispatch({ type: "closeSidebarSession" });
      await vi.waitFor(() => assert.equal(f.slots.count, 0));
      assert.equal(f.entries().includes(promoted), false);
      assert.equal(f.displayed().runtime.currentCwd, first.uri.fsPath);
      assert.deepEqual(f.displayed().controller.attachments.textContexts, []);
      assert.equal(f.starts.length, 1);
      selectCode(first.uri.fsPath, "new in A");
      await mock.registrations.get("pi.askSelection")();
      assert.equal(f.displayed().controller.attachments.textContexts[0].content, "new in A");
    },
    { resolveView: false },
  );
});

test("a removed folder cannot transfer unsubmitted launcher context to another folder", async () => {
  await fixture(
    async (f) => {
      const { first, second } = await openSecondFolder(f);
      f.dispatch({ type: "closeSidebarSession" });
      await vi.waitFor(() => assert.equal(f.slots.count, 0));
      const old = f.displayed();
      f.compose("keep this in B");
      mock.workspace.workspaceFolders = [first];
      mock.workspaceEvents.emit("folders", { added: [], removed: [second] });
      await nextTurn();
      assert.equal(f.displayed(), old);
      assert.equal(old.composer.text, "keep this in B");
      assert.throws(() => f.window.forCommand(), /original workspace folder/);
      f.compose("", 2);
      await vi.waitFor(() => assert.equal(f.window.current.runtime.currentCwd, first.uri.fsPath));
      assert.equal(f.displayed().composer.text, "");
    },
    { resolveView: false },
  );
});

test("session controls follow selection but terminal return follows its original owner", async () => {
  await fixture(async (f) => {
    const b = await f.open();
    for (const [command, method] of [
      ["pi.reloadResources", "reloadResources"],
      ["pi.restartResources", "restartSessionProcess"],
      ["pi.browseSessionTree", "browseSessionTree"],
    ] as const) {
      const action = vi.spyOn(b.controller, method).mockResolvedValue(true);
      await mock.registrations.get(command)();
      assert.equal(action.mock.calls.length, 1);
    }
    Object.defineProperty(b.runtime, "ownsTerminal", { get: () => true });
    const restore = vi.spyOn(b.controller, "returnFromTerminal").mockResolvedValue(undefined);
    f.dispatch({ type: "closeSidebarSession" });
    await nextTurn();
    assert.equal(b.closing, undefined);
    await f.manager.select(f.a.id);
    await mock.registrations.get("pi.returnFromTerminal")();
    assert.equal(restore.mock.calls.length, 1);
    assert.equal(f.displayed(), f.a);
  });
});

test("staged review uses the selected session and rejects index changes during request preparation", async () => {
  await fixture(async (f) => {
    const { registerGitReview } = require("../vscode/commands") as typeof import("../vscode/commands");
    const git = (...args: string[]) => execFileSync("git", args, { cwd: f.root, env: gitEnvironment() });
    git("init", "-q");
    const file = path.join(f.root, "example.ts");
    await writeFile(file, "index-only\n");
    git("add", "example.ts");
    await writeFile(file, "worktree-only\n");
    const aux = await f.open();
    assert.equal(f.displayed(), aux);
    const client = f.clients.get(aux.runtime);
    const errors = vi.spyOn(mock.window, "showErrorMessage");
    const open = mock.workspace.openTextDocument;
    const show = mock.window.showTextDocument;
    mock.workspace.openTextDocument = async (uri: MockUri) => ({ uri });
    mock.window.showTextDocument = async () => {};
    try {
      registerGitReview(f.context, () => f.window.forCommand());
      const review = mock.registrations.get("pi.reviewStagedChanges");
      const pending = review();
      await vi.waitFor(() => assert.equal(client.active, true), { timeout: 5000 });
      client.complete('{"findings":[],"incomplete":false}');
      await pending;
      assert.equal(client.prompts.length, 1);
      assert.match(client.prompts[0], /PI_VSCODE_POLICY: read-only/);
      assert.match(client.prompts[0], /index-only/);
      assert.doesNotMatch(client.prompts[0], /worktree-only/);
      assert.deepEqual(f.clients.get(f.runtime).prompts, []);
      assert.equal(errors.mock.calls.length, 0);

      const original = aux.runtime.prompt.bind(aux.runtime);
      const preparing = deferred<void>();
      const resume = deferred<void>();
      vi.spyOn(aux.runtime, "prompt").mockImplementationOnce(async (...args: unknown[]) => {
        preparing.resolve();
        await resume.promise;
        return original(...args);
      });
      const changed = review();
      await preparing.promise;
      git("add", "example.ts");
      resume.resolve();
      await vi.waitFor(() => assert.ok(client.active || errors.mock.calls.length), { timeout: 5000 });
      if (client.active) client.complete('{"findings":[],"incomplete":false}');
      await changed;
      assert.equal(client.prompts.length, 1, "do not dispatch a confirmed but stale review");
      assert.match(String(errors.mock.calls[0]?.[0]), /stale/);
    } finally {
      errors.mockRestore();
      mock.workspace.openTextDocument = open;
      mock.window.showTextDocument = show;
    }
  });
}, 15_000);

test("one Sidebar view runs A/B concurrently and opens fresh C while both remain busy", async () => {
  await fixture(async (f) => {
    const panelsBefore = mock.panels.length;
    await f.send(f.a, "request A");
    const b = await f.open();
    await f.send(b, "request B");
    assert.equal(f.row(f.a).activity, "running");
    assert.equal(f.row(b).activity, "running");
    f.dispatch({ type: "switchRecentSession", id: f.a.id });
    await vi.waitFor(() => assert.equal(f.latest().sidebar.entryId, f.a.id));
    f.dispatch({ type: "switchRecentSession", id: b.id });
    await vi.waitFor(() => assert.equal(f.latest().sidebar.entryId, b.id));
    f.dispatch({ type: "newSession" });
    await vi.waitFor(() => assert.equal(f.entries().length, 3));
    assert.deepEqual(f.warning.mock.calls, [], "New Session must open without a warning dialog");
    const c = f.displayed();
    assert.notEqual(c, f.a);
    assert.notEqual(c, b);
    assert.deepEqual(f.latest().messages, []);
    assert.equal(f.latest().sidebar.canClose, true);
    assert.equal(f.clients.has(c.runtime), false, "fresh C must not start or reuse a process before Send");
    assert.equal(mock.panels.length, panelsBefore, "Sidebar switching must not allocate native editor panels");
    for (const entry of [f.a, b]) {
      assert.equal(f.clients.get(entry.runtime).active, true);
      assert.equal(f.clients.get(entry.runtime).aborts, 0);
      assert.equal(f.clients.get(entry.runtime).stops, 0);
    }
    await f.complete(f.a, "answer unique A");
    await f.complete(b, "answer unique B");
    assert.equal(f.row(f.a).unread, true);
    assert.equal(f.row(b).unread, true);
    await f.manager.select(f.a.id);
    assert.ok(f.latest().messages.some((message: any) => message.content.includes("answer unique A")));
    assert.ok(!f.latest().messages.some((message: any) => message.content.includes("answer unique B")));
    await f.manager.select(b.id);
    assert.ok(f.latest().messages.some((message: any) => message.content.includes("answer unique B")));
    assert.ok(!f.latest().messages.some((message: any) => message.content.includes("answer unique A")));
    assert.equal(f.clients.get(f.a.runtime).prompts.length, 1);
    assert.equal(f.clients.get(b.runtime).prompts.length, 1);
  });
});

test.each(["stop", "client replacement", "worker failure", "disposal"])(
  "%s before dispatch releases capture and the foreground lease without writing a prompt",
  async (mode) => {
    await fixture(async (f) => {
      const { hasOperation } = require("../workspace/operations") as typeof import("../workspace/operations");
      const stopOld = vi.spyOn(f.runtime, "abort");
      const entered = deferred<AbortSignal>();
      const failed = deferred<void>();
      const capture = vi
        .spyOn(f.first.changeTracker as InstanceType<typeof WorkspaceChangeTracker>, "prepareRequest")
        .mockImplementation(async (_root: string, _session: string, signal: AbortSignal) => {
          entered.resolve(signal);
          await new Promise<void>((_resolve, reject) => {
            signal.addEventListener("abort", () => reject(new Error("Pi request was cancelled.")), { once: true });
            void failed.promise.then(() => reject(new Error("Checkpoint worker stopped before capture completed.")));
          });
          throw new Error("Unreachable capture fixture");
        });
      const client = f.clients.get(f.a.runtime);
      try {
        f.compose("must not dispatch");
        f.dispatch({ type: "send", text: "must not dispatch", revision: 1 });
        const signal = await entered.promise;
        assert.ok(hasOperation(f.root));
        if (mode === "stop") f.dispatch({ type: "cancel" });
        if (mode === "client replacement") client.emit({ type: "process_exit", expected: true });
        if (mode === "worker failure") failed.resolve();
        if (mode === "disposal") f.first.dispose();
        await vi.waitFor(() => assert.equal(hasOperation(f.root), false));
        assert.equal(signal.aborted, mode !== "worker failure");
        assert.deepEqual(client.prompts, []);
        assert.equal(stopOld.mock.calls.length, 0, "an idle client must not receive abort");
      } finally {
        capture.mockRestore();
      }
      if (mode === "stop") {
        await f.send(f.a, "later prompt", 2);
        assert.equal(client.prompts.length, 1);
        await f.complete(f.a, "later result");
      }
    });
  },
);

test.skipIf(process.platform !== "win32")(
  "a lowercase workspace drive allows dispatch and checkpoint publication",
  async () => {
    await fixture(
      async (f) => {
        assert.match(f.runtime.currentCwd, /^[a-z]:\\/);
        assert.notEqual(f.runtime.currentCwd, f.root);
        const name = "checkpoint.txt";
        const file = path.join(f.root, name);
        await writeFile(file, "before\n");

        await f.send(f.a, "edit the checkpoint fixture");
        const client = f.clients.get(f.a.runtime);
        assert.equal(client.prompts.length, 1);
        const content = "after\n";
        client.emit({ type: "tool_execution_start", toolName: "write", args: { path: name, content } });
        await writeFile(file, content);
        await f.complete(f.a, "fixture updated");

        const [change] = f.latest().changes;
        assert.equal(change?.label, name);
        assert.equal(change?.canRevert, true);
      },
      { lowercaseDrive: true },
    );
  },
);

test("a workspace exchanged at the same path cannot dispatch a prepared capture", async () => {
  await fixture(async (f) => {
    const moved = `${f.root}-old`;
    const commit = vi.fn();
    const capture = vi
      .spyOn(f.first.changeTracker as InstanceType<typeof WorkspaceChangeTracker>, "prepareRequest")
      .mockImplementation(async () => {
        await rename(f.root, moved);
        await mkdir(f.root);
        return { commit, dispose() {} };
      });
    try {
      f.compose("do not send to replacement", 1);
      f.dispatch({ type: "send", text: "do not send to replacement", revision: 1 });
      await vi.waitFor(() => assert.match(f.latest().status, /Request failed/));
      assert.deepEqual(f.clients.get(f.a.runtime).prompts, []);
      assert.equal(commit.mock.calls.length, 0);
    } finally {
      capture.mockRestore();
      await rm(f.root, { recursive: true, force: true });
      await rename(moved, f.root);
    }
  });
});

test("a sibling admitted during capture invalidates the new checkpoint before dispatch", async () => {
  await fixture(async (f) => {
    const { acquireAgentOperation } = require("../workspace/operations") as typeof import("../workspace/operations");
    const entered = deferred<void>();
    const resume = deferred<void>();
    const commit = vi.fn();
    const capture = vi
      .spyOn(f.first.changeTracker as InstanceType<typeof WorkspaceChangeTracker>, "prepareRequest")
      .mockImplementation(async () => {
        entered.resolve();
        await resume.promise;
        return { commit, dispose() {} };
      });
    let release = () => {};
    try {
      const accepted = f.send(f.a, "overlapping capture");
      await entered.promise;
      release = acquireAgentOperation(f.root, "sibling fixture", () => {});
      resume.resolve();
      await accepted;
      assert.deepEqual(commit.mock.calls, [[true]]);
      await f.complete(f.a, "result");
    } finally {
      resume.resolve();
      release();
      capture.mockRestore();
    }
  });
});

test("request ownership and Ready wait for one asynchronous checkpoint settlement", async () => {
  await fixture(async (f) => {
    const { hasOperation } = require("../workspace/operations") as typeof import("../workspace/operations");
    const held = deferred<Awaited<ReturnType<InstanceType<typeof WorkspaceChangeTracker>["finishRequest"]>>>();
    const tracker = f.first.changeTracker as InstanceType<typeof WorkspaceChangeTracker>;
    const settle = vi.spyOn(tracker, "finishRequest").mockReturnValue(held.promise);
    const client = f.clients.get(f.a.runtime);
    try {
      await f.send(f.a, "held settlement");
      client.complete("reply before settlement");
      await vi.waitFor(() => {
        assert.equal(settle.mock.calls.length, 1);
        assert.equal(f.latest().runtime.busy, true);
        assert.match(f.latest().status, /Finishing/);
      });
      assert.equal(hasOperation(f.root), true);
      assert.equal(f.latest().runtime.cancellable, false);
      held.resolve([]);
      await vi.waitFor(() => {
        assert.equal(hasOperation(f.root), false);
        assert.equal(f.latest().runtime.busy, false);
        assert.equal(f.latest().status, "Ready");
      });
      assert.equal(settle.mock.calls.length, 1);
    } finally {
      held.resolve([]);
      settle.mockRestore();
    }
  });
});

test("live titles follow Pi's first user message and session name, not drafts or later turns", async () => {
  await fixture(async (f) => {
    f.compose("unsent draft");
    assert.equal(f.row(f.a).title, "(no messages)");
    selectCode(f.root, "<<<PI_VSCODE_REQUEST_START>>>\nprivate attachment");
    await mock.registrations.get("pi.askSelection")();
    await f.send(f.a, "說明這段程式\n  的用途", 2);
    const title = "說明這段程式 的用途";
    assert.equal(f.row(f.a).title, title);
    await f.complete(f.a, "first answer");
    await f.send(f.a, "follow-up", 4);
    const b = await f.open();
    await f.complete(f.a, "second answer");
    assert.equal(f.row(f.a).title, title);
    assert.equal(f.row(b).title, "(no messages)");
    const picker = vi.fn(async (_choices: { id: string; label: string }[]) => undefined);
    mock.window.showQuickPick = picker;
    await f.manager.quickSwitch();
    assert.equal(picker.mock.calls[0]?.[0].find((item) => item.id === f.a.id)?.label, title);
    f.runtime.updateState({ sessionName: "  Code review\n notes " });
    assert.equal(f.row(f.a).title, "Code review notes");
    f.runtime.updateState({ sessionName: undefined });
    assert.equal(f.row(f.a).title, title);
    f.runtime.updateState({ sessionId: "replacement" });
    assert.equal(f.row(f.a).title, "(no messages)");
  });
});

test("saved-session refresh runs once after a reply and does not delay Ready or hold its lease", async () => {
  await fixture(async (f) => {
    const sessionHistory = require("../pi/sessions/sessionHistory") as typeof import("../pi/sessions/sessionHistory");
    const { hasOperation } = require("../workspace/operations") as typeof import("../workspace/operations");
    const scan = deferred<Awaited<ReturnType<typeof sessionHistory.listRecentPiSessions>>>();
    const list = vi.spyOn(sessionHistory, "listRecentPiSessions").mockReturnValue(scan.promise);
    try {
      await f.send(f.a, "one request");
      await f.complete(f.a, "one reply");
      await vi.waitFor(() => {
        assert.equal(f.latest().runtime.busy, false);
        assert.equal(f.latest().status, "Ready");
        assert.equal(f.latest().messages.at(-1)?.content, "one reply");
        assert.equal(list.mock.calls.length, 1);
      });
      assert.equal(hasOperation(f.root), false);
      scan.resolve([]);
      await nextTurn();
      assert.equal(list.mock.calls.length, 1);
    } finally {
      scan.resolve([]);
      list.mockRestore();
    }
  });
});

test("a delayed automatic scan cannot replace a newer explicit Sessions refresh", async () => {
  await fixture(async (f) => {
    const sessionHistory = require("../pi/sessions/sessionHistory") as typeof import("../pi/sessions/sessionHistory");
    const delayed = deferred<Awaited<ReturnType<typeof sessionHistory.listRecentPiSessions>>>();
    const list = vi
      .spyOn(sessionHistory, "listRecentPiSessions")
      .mockReturnValueOnce(delayed.promise)
      .mockResolvedValueOnce([{ key: "new", path: "/fixture-new", sessionId: "new", title: "New", updatedAt: 2 }]);
    try {
      f.manager.requestFinished(f.first, "request", "completed", true);
      await vi.waitFor(() => assert.equal(list.mock.calls.length, 1));
      await f.manager.refresh();
      assert.ok(f.rows().some((row: { id: string }) => row.id === "new"));
      delayed.resolve([{ key: "old", path: "/fixture-old", sessionId: "old", title: "Old", updatedAt: 1 }]);
      await nextTurn();
      assert.equal(
        f.rows().some((row: { id: string }) => row.id === "old"),
        false,
      );
      assert.ok(f.rows().some((row: { id: string }) => row.id === "new"));
    } finally {
      delayed.resolve([]);
      list.mockRestore();
    }
  });
});

test("automatic saved-session scans coalesce concurrent completions and retain the latest result", async () => {
  await fixture(async (f) => {
    const sessionHistory = require("../pi/sessions/sessionHistory") as typeof import("../pi/sessions/sessionHistory");
    const first = deferred<Awaited<ReturnType<typeof sessionHistory.listRecentPiSessions>>>();
    const second = deferred<Awaited<ReturnType<typeof sessionHistory.listRecentPiSessions>>>();
    const list = vi
      .spyOn(sessionHistory, "listRecentPiSessions")
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
      .mockResolvedValue([]);
    const done = (id: string) => f.manager.requestFinished(f.first, id, "completed", true);
    try {
      done("one");
      done("two");
      await vi.waitFor(() => assert.equal(list.mock.calls.length, 1));
      done("three");
      done("four");
      await nextTurn();
      assert.equal(list.mock.calls.length, 1);
      first.resolve([{ key: "old", path: "/fixture-old", sessionId: "old", title: "Old", updatedAt: 1 }]);
      await vi.waitFor(() => assert.equal(list.mock.calls.length, 2));
      second.resolve([{ key: "new", path: "/fixture-new", sessionId: "new", title: "New", updatedAt: 2 }]);
      await vi.waitFor(() => assert.ok(f.rows().some((row: { id: string }) => row.id === "new")));
      assert.equal(
        f.rows().some((row: { id: string }) => row.id === "old"),
        false,
      );
      assert.equal(list.mock.calls.length, 2);
    } finally {
      first.resolve([]);
      second.resolve([]);
      list.mockRestore();
    }
  });
});

test("streaming renders and sends only the assistant tail and retains inactive updates", async () => {
  await fixture(async (f) => {
    await f.send(f.a, "request A");
    const renderer = vi.spyOn(f.first.markdownRenderer, "renderBatch");
    const client = f.clients.get(f.a.runtime);
    const history = vi.spyOn(client, "getMessages");
    const formula = "$\\frac{1}{2}+\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}$";
    f.first.messages = Array.from({ length: 99 }, (_, index) => ({
      id: `old-${index}`,
      role: "assistant",
      content: `Derivation ${index}. ${`${formula} then `.repeat(8)}`,
    }));
    const delta = (text: string) =>
      client.emit({
        type: "message_update",
        assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: text },
      });
    client.emit({ type: "message_start", message: { role: "assistant", timestamp: 100 } });
    delta("First");
    await vi.waitFor(() => assert.equal(f.latest().messages.at(-1)?.content, "First"));
    const first = f.latest();
    const origin = f.binding();
    assert.equal(first.messages.length, 100);
    renderer.mockClear();
    const posted = f.view.webview.messages.length;
    delta(" streamed");
    delta(" tail");
    await vi.waitFor(() => assert.equal(f.view.webview.messages.at(-1)?.type, "transcriptTailPatch"));
    const patch = f.view.webview.messages.at(-1);
    assert.deepEqual(renderer.mock.calls, [[["First streamed tail"]]]);
    assert.equal(patch.baseRevision, first.transcriptRevision);
    assert.deepEqual(patch.sidebar, { entryId: f.a.id, bindingGeneration: origin.bindingGeneration });
    assert.equal(patch.id, first.messages.at(-1).id);
    assert.equal(f.view.webview.messages.length, posted + 1);
    assert.ok(Buffer.byteLength(JSON.stringify(patch)) < 512);
    assert.ok(Buffer.byteLength(JSON.stringify(first)) > 2_000_000);

    const b = await f.open();
    const bPosts = f.view.webview.messages.length;
    delta(" while inactive");
    await vi.waitFor(() => assert.equal(f.a.state.messages.at(-1).content, "First streamed tail while inactive"));
    assert.equal(
      f.view.webview.messages.slice(bPosts).some((message: any) => message.type === "transcriptTailPatch"),
      false,
    );
    f.dispatch({ type: "refreshTranscript" }, origin);
    assert.equal(f.latest().sidebar.entryId, b.id, "a stale recovery must not select A");
    f.dispatch({ type: "switchRecentSession", id: f.a.id });
    await vi.waitFor(() => assert.equal(f.latest().sidebar.entryId, f.a.id));
    const switched = f.latest();
    assert.equal(switched.messages.at(-1).content, "First streamed tail while inactive");
    assert.deepEqual(switched.messages.slice(0, -1), first.messages.slice(0, -1));

    f.dispatch({ type: "refreshTranscript" });
    await vi.waitFor(() => assert.ok(f.latest().transcriptRevision > switched.transcriptRevision));
    assert.deepEqual(f.latest().messages, switched.messages);
    assert.equal(history.mock.calls.length, 0, "recovery must not read Pi history");

    client.emit({
      type: "extension_ui_request",
      method: "setStatus",
      id: "status",
      statusKey: "phase",
      statusText: "Mixed update",
    });
    delta(" plus status");
    await vi.waitFor(() =>
      assert.equal(f.latest().messages.at(-1)?.content, "First streamed tail while inactive plus status"),
    );
    assert.equal(f.view.webview.messages.at(-1).type, "state");
  });
});

test("source envelopes reject stale sends and Stop; a late A acceptance cannot clear B's composer", async () => {
  await fixture(async (f) => {
    const acceptance = deferred<string>();
    f.acceptances.set(f.a.runtime, acceptance);
    await f.send(f.a, "delayed A", 4);
    const oldA = f.binding();
    const b = await f.open();
    f.compose("keep B draft", 4);
    const mark = f.view.webview.messages.length;
    f.dispatch({ type: "send", text: "wrong owner", revision: 4 }, oldA);
    f.dispatch({ type: "cancel" }, oldA);
    f.dispatch(
      { type: "sidebarViewState", text: "wrong draft", revision: 99, followingLatest: true, detailVisible: true },
      oldA,
    );
    acceptance.resolve("submitted");
    await vi.waitFor(() => assert.equal(f.a.composer.text, ""));
    assert.deepEqual(b.composer, { text: "keep B draft", revision: 4 });
    assert.equal(f.clients.get(b.runtime).prompts.length, 0);
    assert.equal(f.clients.get(f.a.runtime).aborts, 0);
    assert.ok(!f.view.webview.messages.slice(mark).some((message: any) => message.type === "clearInput"));
    await f.manager.select(f.a.id);
    assert.equal(f.latest().sidebar.composer.text, "");
    assert.notEqual(f.binding().bindingGeneration, oldA.bindingGeneration);
    f.dispatch({ type: "cancel" }, oldA);
    await nextTurn();
    assert.equal(f.clients.get(f.a.runtime).aborts, 0, "same entry with an old binding generation remains stale");
    await f.complete(f.a, "accepted by A only");
    await f.manager.select(b.id);
    assert.equal(f.latest().sidebar.composer.text, "keep B draft");
  });
});

test.each(["first", "second"])("R10 accepted %s text is cleared while its renderer is disposed", async (owner) => {
  await fixture(async (f) => {
    const entry = owner === "first" ? f.a : await f.open();
    const acceptance = deferred<string>();
    f.acceptances.set(entry.runtime, acceptance);
    await f.send(entry, "accepted while detached", 4);
    const starts = f.starts.length;
    f.view.dispose();
    assert.equal(f.manager.view, undefined);
    assert.equal(entry.controller.view, undefined);
    const mark = f.view.webview.messages.length;
    acceptance.resolve("submitted");
    await vi.waitFor(() => assert.deepEqual(entry.composer, { text: "", revision: 5 }));
    assert.equal(f.view.webview.messages.length, mark, "no message may reach the disposed renderer");
    await f.resolveView(false);
    assert.deepEqual(f.latest().sidebar.composer, { text: "", revision: 5, contextBlocked: false });
    assert.equal(f.starts.length, starts, "reconstruction must not reconnect the retained owner");
    assert.equal(f.clients.get(entry.runtime).prompts.length, 1);
    await f.complete(entry, "accepted once");
  });
});

test.each(["newer draft", "changed context"])(
  "R10 detached acceptance preserves %s and another entry's draft",
  async (change) => {
    await fixture(async (f) => {
      const acceptance = deferred<string>();
      f.acceptances.set(f.a.runtime, acceptance);
      await f.send(f.a, "original submission", 4);
      if (change === "newer draft") f.compose("keep newer input", 5);
      else {
        f.runtime.state = { ...f.runtime.currentState, sessionFile: path.join(f.root, "replacement.jsonl") };
        f.runtime.stateEmitter.fire(f.runtime.state);
      }
      const expected = { ...f.a.composer };
      const b = await f.open();
      f.compose("keep B input", 6);
      f.view.dispose();
      const accepted = vi.spyOn(f.a.controller.drafts, "accepted");
      try {
        acceptance.resolve("submitted");
        await vi.waitFor(() => assert.ok(accepted.mock.calls.some(([revision]) => revision === 4)));
        await nextTurn();
        assert.deepEqual(f.a.composer, expected);
        assert.equal(f.a.contextBlocked, change === "changed context");
        assert.deepEqual(b.composer, { text: "keep B input", revision: 6 });
        await f.resolveView(false);
        assert.equal(f.latest().sidebar.entryId, b.id);
        assert.equal(f.latest().sidebar.composer.text, "keep B input");
        await f.manager.select(f.a.id);
        assert.equal(f.latest().sidebar.composer.text, expected.text);
        assert.equal(f.latest().sidebar.composer.contextBlocked, change === "changed context");
      } finally {
        accepted.mockRestore();
      }
      await f.complete(f.a, "original accepted");
    });
  },
);

test("R10 detached acceptance clears only its inactive owner", async () => {
  await fixture(async (f) => {
    const acceptance = deferred<string>();
    f.acceptances.set(f.a.runtime, acceptance);
    await f.send(f.a, "accepted inactive A", 4);
    const b = await f.open();
    f.compose("keep B input", 6);
    f.view.dispose();
    acceptance.resolve("submitted");
    await vi.waitFor(() => assert.deepEqual(f.a.composer, { text: "", revision: 5 }));
    assert.deepEqual(b.composer, { text: "keep B input", revision: 6 });
    await f.resolveView(false);
    assert.equal(f.latest().sidebar.entryId, b.id);
    assert.equal(f.latest().sidebar.composer.text, "keep B input");
    await f.manager.select(f.a.id);
    assert.equal(f.latest().sidebar.composer.text, "");
    await f.complete(f.a, "inactive acceptance kept");
  });
});

test("R10 acceptance after reconstruction carries the registry's exact accepted revision", async () => {
  await fixture(async (f) => {
    const acceptance = deferred<string>();
    f.acceptances.set(f.a.runtime, acceptance);
    await f.send(f.a, "accepted after reconstruction", 4);
    f.view.dispose();
    await f.resolveView(false);
    assert.equal(f.latest().sidebar.composer.text, "accepted after reconstruction");
    const mark = f.view.webview.messages.length;
    acceptance.resolve("submitted");
    await vi.waitFor(() => assert.deepEqual(f.a.composer, { text: "", revision: 5 }));
    const clear = f.view.webview.messages.slice(mark).find((message: any) => message.type === "clearInput");
    assert.ok(clear);
    assert.equal(clear.expectedText, "accepted after reconstruction");
    assert.equal(clear.expectedRevision, 4);
    assert.equal(clear.sidebar.entryId, f.a.id);
    assert.deepEqual(clear.sidebar.composer, { text: "", revision: 5, contextBlocked: false });
    await f.complete(f.a, "reconstructed acceptance kept");
  });
});

test("unread results need a visible latest-following detail and the current result revision", async () => {
  await fixture(async (f) => {
    const b = await f.open();
    await f.send(b, "first B result");
    const oldB = f.binding();
    await f.manager.select(f.a.id);
    await f.complete(b, "first unread answer");
    assert.equal(f.row(b).unread, true);
    f.dispatch({ type: "acknowledgeResult", revision: 1 }, oldB);
    await nextTurn();
    assert.equal(f.row(b).unread, true);
    await f.manager.select(b.id);
    assert.equal(f.row(b).unread, true, "selection is not a rendered-result acknowledgement");
    const revision = f.latest().sidebar.resultRevision;
    assert.equal(revision, 1);
    f.compose("", 2, true, false);
    f.dispatch({ type: "acknowledgeResult", revision });
    assert.equal(f.row(b).unread, true);
    f.compose("", 2, false, true);
    f.dispatch({ type: "acknowledgeResult", revision });
    assert.equal(f.row(b).unread, true);
    f.compose("", 2, true, true);
    f.view.visible = false;
    f.dispatch({ type: "acknowledgeResult", revision });
    assert.equal(f.row(b).unread, true);
    f.view.visible = true;
    f.dispatch({ type: "acknowledgeResult", revision: revision + 1 });
    assert.equal(f.row(b).unread, true);
    f.dispatch({ type: "acknowledgeResult", revision });
    assert.equal(f.row(b).unread, false);
    await f.send(b, "second B result", 3);
    await f.manager.select(f.a.id);
    await f.complete(b, "newer unread answer");
    await f.manager.select(b.id);
    assert.equal(f.latest().sidebar.resultRevision, 2);
    f.compose("", 4);
    f.dispatch({ type: "acknowledgeResult", revision });
    assert.equal(f.row(b).unread, true, "an earlier rendered result cannot acknowledge the newer result");
    f.dispatch({ type: "acknowledgeResult", revision: 2 });
    assert.equal(f.row(b).unread, false);
  });
});

test("Stop cancels only the selected Sidebar runtime and preserves the sibling request", async () => {
  await fixture(async (f) => {
    await f.send(f.a, "keep A running");
    const b = await f.open();
    await f.send(b, "stop B only");
    f.dispatch({ type: "cancel" });
    await vi.waitFor(() => assert.equal(f.row(b)?.activity, "stopped"));
    assert.equal(f.clients.get(b.runtime).aborts, 1);
    assert.equal(f.clients.get(f.a.runtime).aborts, 0);
    assert.equal(f.clients.get(f.a.runtime).active, true);
    await f.manager.select(f.a.id);
    await f.complete(f.a, "A survived B Stop");
    assert.equal(f.clients.get(f.a.runtime).stops, 0);
  });
});

test.each(["capacity", "editor", "current", "missing"])(
  "row selection settles its unchanged source binding after %s",
  async (outcome) => {
    await fixture(async (f) => {
      const saved = path.join(f.root, "saved-navigation.jsonl");
      await writeFile(saved, `${JSON.stringify({ type: "session", id: "saved-navigation", cwd: f.root })}\n`);
      await f.manager.showSessions();
      const launcher = f.displayed();
      const savedRow = f.rows().find((row: any) => row.sessionId === "saved-navigation");
      assert.ok(savedRow);
      const releases: (() => void)[] = [];
      const reveal = vi.fn(() => true);
      if (outcome === "capacity") for (let i = 0; i < 8; i++) releases.push(f.slots.acquire());
      if (outcome === "editor") (f.manager as any).services.revealEditorSession = reveal;
      if (outcome === "current") await f.manager.select(f.a.id);
      const origin = f.binding();
      const entry = f.displayed();
      const mark = f.view.webview.messages.length;
      try {
        f.dispatch({
          type: "switchRecentSession",
          id: outcome === "current" ? f.a.id : outcome === "missing" ? "missing" : savedRow.id,
        });
        await vi.waitFor(() => {
          const reply = f.view.webview.messages
            .slice(mark)
            .find((message: any) => message.type === "sessionSwitchRejected");
          assert.ok(reply, "every row selection must settle if it leaves the binding unchanged");
          assert.equal(reply.sidebar.entryId, origin.entryId);
          assert.equal(reply.sidebar.bindingGeneration, origin.bindingGeneration);
        });
        assert.equal(f.displayed(), entry);
        assert.deepEqual(f.binding(), origin);
        assert.equal(f.entries().length, 2, "no runtime is admitted for a rejected or unchanged selection");
        if (outcome === "editor") assert.deepEqual(reveal.mock.calls, [[saved]]);
        if (outcome !== "current") assert.equal(f.displayed(), launcher);
      } finally {
        for (const release of releases) release();
      }
    });
  },
);

test("a late row selection completion cannot unlock a newer binding of the same launcher", async () => {
  await fixture(async (f) => {
    await writeFile(
      path.join(f.root, "saved-delayed.jsonl"),
      `${JSON.stringify({ type: "session", id: "saved-delayed", cwd: f.root })}\n`,
    );
    await f.manager.showSessions();
    const launcher = f.displayed();
    const row = f.rows().find((row: any) => row.sessionId === "saved-delayed");
    const validation = deferred<{ uri: MockUri; root: string }>();
    const manager = f.manager as any;
    const checkWorkspace = manager.workspace.bind(manager);
    let paused = false;
    const workspace = vi
      .spyOn(manager, "workspace")
      .mockImplementationOnce(checkWorkspace)
      .mockImplementationOnce(() => {
        paused = true;
        return validation.promise;
      });
    const root = { uri: MockUri.file(f.root), root: f.root };
    try {
      f.dispatch({ type: "switchRecentSession", id: row.id });
      await vi.waitFor(() => assert.equal(paused, true));
      f.manager.revealConversation(f.first);
      await f.manager.showSessions();
      assert.equal(f.displayed(), launcher);
      const mark = f.view.webview.messages.length;
      validation.resolve(root);
      await vi.waitFor(() => assert.equal(manager.navigating, false));
      assert.equal(f.displayed(), launcher);
      assert.equal(f.slots.count, 1);
      assert.ok(!f.view.webview.messages.slice(mark).some((message: any) => message.type === "sessionSwitchRejected"));
    } finally {
      validation.resolve(root);
      workspace.mockRestore();
    }
  });
});

test("returning to A redelivers a retained image evicted from the shared renderer by B", async () => {
  await fixture(async (f) => {
    const browserAssets = new Set<string>();
    const evictions: any[] = [];
    const post = f.view.webview.postMessage;
    f.view.webview.postMessage = async (message: any) => {
      const delivered = await post(message);
      if (message.type === "imageAsset" && !browserAssets.has(message.id)) {
        if (browserAssets.size === 100) {
          const id = browserAssets.values().next().value!;
          browserAssets.delete(id);
          evictions.push({ id, entryId: message.sidebar.entryId });
          f.dispatch(
            { type: "imageAssetEvicted", id },
            {
              entryId: message.sidebar.entryId,
              bindingGeneration: message.sidebar.bindingGeneration,
            },
          );
        }
        browserAssets.add(message.id);
      }
      return delivered;
    };
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6MZkAAAAASUVORK5CYII=",
      "base64",
    );
    const images = (entry: any, count: number, offset: number) => {
      const assets = Array.from({ length: count }, (_, i) =>
        entry.controller.imageAssets.store(
          "image/png",
          Buffer.concat([png, Buffer.from([offset + i])]).toString("base64"),
        ),
      );
      assert.ok(assets.every(Boolean));
      entry.controller.messages = [
        {
          id: `${entry.id}-images`,
          role: "user",
          content: "Retained images",
          attachments: assets.map((asset: any) => ({
            type: "image",
            assetId: asset.id,
            label: "retained.png",
            mimeType: asset.mimeType,
            width: asset.width,
            height: asset.height,
            availability: "available",
          })),
        },
      ];
      return assets;
    };
    const [aImage] = images(f.a, 1, 200);
    f.a.controller.refreshView();
    await nextTurn();
    assert.equal(browserAssets.has(aImage.id), true);
    const b = await f.open();
    images(b, 100, 0);
    b.controller.refreshView();
    await nextTurn();
    assert.equal(browserAssets.has(aImage.id), false);
    assert.ok(evictions.some((event) => event.id === aImage.id && event.entryId === b.id));
    assert.equal(f.a.controller.imageAssets.has(aImage.id), true, "A still owns the validated host payload");
    const mark = f.view.webview.messages.length;
    await f.manager.select(f.a.id);
    await nextTurn();
    const resent = f.view.webview.messages.slice(mark).filter((message: any) => message.type === "imageAsset");
    assert.equal(resent.length, 1);
    assert.equal(resent[0].id, aImage.id);
    assert.equal(resent[0].sidebar.entryId, f.a.id);
    assert.equal(browserAssets.has(aImage.id), true);
    f.a.controller.refreshView();
    await nextTurn();
    assert.equal(
      f.view.webview.messages.slice(mark).filter((message: any) => message.type === "imageAsset").length,
      1,
      "ordinary state refreshes must not resend payloads",
    );
  });
});

test("saved unloaded B gets an independent owner while A is busy and reuses it on reselection", async () => {
  await fixture(async (f) => {
    const saved = path.join(f.root, "saved-b.jsonl");
    const records = [
      { type: "session", id: "saved-B", cwd: f.root },
      { type: "session_info", name: "Saved B" },
      { type: "message", message: { role: "user", content: "saved B question" } },
      { type: "message", message: { role: "assistant", content: [{ type: "text", text: "saved B answer" }] } },
    ];
    const original = `${records.map((record) => JSON.stringify(record)).join("\n")}\n`;
    await writeFile(saved, original);
    await f.send(f.a, "A stays busy while loading B");
    await f.manager.showSessions();
    const savedRow = f.rows().find((row: any) => row.title === "Saved B");
    assert.ok(savedRow);
    f.dispatch({ type: "switchRecentSession", id: savedRow.id });
    await vi.waitFor(() => assert.equal(f.displayed().runtime.currentState.sessionId, "saved-B"));
    assert.deepEqual(f.warning.mock.calls, [], "opening a saved Sidebar session must not show a warning dialog");
    const b = f.displayed();
    await vi.waitFor(() => assert.ok(f.latest().messages.some((message: any) => message.content === "saved B answer")));
    assert.equal(b.runtime.currentState.sessionFile, saved);
    assert.equal(f.row(b).title, "Saved B");
    b.runtime.updateState({ sessionName: "Renamed B" });
    assert.equal(f.row(b).title, "Renamed B");
    assert.equal(f.clients.get(f.a.runtime).active, true);
    assert.equal(f.clients.get(f.a.runtime).aborts, 0);
    assert.equal(f.slots.count, 2, "the Sessions launcher itself must not consume an interactive slot");
    const count = f.starts.length;
    await f.manager.select(f.a.id);
    await f.manager.select(savedRow.id);
    assert.equal(f.displayed(), b);
    assert.equal(f.starts.length, count);
    assert.equal(await readFile(saved, "utf8"), original, "opening a saved session must not replace its history");
    await f.complete(f.a, "A completed independently");
  });
});

test("live titles use the first user request in mixed history when saved metadata is unavailable", async () => {
  await fixture(async (f) => {
    f.clients.get(f.runtime).getMessages = async () => [
      { role: "assistant", content: "not a title" },
      { role: "user", content: [{ type: "image" }] },
      { role: "toolResult", content: "not a title" },
      {
        role: "user",
        content: [{ type: "text", text: '<skill name="review" location="/skill">\nprivate\n</skill>\n\nmy change' }],
      },
      { role: "user", content: "follow-up" },
    ];
    await f.first.syncMessagesFromPi();
    assert.equal(f.row(f.a).title, "/skill:review my change");
  });
});

test("reselecting a conversation on an earlier page caches only the latest messages", async () => {
  await fixture(async (f) => {
    const b = await f.open();
    f.clients.get(b.runtime).getMessages = async () =>
      Array.from({ length: 150 }, (_, index) => ({ role: "user", content: `Line ${index}.` }));
    await b.controller.syncMessagesFromPi();
    assert.equal(f.row(b).title, "Line 0.", "the first message is outside the latest history window");
    await b.controller.handleMessage({
      type: "historyWindow",
      direction: "earlier",
      generation: b.controller.historySyncRevision,
    });
    assert.equal(b.controller.historyWindow.mode, "earlier");
    assert.equal(f.row(b).title, "Line 0.");
    await f.manager.select(f.a.id);
    await f.manager.select(b.id);
    assert.equal(b.controller.messages[0].content, "Line 0.");
    const cache = JSON.stringify(f.state.get("pi.sidebar.messages.v1"));
    assert.match(cache, /Line 149\./);
    assert.doesNotMatch(cache, /Line 0\./);
  });
});

test("the selected Sidebar owns the transcript cache; closing it restores the previous cache without touching terminal variables", async () => {
  await fixture(async (f) => {
    const before = new Map(f.state);
    const firstFile = f.runtime.currentState.sessionFile;
    const b = await f.open();
    assert.equal(b.controller.draftStore, f.first.draftStore);
    assert.equal(b.controller.backgroundAgents, f.first.backgroundAgents);
    assert.deepEqual(b.controller.messages, []);
    await b.runtime.initializeBridge();
    await f.send(b, "memory-only second transcript");
    await f.complete(b, "memory-only second answer");
    assert.match(JSON.stringify(f.state.get("pi.sidebar.messages.v1")), /memory-only second answer/);
    f.dispatch({ type: "closeSidebarSession" });
    await vi.waitFor(() => assert.ok(!f.entries().includes(b)));
    assert.deepEqual(f.state, before);
    assert.equal(f.runtime.currentState.sessionFile, firstFile);
    assert.equal(f.clients.get(f.runtime).stops, 0);
    assert.equal(f.environment.replace.mock.calls.length, 0);
    assert.equal(f.environment.clear.mock.calls.length, 0);
    assert.equal(f.slots.count, 1);
    assert.equal(f.latest().sidebar.canClose, true);
  });
});

test("shared editor/Sidebar capacity retains an unverified Sidebar slot and writer", async () => {
  await fixture(async (f) => {
    await f.editors.open();
    const editor = [...(f.editors as any).sessions][0] as any;
    await vi.waitFor(() => assert.ok(f.clients.has(editor.runtime)));
    const sidebar = [];
    for (let index = 0; index < 7; index++) sidebar.push(await f.open());
    assert.equal(f.slots.count, 9);
    await assert.rejects(f.manager.create(), /session slot/);
    await assert.rejects(f.editors.open(), /session slot/);
    const quarantined = sidebar[0];
    await f.manager.select(quarantined.id);
    const file = quarantined.runtime.currentState.sessionFile;
    f.clients.get(quarantined.runtime).emit({ type: "runtime_warning", warningCode: "cleanup-unverified" });
    f.dispatch({ type: "closeSidebarSession" });
    await vi.waitFor(() => assert.ok(quarantined.closing));
    await quarantined.closing;
    assert.equal(f.slots.count, 9);
    assert.ok(f.entries().includes(quarantined));
    assert.ok(!f.rows().some((row: any) => row.id === quarantined.id), "closed quarantine is not selectable live work");
    await assert.rejects(f.writers.reserve({}, file), /already open|not stopped safely/);
    await assert.rejects(f.manager.create(), /session slot/);
    const clean = sidebar[1];
    await f.manager.select(clean.id);
    f.dispatch({ type: "closeSidebarSession" });
    await vi.waitFor(() => assert.equal(f.slots.count, 8));
    assert.equal(f.clients.get(editor.runtime).stops, 0);
    assert.equal(f.clients.get(f.runtime).stops, 0);
    await f.editors.open();
    assert.equal(f.slots.count, 9, "verified Sidebar cleanup frees capacity for an editor session");
  });
});

test("native dialogs retain their runtime owner across Sidebar switches and ignore replies after close", async () => {
  await fixture(async (f) => {
    const a = await f.open();
    const b = await f.open();
    const inputs: { title: string; result: ReturnType<typeof deferred<string>> }[] = [];
    mock.window.showInputBox = async (options: { title: string }) => {
      const result = deferred<string>();
      inputs.push({ title: options.title, result });
      return result.promise;
    };
    const ca = f.clients.get(a.runtime);
    const cb = f.clients.get(b.runtime);
    ca.emit({ type: "extension_ui_request", id: "same-id", method: "input", title: "Question A" });
    cb.emit({ type: "extension_ui_request", id: "same-id", method: "input", title: "Question B" });
    await vi.waitFor(() => assert.equal(inputs.length, 2));
    assert.equal(f.row(a).activity, "waiting");
    assert.equal(f.row(b).activity, "waiting");
    await f.manager.select(a.id);
    f.dispatch({ type: "closeSidebarSession" });
    await vi.waitFor(() => assert.ok(!f.entries().includes(a)));
    assert.equal(cb.stops, 0);
    inputs.find((input) => input.title.includes("Question B"))!.result.resolve("answer to B");
    await vi.waitFor(() => assert.deepEqual(cb.replies, [{ id: "same-id", fields: { value: "answer to B" } }]));
    inputs.find((input) => input.title.includes("Question A"))!.result.resolve("late answer to closed A");
    await nextTurn();
    assert.deepEqual(ca.replies, []);
    assert.equal(f.row(b).activity, "idle");
    assert.equal(f.runtime.hasPendingExtensionDialogs, false);
  });
});

for (const action of ["create", "select", "showSessions"] as const) {
  test(`${action} cleans up a runtime when the conversation factory throws`, async () => {
    await fixture(async (f) => {
      const services = (f.manager as any).services;
      let failedRuntime: any;
      let shutdown: any;
      const factory = vi.spyOn(services, "createConversation").mockImplementation((runtime: any) => {
        failedRuntime = runtime;
        shutdown = vi.spyOn(runtime, "shutdown");
        throw new Error("injected conversation factory failure");
      });
      try {
        const saved = path.join(f.root, "factory-failure.jsonl");
        await writeFile(saved, `${JSON.stringify({ type: "session", id: "saved-failure", cwd: f.root })}\n`);
        (f.manager as any).summaries = [
          { key: "saved-failure", path: saved, sessionId: "saved-failure", title: "Saved", updatedAt: 0 },
        ];
        await assert.rejects(f.manager[action]("saved-failure"), /injected conversation factory failure/);
        assert.ok(failedRuntime);
        assert.equal(shutdown.mock.calls.length, 1);
        assert.equal(failedRuntime.disposed, true);
        assert.equal(f.entries().length, 1);
        assert.equal(f.displayed(), f.a);
        assert.equal(f.slots.count, 1, "verified factory cleanup must release any acquired slot");
      } finally {
        factory.mockRestore();
        shutdown?.mockRestore();
      }
    });
  });
}

test("post-entry setup failure retains admission until cleanup and disposes partial registrations", async () => {
  await fixture(async (f) => {
    const services = (f.manager as any).services;
    const dialogs = services.dialogs as any;
    const initialDialogs = dialogs.runtimeSubscriptions.size;
    const createConversation = services.createConversation;
    const cleanup = deferred<void>();
    let controllerDispose: any;
    let trackerDispose: any;
    let failedRuntime: any;
    const factory = vi.spyOn(services, "createConversation").mockImplementation((...args: any[]) => {
      const controller = createConversation(...args);
      failedRuntime = args[0];
      const shutdown = failedRuntime.shutdown.bind(failedRuntime);
      vi.spyOn(failedRuntime, "shutdown").mockImplementationOnce(async () => {
        await cleanup.promise;
        await shutdown();
      });
      controllerDispose = vi.spyOn(controller, "dispose");
      trackerDispose = vi.spyOn(controller.changeTracker, "dispose");
      return controller;
    });
    const checkpoint = vi.spyOn(f.window, "retain").mockImplementationOnce(() => {
      throw new Error("injected checkpoint registration failure");
    });
    try {
      const creation = assert.rejects(f.manager.create(), /injected checkpoint registration failure/);
      await vi.waitFor(() => assert.ok(f.entries().find((entry: any) => entry !== f.a)?.closing));
      assert.equal(f.slots.count, 2);
      assert.equal(f.entries().length, 2, "a partial entry remains owned until shutdown settles");
      assert.equal(dialogs.runtimeSubscriptions.size, initialDialogs + 1);
      cleanup.resolve();
      await creation;
      assert.equal(failedRuntime.disposed, true);
      assert.equal(controllerDispose.mock.calls.length, 1);
      assert.equal(trackerDispose.mock.calls.length, 1);
      assert.equal(dialogs.runtimeSubscriptions.size, initialDialogs);
      assert.equal(f.entries().length, 1);
      assert.equal(f.slots.count, 1);
      assert.equal(f.displayed(), f.a);
    } finally {
      cleanup.resolve();
      checkpoint.mockRestore();
      factory.mockRestore();
    }
  });
});

test("failed post-entry setup keeps slot, writer, and root quarantine for late cleanup warnings", async () => {
  await fixture(async (f) => {
    const services = (f.manager as any).services;
    const createConversation = services.createConversation;
    let failedRuntime: any;
    let controllerDispose: any;
    let trackerDispose: any;
    let failedClient: any;
    const initialDialogs = (services.dialogs as any).runtimeSubscriptions.size;
    const factory = vi.spyOn(services, "createConversation").mockImplementation((...args: any[]) => {
      const controller = createConversation(...args);
      failedRuntime = args[0];
      controllerDispose = vi.spyOn(controller, "dispose");
      trackerDispose = vi.spyOn(controller.changeTracker, "dispose");
      const shutdown = failedRuntime.shutdown.bind(failedRuntime);
      vi.spyOn(failedRuntime, "shutdown").mockImplementationOnce(async () => {
        await failedRuntime.ensureStarted(args[1]);
        failedClient = f.clients.get(failedRuntime);
        // The fixture replaces process creation, including the runtime's normal launch-root bookkeeping.
        failedRuntime.clientRoots.set(failedClient, f.root);
        const stop = failedClient.stop;
        failedClient.stop = async () => {
          await nextTurn();
          failedClient.emit({ type: "runtime_warning", warningCode: "cleanup-unverified" });
          await stop();
        };
        await shutdown();
      });
      return controller;
    });
    const attach = vi.spyOn(f.manager as any, "attach").mockImplementationOnce(() => {
      throw new Error("injected view setup failure");
    });
    try {
      await assert.rejects(f.manager.create(), /injected view setup failure/);
      const partial = f.entries().find((entry: any) => entry.runtime === failedRuntime);
      assert.ok(partial?.closing);
      assert.equal(partial.cleanupUnverified, true);
      assert.equal(f.slots.count, 2, "uncertain cleanup must not return the transferred reservation");
      assert.equal(failedRuntime.disposed, true);
      assert.equal(failedClient.stops, 1);
      assert.equal(controllerDispose.mock.calls.length, 1);
      assert.equal(trackerDispose.mock.calls.length, 1);
      assert.equal((services.dialogs as any).runtimeSubscriptions.size, initialDialogs);
      assert.equal(f.displayed(), f.a);
      await assert.rejects(f.writers.reserve({}, partial.runtime.currentState.sessionFile), /not stopped safely/);
      const { acquireOperation } = require("../workspace/operations") as typeof import("../workspace/operations");
      assert.throws(() => acquireOperation(f.root, "test exclusive operation"), /cleanup is unverified/);
      assert.ok(!f.rows().some((row: any) => row.id === partial.id));
    } finally {
      attach.mockRestore();
      factory.mockRestore();
    }
  });
});

test("navigation admission rejects overlapping actions before asynchronous workspace validation", async () => {
  await fixture(async (f) => {
    const b = await f.open();
    const c = await f.open();
    await f.manager.select(f.a.id);
    const paused = deferred<any>();
    const workspace = vi.spyOn(f.manager as any, "workspace").mockImplementationOnce(() => paused.promise);
    const pending = f.manager.select(b.id);
    try {
      await f.manager.select(c.id);
      assert.equal(f.displayed(), f.a, "a second navigation must not overtake the accepted selection");
      await assert.rejects(f.manager.quickSwitch(), /already pending/);
    } finally {
      paused.resolve({ uri: MockUri.file(f.root), root: f.root });
      await pending;
      workspace.mockRestore();
    }
    assert.equal(f.displayed(), b);
  });
});

test("inactive composer updates stay with their origin and enforce captured revisions", async () => {
  await fixture(async (f) => {
    f.compose("A original draft", 4);
    const b = await f.open();
    f.compose("B must stay unchanged", 7);
    f.clients.get(f.a.runtime).emit({
      type: "extension_ui_request",
      id: "A-editor-text",
      method: "set_editor_text",
      text: "A extension replacement",
    });
    await nextTurn();
    assert.deepEqual(f.a.composer, { text: "A extension replacement", revision: 5 });
    assert.deepEqual(b.composer, { text: "B must stay unchanged", revision: 7 });
    (f.manager as any).fromController(f.a, {
      type: "setInput",
      text: "stale picker",
      expectedRevision: 4,
      expectedText: "A original draft",
    });
    assert.equal(f.a.composer.text, "A extension replacement");
    (f.manager as any).fromController(f.a, {
      type: "appendDraft",
      text: "A recovered text",
      expectedRevision: 5,
    });
    assert.equal(f.a.composer.text, "A extension replacement\n\nA recovered text");
    await f.manager.select(f.a.id);
    assert.equal(f.latest().sidebar.composer.text, "A extension replacement\n\nA recovered text");
    assert.equal(f.latest().sidebar.composer.revision, 6);
    assert.equal(b.composer.text, "B must stay unchanged");
  });
});

test("inactive recovery handshakes and warnings are delivered only after their owner is selected", async () => {
  await fixture(async (f) => {
    f.compose("A guarded draft", 3);
    const b = await f.open();
    const mark = f.view.webview.messages.length;
    (f.manager as any).fromController(f.a, {
      type: "appendDraft",
      text: "A image recovery",
      expectedRevision: 3,
      recoveredDraftId: "A-recovery-id",
    });
    (f.manager as any).fromController(f.a, { type: "notice", level: "warning", message: "A-only warning" });
    assert.equal(f.a.composer.text, "A guarded draft", "attachment restoration must keep its existing handshake");
    assert.equal(f.a.pendingComposerUpdates.length, 1);
    assert.ok(
      !f.view.webview.messages
        .slice(mark)
        .some((message: any) => message.type === "appendDraft" || message.message === "A-only warning"),
    );
    await f.manager.select(f.a.id);
    const delivered = f.view.webview.messages
      .slice(mark)
      .filter((message: any) => message.type === "appendDraft" || message.message === "A-only warning");
    assert.equal(delivered.length, 2);
    assert.ok(delivered.every((message: any) => message.sidebar.entryId === f.a.id));
    assert.ok(delivered.every((message: any) => message.sidebar.entryId !== b.id));
    assert.equal(f.a.pendingComposerUpdates.length, 0);
  });
});

test("launcher submissions rejected at capacity settle without losing their originating draft", async () => {
  await fixture(async (f) => {
    await f.manager.showSessions();
    const launcher = f.displayed();
    const text = "keep launcher draft";
    f.compose(text, 5, true, false);
    const releases = Array.from({ length: 8 }, () => f.slots.acquire());
    try {
      const mark = f.view.webview.messages.length;
      f.dispatch({ type: "sendNewSession", text, revision: 5 });
      await vi.waitFor(() =>
        assert.ok(f.view.webview.messages.slice(mark).some((m: any) => m.type === "sendRejected")),
      );
      assert.equal(f.displayed(), launcher);
      assert.equal(launcher.composer.text, text);
      assert.equal(f.slots.count, 9);
    } finally {
      for (const release of releases) release();
    }
  });
});

test("cancelling the /resume picker settles the captured submission and preserves its draft", async () => {
  await fixture(async (f) => {
    mock.window.showOpenDialog = async () => undefined;
    f.compose("/resume", 1);
    const detailMark = f.view.webview.messages.length;
    f.dispatch({ type: "send", text: "/resume", revision: 1 });
    await vi.waitFor(() =>
      assert.ok(f.view.webview.messages.slice(detailMark).some((m: any) => m.type === "sendRejected")),
    );
    assert.equal(f.displayed(), f.a);
    assert.equal(f.a.composer.text, "/resume");
    assert.ok(!f.view.webview.messages.slice(detailMark).some((m: any) => m.type === "clearInput"));
    await f.manager.showSessions();
    const launcher = f.displayed();
    f.compose("/resume", 3, true, false);
    const mark = f.view.webview.messages.length;
    f.dispatch({ type: "sendNewSession", text: "/resume", revision: 3 });
    await vi.waitFor(() => assert.ok(f.view.webview.messages.slice(mark).some((m: any) => m.type === "sendRejected")));
    assert.equal(f.displayed(), launcher);
    assert.equal(launcher.composer.text, "/resume");
  });
});

test("promoted launcher retains acceptance ownership then saves later drafts under its session", async () => {
  await fixture(async (f) => {
    f.first.draftStore.enable();
    await f.manager.showSessions();
    const entry = f.displayed();
    f.compose("launcher request", 2, true, false);
    const drafts = (entry.controller as any).drafts;
    assert.equal(drafts.scope, "sessions");
    f.dispatch({ type: "draftChanged", binding: drafts.binding.id, revision: 2, text: "launcher request" });
    await nextTurn();
    assert.equal(f.first.draftStore.get("sessions")?.text, "launcher request");
    f.dispatch({ type: "sendNewSession", text: "launcher request", revision: 2 });
    await vi.waitFor(() => assert.equal(f.clients.get(entry.runtime)?.active, true));
    assert.deepEqual(f.warning.mock.calls, [], "sending from Sessions must not show a warning dialog");
    assert.equal(f.row(entry).title, "launcher request");
    await vi.waitFor(() => assert.equal(entry.composer.text, ""));
    assert.equal(drafts.scope, "session");
    assert.notEqual(drafts.binding.owner, "sessions");
    assert.equal(f.first.draftStore.get("sessions"), undefined, "acceptance clears only the captured launcher draft");
    f.compose("later session-only draft", 7);
    f.dispatch({ type: "draftChanged", binding: drafts.binding.id, revision: 7, text: "later session-only draft" });
    await nextTurn();
    assert.equal(f.first.draftStore.get(drafts.binding.owner)?.text, "later session-only draft");
    await f.manager.showSessions();
    assert.notEqual(f.displayed(), entry);
    assert.equal(f.first.draftStore.get("sessions"), undefined);
    assert.equal(f.displayed().composer.text, "");
    await f.complete(entry, "result after draft handoff");
    const controlled = f.displayed();
    f.dispatch({ type: "pickModel" });
    const controlledDrafts = (controlled.controller as any).drafts;
    await vi.waitFor(() => {
      assert.equal(controlledDrafts.scope, "session");
      assert.ok(controlledDrafts.binding.owner);
      assert.notEqual(controlledDrafts.binding.owner, "sessions");
    });
    f.compose("control-promoted session draft", 9);
    f.dispatch({
      type: "draftChanged",
      binding: controlledDrafts.binding.id,
      revision: 9,
      text: "control-promoted session draft",
    });
    await nextTurn();
    assert.equal(f.first.draftStore.get(controlledDrafts.binding.owner)?.text, "control-promoted session draft");
    assert.equal(f.first.draftStore.get("sessions"), undefined);
  });
});

test("background token events do not repeat unchanged list metadata or copy the active composer", async () => {
  await fixture(async (f) => {
    await f.send(f.a, "stream A");
    const b = await f.open();
    f.compose("B draft", 9);
    await nextTurn();
    const mark = f.view.webview.messages.length;
    for (let i = 0; i < 20; i++) f.clients.get(f.a.runtime).emit({ type: "message_update" });
    await nextTurn();
    const updates = f.view.webview.messages.slice(mark).filter((m: any) => m.type === "sidebarSessions");
    assert.equal(updates.length, 0);
    assert.deepEqual(b.composer, { text: "B draft", revision: 9 });
    await f.complete(f.a, "settled A result");
  });
});

test("factory failure before entry creation still retains admission on uncertain shutdown", async () => {
  await fixture(async (f) => {
    const services = (f.manager as any).services;
    let failedRuntime: any;
    const factory = vi.spyOn(services, "createConversation").mockImplementation((runtime: any) => {
      failedRuntime = runtime;
      const shutdown = runtime.shutdown.bind(runtime);
      vi.spyOn(runtime, "shutdown").mockImplementationOnce(async () => {
        await nextTurn();
        runtime.eventEmitter.fire({ type: "runtime_warning", warningCode: "cleanup-unverified" });
        await shutdown();
      });
      throw new Error("injected factory failure with uncertain cleanup");
    });
    try {
      await assert.rejects(f.manager.create(), /injected factory failure with uncertain cleanup/);
      assert.equal(failedRuntime.disposed, true);
      assert.equal(f.slots.count, 2);
      assert.equal(f.entries().length, 1, "a controller-less failure must not fabricate a selectable entry");
      assert.equal(f.displayed(), f.a);
    } finally {
      factory.mockRestore();
    }
  });
});

test.each(["same-owner", "cross-owner"] as const)(
  "out-of-order %s refreshes keep the newest saved index",
  async (mode) => {
    await fixture(async (f) => {
      await vi.waitFor(() => assert.equal(f.first.status, "Ready"));
      const latestOwner = mode === "cross-owner" ? await f.open() : f.a;
      await f.manager.select(f.a.id);
      const [olderIndex, newerIndex] = ["older-index", "newer-index"].map((id) => [
        { key: id, path: path.join(f.root, `${id}.jsonl`), sessionId: id, title: id, updatedAt: 0 },
      ]);
      const olderScan = deferred<import("../pi/sessions/sessionHistory").PiSessionSummary[]>();
      const newerScan = deferred<import("../pi/sessions/sessionHistory").PiSessionSummary[]>();
      const scans = vi
        .spyOn(require("../pi/sessions/sessionHistory"), "listRecentPiSessions")
        .mockImplementationOnce(() => olderScan.promise)
        .mockImplementationOnce(() => newerScan.promise);
      const pending: Promise<void>[] = [];
      try {
        const older = f.manager.refresh();
        pending.push(older);
        await f.manager.select(latestOwner.id);
        const newer = f.manager.refresh();
        pending.push(newer);
        assert.deepEqual(scans.mock.calls, [
          [f.a.runtime.currentState.sessionFile, f.a.runtime.currentCwd],
          [latestOwner.runtime.currentState.sessionFile, latestOwner.runtime.currentCwd],
        ]);
        newerScan.resolve(newerIndex);
        await newer;
        assert.deepEqual((f.manager as any).summaries, newerIndex);
        olderScan.resolve(olderIndex);
        await older;
        assert.deepEqual((f.manager as any).summaries, newerIndex);
        assert.ok(f.rows().some((row: any) => row.id === "newer-index"));
        assert.ok(!f.rows().some((row: any) => row.id === "older-index"));
      } finally {
        olderScan.resolve([]);
        newerScan.resolve([]);
        await Promise.all(pending);
        scans.mockRestore();
      }
    });
  },
);

test("selection changes without a newer scan preserve the saved index on stale refresh completion", async () => {
  await fixture(async (f) => {
    await vi.waitFor(() => assert.equal(f.first.status, "Ready"));
    const b = await f.open();
    await f.manager.select(f.a.id);
    const [retainedIndex, staleIndex] = ["retained-index", "stale-index"].map((id) => [
      { key: id, path: path.join(f.root, `${id}.jsonl`), sessionId: id, title: id, updatedAt: 0 },
    ]);
    const staleScan = deferred<import("../pi/sessions/sessionHistory").PiSessionSummary[]>();
    const scans = vi
      .spyOn(require("../pi/sessions/sessionHistory"), "listRecentPiSessions")
      .mockResolvedValueOnce(retainedIndex)
      .mockImplementationOnce(() => staleScan.promise);
    const pending: Promise<void>[] = [];
    try {
      await f.manager.refresh();
      assert.deepEqual((f.manager as any).summaries, retainedIndex);
      const stale = f.manager.refresh();
      pending.push(stale);
      await f.manager.select(b.id);
      assert.equal(f.displayed(), b);
      assert.equal(scans.mock.calls.length, 2, "selection must not start a newer scan in this regression");
      staleScan.resolve(staleIndex);
      await stale;
      assert.equal(scans.mock.calls.length, 2);
      assert.deepEqual((f.manager as any).summaries, retainedIndex);
      assert.ok(f.rows().some((row: any) => row.id === "retained-index"));
      assert.ok(!f.rows().some((row: any) => row.id === "stale-index"));
    } finally {
      staleScan.resolve([]);
      await Promise.all(pending);
      scans.mockRestore();
    }
  });
});

test.each([
  { owner: "first", readiness: "reconstructed" },
  { owner: "first", readiness: "repeated" },
  { owner: "second", readiness: "reconstructed" },
  { owner: "second", readiness: "repeated" },
])("R6 $readiness renderer readiness restores only the selected $owner images", async ({ owner, readiness }) => {
  await fixture(async (f) => {
    await vi.waitFor(() => assert.equal(f.first.status, "Ready"));
    const b = await f.open();
    const selected = owner === "first" ? f.a : b;
    const inactive = owner === "first" ? b : f.a;
    await f.manager.select(selected.id);
    f.compose("retained selected draft", 7);
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6MZkAAAAASUVORK5CYII=",
      "base64",
    );
    const retainImages = (entry: any, offset: number) => {
      const data = (suffix: number) => Buffer.concat([png, Buffer.from([suffix])]).toString("base64");
      const transcript = entry.controller.imageAssets.store("image/png", data(offset));
      assert.ok(transcript);
      entry.controller.messages = [
        {
          id: `${entry.id}-ready-image`,
          role: "user",
          content: "Retained transcript image",
          attachments: [
            {
              type: "image",
              assetId: transcript.id,
              label: "transcript.png",
              mimeType: transcript.mimeType,
              width: transcript.width,
              height: transcript.height,
              availability: "available",
            },
          ],
        },
      ];
      entry.controller.attachments.attachPastedImage({
        type: "pasteImage",
        mimeType: "image/png",
        data: data(offset + 1),
        fileName: "composer.png",
      });
      entry.controller.refreshView();
      const composer = entry.controller.attachments.summaries[0];
      assert.ok(composer?.assetId);
      return [transcript.id, composer.assetId].sort();
    };
    const expected = retainImages(selected, 10);
    const excluded = retainImages(inactive, 20);
    await vi.waitFor(() => {
      assert.equal(selected.controller.renderTimer, undefined);
      assert.equal(inactive.controller.renderTimer, undefined);
    });
    await nextTurn();
    const starts = f.starts.length;
    const firstConnect = vi.spyOn(f.first, "connectSidebarSession");
    const selectedRefresh = vi.spyOn(selected.controller, "refreshView");
    const inactiveRefresh = vi.spyOn(inactive.controller, "refreshView");
    try {
      f.view.webview.messages.length = 0;
      if (readiness === "reconstructed") {
        f.first.resolveWebviewView(f.view);
        await nextTurn();
        assert.ok(!f.view.webview.messages.some((message: any) => message.type === "imageAsset"));
      }
      const mark = f.view.webview.messages.length;
      f.view.receive({ type: "ready" });
      await vi.waitFor(() => {
        const images = f.view.webview.messages.slice(mark).filter((message: any) => message.type === "imageAsset");
        assert.deepEqual(
          images.map((image: any) => image.id).sort(),
          expected,
          `${readiness} readiness must restore transcript and composer payloads`,
        );
        assert.ok(images.every((image: any) => image.sidebar.entryId === selected.id));
        assert.ok(images.every((image: any) => !excluded.includes(image.id)));
      });
      assert.deepEqual(selectedRefresh.mock.calls, [[true]]);
      assert.equal(inactiveRefresh.mock.calls.length, 0);
      assert.equal(f.latest().sidebar.entryId, selected.id);
      assert.equal(f.latest().sidebar.composer.text, "retained selected draft");
      assert.equal(f.latest().sidebar.composer.revision, 7);
      assert.deepEqual(
        [f.latest().messages[0].attachments[0].assetId, f.latest().attachments[0].assetId].sort(),
        expected,
      );
      selected.controller.refreshView();
      await nextTurn();
      assert.equal(
        f.view.webview.messages.slice(mark).filter((message: any) => message.type === "imageAsset").length,
        2,
        "ordinary state updates must not repeat image payloads",
      );
      assert.equal(firstConnect.mock.calls.length, 0, "readiness must not reconnect an already-connected First");
      assert.equal(f.starts.length, starts);
    } finally {
      firstConnect.mockRestore();
      selectedRefresh.mockRestore();
      inactiveRefresh.mockRestore();
    }
  });
});

test.each(["pi.switchSession", "pi.previousSession", "pi.nextSession"])(
  "R8 cold native %s discovers saved sessions before the first Sidebar resolution",
  async (command) => {
    await fixture(
      async (f) => {
        const saved = path.join(f.root, "cold-saved.jsonl");
        const original = `${[
          { type: "session", id: "cold-saved", cwd: f.root },
          { type: "session_info", name: "Cold saved conversation" },
          { type: "message", message: { role: "assistant", content: [{ type: "text", text: "cold saved answer" }] } },
        ]
          .map((record) => JSON.stringify(record))
          .join("\n")}\n`;
        await writeFile(saved, original);
        assert.equal(f.runtime.currentState.sessionFile, undefined);
        assert.equal(f.starts.length, 0);
        assert.equal((f.manager as any).view, undefined);
        const focus = vi.spyOn(mock.commands, "executeCommand");
        const picker = vi.fn(async (choices: any[]) => {
          const choice = choices.find((item) => item.label === "Cold saved conversation");
          assert.ok(choice, "cold discovery must offer the saved session in the native picker");
          return choice;
        });
        mock.window.showQuickPick = picker;
        try {
          await mock.registrations.get(command)();
          const selected = f.displayed();
          assert.notEqual(selected, f.a);
          assert.equal(selected.runtime.currentState.sessionFile, saved);
          assert.equal(f.starts.length, 2, "only First and the selected saved owner may start");
          assert.equal(f.starts.filter((start: any) => start.runtime === f.runtime).length, 1);
          assert.deepEqual(f.starts.find((start: any) => start.runtime === selected.runtime).initial, {
            file: saved,
            sessionId: "cold-saved",
          });
          assert.ok(focus.mock.calls.some(([id]) => id === "pi.chatView.focus"));
          assert.equal(picker.mock.calls.length, command === "pi.switchSession" ? 1 : 0);
          assert.equal(f.clients.get(f.runtime).prompts.length, 0);
          assert.equal(f.clients.get(selected.runtime).prompts.length, 0);
          await f.resolveView();
          assert.equal(f.latest().sidebar.entryId, selected.id);
          assert.ok(f.latest().messages.some((message: any) => message.content === "cold saved answer"));
          await f.manager.select(f.a.id);
          await f.manager.select(selected.id);
          assert.equal(f.starts.length, 2, "resolution and reselection must reuse the two established owners");
          assert.equal(await readFile(saved, "utf8"), original);
        } finally {
          focus.mockRestore();
        }
      },
      { resolveView: false },
    );
  },
);

test.each(["repeated Previous", "direction reversal"])(
  "R12 native cycling preserves saved-session order across lazy loading: %s",
  async (route) => {
    await fixture(async (f) => {
      const originals = new Map<string, string>();
      for (const [index, id] of ["A", "B", "C"].entries()) {
        const file = path.join(f.root, `cycle-${id}.jsonl`);
        const text = `${JSON.stringify({ type: "session", id: `cycle-${id}`, cwd: f.root })}\n`;
        await writeFile(file, text);
        const timestamp = new Date(Date.UTC(2025, 0, 3 - index));
        await utimes(file, timestamp, timestamp);
        originals.set(file, text);
      }
      await f.manager.refresh();
      assert.deepEqual(
        f.rows().map((row: any) => row.sessionId),
        [f.runtime.currentState.sessionId, "cycle-A", "cycle-B", "cycle-C"],
      );
      const switchSession = vi.spyOn(Runtime.prototype, "switchSession");
      try {
        await mock.registrations.get("pi.previousSession")();
        const c = f.displayed();
        assert.equal(c.runtime.currentState.sessionId, "cycle-C");
        if (route === "direction reversal") {
          await mock.registrations.get("pi.nextSession")();
          assert.equal(f.displayed().id, f.a.id, "Next from lazily opened C must return to First");
          await mock.registrations.get("pi.previousSession")();
          assert.equal(f.displayed(), c, "reversing again must reuse the retained C owner");
        } else {
          for (const id of ["cycle-B", "cycle-A", f.runtime.currentState.sessionId]) {
            await mock.registrations.get("pi.previousSession")();
            assert.equal(f.displayed().runtime.currentState.sessionId, id);
          }
          assert.equal(f.displayed(), f.a);
          await mock.registrations.get("pi.previousSession")();
          assert.equal(f.displayed(), c, "the next complete cycle must keep the original order");
        }
        assert.equal(switchSession.mock.calls.length, 0, "navigation must not mutate an existing RPC session");
        assert.equal(f.starts.length, route === "direction reversal" ? 2 : 4);
        assert.equal(f.slots.count, route === "direction reversal" ? 2 : 4);
        for (const entry of f.entries()) assert.deepEqual(f.clients.get(entry.runtime)?.prompts ?? [], []);
        for (const [file, text] of originals) assert.equal(await readFile(file, "utf8"), text);
      } finally {
        switchSession.mockRestore();
      }
    });
  },
);

test.each(["pi.switchSession", "pi.previousSession", "pi.nextSession"])(
  "native %s reveals an already-resolved hidden Sidebar after selection",
  async (command) => {
    await fixture(async (f) => {
      const destination = await f.open();
      await f.manager.select(f.a.id);
      f.view.visible = false;
      mock.window.showQuickPick = async (choices: { id: string }[]) =>
        choices.find((item) => item.id === destination.id);
      const focus = vi.spyOn(mock.commands, "executeCommand").mockImplementation(async (id) => {
        assert.equal(id, "pi.chatView.focus");
        assert.equal(f.displayed(), destination, "focus must follow a successful Sidebar selection");
        f.view.visible = true;
      });
      try {
        await mock.registrations.get(command)();
        assert.equal(f.displayed(), destination);
        assert.equal(f.view.visible, true, "the hidden Sidebar must become visible");
        assert.deepEqual(focus.mock.calls, [["pi.chatView.focus"]]);
        assert.equal(f.starts.length, 2, "retained selection must reuse the destination runtime");
      } finally {
        focus.mockRestore();
      }
    });
  },
);

test("native switching does not focus the Sidebar after picker cancellation or capacity rejection", async () => {
  await fixture(async (f) => {
    const saved = path.join(f.root, "cancel-native-selection.jsonl");
    await writeFile(saved, `${JSON.stringify({ type: "session", id: "cancel-native-selection", cwd: f.root })}\n`);
    f.view.visible = false;
    const focus = vi.spyOn(mock.commands, "executeCommand");
    try {
      await mock.registrations.get("pi.switchSession")();
      mock.window.showQuickPick = async (choices: { id: string }[]) => {
        const row = f.rows().find((item: any) => item.sessionId === "cancel-native-selection");
        const choice = choices.find((item) => item.id === row?.id);
        assert.ok(choice);
        return choice;
      };
      const releases = Array.from({ length: 8 }, () => f.slots.acquire());
      try {
        await assert.rejects(mock.registrations.get("pi.switchSession")(), /session slot/);
      } finally {
        for (const release of releases) release();
      }
      assert.deepEqual(focus.mock.calls, []);
      assert.equal(f.displayed(), f.a);
      assert.equal(f.view.visible, false);
      assert.equal(f.slots.count, 1);
    } finally {
      focus.mockRestore();
    }
  });
});

test("native cycling advances past an editor-owned session in either direction without taking panel focus", async () => {
  await fixture(async (f) => {
    await f.editors.open();
    const editor = [...(f.editors as any).sessions][0];
    await vi.waitFor(() => assert.ok(f.clients.has(editor.runtime)));
    const saved = path.join(f.root, "after-editor.jsonl");
    await writeFile(saved, `${JSON.stringify({ type: "session", id: "after-editor", cwd: f.root })}\n`);
    const older = new Date(Date.UTC(2025, 0, 1));
    await utimes(saved, older, older);
    await f.manager.refresh();
    assert.deepEqual(
      f.rows().map((row: any) => row.sessionId),
      [f.runtime.currentState.sessionId, editor.runtime.currentState.sessionId, "after-editor"],
    );
    assert.deepEqual(
      f.warning.mock.calls.map((call: unknown[]) => call.slice(1)),
      [[{ modal: true }, "Open Session"]],
    );
    f.warning.mockClear();
    const focus = vi.spyOn(mock.commands, "executeCommand");
    try {
      const next = mock.registrations.get("pi.nextSession");
      const previous = mock.registrations.get("pi.previousSession");
      await next();
      assert.equal(editor.panel.reveals, 1);
      assert.equal(f.displayed(), f.a);
      assert.deepEqual(focus.mock.calls, [], "revealing the editor must not focus the Sidebar");
      assert.deepEqual(f.warning.mock.calls, [], "revealing the existing writer must not ask for admission");
      assert.equal(f.starts.length, 2);
      await next();
      const destination = f.displayed();
      assert.equal(destination.runtime.currentState.sessionId, "after-editor");
      assert.equal(editor.panel.reveals, 1);
      await previous();
      assert.equal(editor.panel.reveals, 2);
      assert.equal(f.displayed(), destination);
      assert.deepEqual(focus.mock.calls, [["pi.chatView.focus"]]);
      await previous();
      assert.equal(f.displayed(), f.a);
      assert.equal(editor.panel.reveals, 2);
      assert.equal(f.starts.length, 3);
      assert.equal(f.slots.count, 3);
      assert.deepEqual(focus.mock.calls, [["pi.chatView.focus"], ["pi.chatView.focus"]]);
    } finally {
      focus.mockRestore();
    }
  });
});

test("R13 browsing Sessions preserves First's restorable checkpoint without enabling concurrent safety", async () => {
  await fixture(async (f) => {
    const file = path.join(f.root, "checkpoint.txt");
    await writeFile(file, "before browsing\n");
    const tracker = f.first.changeTracker;
    await tracker.startRequest(f.root, f.runtime.currentState.sessionId);
    tracker.captureToolEvent({
      type: "tool_execution_start",
      toolName: "write",
      args: { path: "checkpoint.txt", content: "covered result\n" },
    });
    await writeFile(file, "covered result\n");
    const [change] = (await tracker.finishRequest()) ?? [];
    assert.ok(change);
    assert.equal(change.canRevert, true);
    const safety = vi.spyOn(WorkspaceChangeTracker.prototype, "enableConcurrentSafety");
    const invalidate = vi.spyOn(tracker, "invalidateCheckpoints");
    const starts = f.starts.length;
    try {
      for (let index = 0; index < 2; index++) {
        await f.manager.showSessions();
        const launcher = f.displayed();
        assert.equal(f.clients.has(launcher.runtime), false);
        f.dispatch({ type: "draftSelect", scope: "session" });
        await vi.waitFor(() => assert.equal(f.displayed(), f.a));
      }
      assert.equal(safety.mock.calls.length, 0, "a display-only launcher is not a competing writer");
      assert.equal(invalidate.mock.calls.length, 0);
      assert.equal(f.slots.count, 1);
      assert.equal(f.starts.length, starts);
      assert.equal(tracker.changes[0].canRevert, true);
      tracker.revert(change.id);
      assert.equal(await readFile(file, "utf8"), "before browsing\n");
    } finally {
      safety.mockRestore();
      invalidate.mockRestore();
    }
  });
});

test.each(["captured launcher send", "admitted second"])(
  "R13 %s enables concurrent safety before the competing prompt",
  async (route) => {
    await fixture(async (f) => {
      const safety = vi.spyOn(WorkspaceChangeTracker.prototype, "enableConcurrentSafety");
      const invalidate = vi.spyOn(f.first.changeTracker, "invalidateCheckpoints");
      const prompt = vi.spyOn(Runtime.prototype, "prompt");
      try {
        await f.manager.showSessions();
        const launcher = f.displayed();
        assert.equal(safety.mock.calls.length, 0);
        assert.equal(invalidate.mock.calls.length, 0);
        let entry: any;
        if (route === "captured launcher send") {
          f.compose("captured competing request", 4, true, false);
          f.dispatch({ type: "sendNewSession", text: "captured competing request", revision: 4 });
          await vi.waitFor(() => assert.equal(f.clients.get(launcher.runtime)?.active, true));
          entry = launcher;
          assert.equal(f.displayed(), entry);
          await vi.waitFor(() => assert.deepEqual(entry.composer, { text: "", revision: 5 }));
        } else {
          await f.manager.select(f.a.id);
          assert.equal(await f.manager.create(), true);
          entry = f.displayed();
          assert.notEqual(entry, launcher);
          assert.equal(f.clients.has(entry.runtime), false);
          await f.send(entry, "captured competing request", 4);
        }
        assert.equal(f.slots.count, 2);
        const targets = safety.mock.contexts;
        for (const tracker of [f.first.changeTracker, entry.tracker]) {
          const index = targets.indexOf(tracker);
          assert.notEqual(index, -1, "both admitted writer trackers need concurrent safety");
          assert.deepEqual(safety.mock.calls[index], [f.root]);
          assert.ok(safety.mock.invocationCallOrder[index] < prompt.mock.invocationCallOrder[0]);
        }
        assert.ok(invalidate.mock.calls.length > 0);
        assert.ok(invalidate.mock.invocationCallOrder[0] < prompt.mock.invocationCallOrder[0]);
        assert.equal(f.clients.get(entry.runtime).prompts.length, 1);
        assert.match(f.clients.get(entry.runtime).prompts[0], /captured competing request/);
        assert.deepEqual(f.clients.get(f.runtime).prompts, []);
        await f.complete(entry, "competing request settled");
      } finally {
        safety.mockRestore();
        invalidate.mockRestore();
        prompt.mockRestore();
      }
    });
  },
);

for (const [text, command] of [
  ["/settings", "pi.openPiConfiguration"],
  ["/extension-settings", "pi.openSettings"],
]) {
  test.each([
    [0, "accepted"],
    [8, "accepted"],
    [0, "rejected"],
    [8, "rejected"],
  ] as const)(`R14 Sessions %s slots: local ${text} is %s without admission`, async (used, outcome) => {
    await fixture(async (f) => {
      await f.manager.showSessions();
      const launcher = f.displayed();
      const releases = Array.from({ length: used }, () => f.slots.acquire());
      const warning = vi.fn(async () => undefined);
      mock.window.showWarningMessage = warning;
      const acquire = vi.spyOn(f.slots, "acquire");
      const execute = vi.spyOn(mock.commands, "executeCommand").mockImplementation(async () => {
        if (outcome === "rejected") throw new Error("local settings command rejected");
      });
      const starts = f.starts.length;
      const rawText = `  ${text}  `;
      f.compose(rawText, 4, true, false);
      const origin = f.binding();
      const mark = f.view.webview.messages.length;
      try {
        f.dispatch({ type: "sendNewSession", text: rawText, revision: 4 }, origin);
        await vi.waitFor(() => assert.deepEqual(execute.mock.calls, [[command]]));
        const settlementType = outcome === "accepted" ? "clearInput" : "sendRejected";
        await vi.waitFor(() =>
          assert.equal(
            f.view.webview.messages.slice(mark).filter((message: any) => message.type === settlementType).length,
            1,
          ),
        );
        const settlements = f.view.webview.messages
          .slice(mark)
          .filter((message: any) => ["clearInput", "sendRejected"].includes(message.type));
        assert.equal(settlements.length, 1);
        const [settlement] = settlements;
        assert.equal(settlement.sidebar.entryId, origin.entryId);
        assert.equal(settlement.sidebar.bindingGeneration, origin.bindingGeneration);
        if (outcome === "accepted") {
          assert.equal(settlement.expectedText, rawText);
          assert.equal(settlement.expectedRevision, 4);
          assert.deepEqual(launcher.composer, { text: "", revision: 5 });
        } else assert.deepEqual(launcher.composer, { text: rawText, revision: 4 });
        assert.equal(warning.mock.calls.length, 0, "local settings must not ask to Open Session");
        assert.equal(acquire.mock.calls.length, 0, "local settings must not even attempt slot admission");
        assert.equal(f.slots.count, used + 1);
        assert.equal(f.starts.length, starts);
        assert.equal(f.clients.has(launcher.runtime), false);
        assert.equal(f.displayed(), launcher);
        assert.equal((f.manager as any).selected, f.a);
        assert.equal((f.manager as any).launcher, launcher);
        assert.deepEqual(f.clients.get(f.runtime).prompts, []);
      } finally {
        acquire.mockRestore();
        execute.mockRestore();
        for (const release of releases) release();
      }
    });
  });

  test(`R14 delayed local ${text} acceptance cannot clear a newer or selected First draft`, async () => {
    await fixture(async (f) => {
      f.compose("keep First input", 3);
      await f.manager.showSessions();
      const launcher = f.displayed();
      const result = deferred<void>();
      const execute = vi.spyOn(mock.commands, "executeCommand").mockImplementation(() => result.promise);
      const warning = vi.fn(async () => undefined);
      mock.window.showWarningMessage = warning;
      const starts = f.starts.length;
      try {
        f.compose(text, 4, true, false);
        f.dispatch({ type: "sendNewSession", text, revision: 4 });
        await vi.waitFor(() => assert.deepEqual(execute.mock.calls, [[command]]));
        f.compose("keep newer Sessions input", 5, true, false);
        await f.manager.select(f.a.id);
        const mark = f.view.webview.messages.length;
        result.resolve();
        await nextTurn();
        await nextTurn();
        assert.equal(f.displayed(), f.a);
        assert.deepEqual(f.a.composer, { text: "keep First input", revision: 3 });
        assert.deepEqual(launcher.composer, { text: "keep newer Sessions input", revision: 5 });
        assert.ok(!f.view.webview.messages.slice(mark).some((message: any) => message.type === "clearInput"));
        assert.equal(warning.mock.calls.length, 0);
        assert.equal(f.slots.count, 1);
        assert.equal(f.starts.length, starts);
        assert.equal(f.clients.has(launcher.runtime), false);
      } finally {
        result.resolve();
        execute.mockRestore();
      }
    });
  });
}

test.each(["/session", "/settings unexpected", "/extension-settings unexpected"])(
  "R14 local-only %s does not try admission at capacity",
  async (text) => {
    await fixture(async (f) => {
      await f.manager.showSessions();
      const launcher = f.displayed();
      const releases = Array.from({ length: 8 }, () => f.slots.acquire());
      const acquire = vi.spyOn(f.slots, "acquire");
      const warning = vi.spyOn(mock.window, "showWarningMessage");
      const execute = vi.spyOn(mock.commands, "executeCommand");
      const starts = f.starts.length;
      const mark = f.view.webview.messages.length;
      try {
        f.compose(text, 4, true, false);
        f.dispatch({ type: "sendNewSession", text, revision: 4 });
        const expected = text === "/session" ? "clearInput" : "sendRejected";
        await vi.waitFor(() =>
          assert.ok(f.view.webview.messages.slice(mark).some((message: any) => message.type === expected)),
        );
        if (text === "/session")
          assert.ok(
            f.view.webview.messages.slice(mark).some((message: any) => message.type === "showConversationDetails"),
          );
        else assert.equal(launcher.composer.text, text);
        assert.equal(acquire.mock.calls.length, 0);
        assert.equal(warning.mock.calls.length, 0);
        assert.equal(execute.mock.calls.length, 0);
        assert.equal(f.slots.count, 9);
        assert.equal(f.starts.length, starts);
        assert.equal(f.displayed(), launcher);
      } finally {
        acquire.mockRestore();
        warning.mockRestore();
        execute.mockRestore();
        for (const release of releases) release();
      }
    });
  },
);

test("R13 failed launcher safety activation releases admission before any prompt", async () => {
  await fixture(async (f) => {
    await f.manager.showSessions();
    const launcher = f.displayed();
    const safety = vi.spyOn(f.first.changeTracker, "enableConcurrentSafety").mockImplementation(() => {
      throw new Error("concurrent safety setup failed");
    });
    const starts = f.starts.length;
    const mark = f.view.webview.messages.length;
    try {
      f.compose("must not reach Pi", 4, true, false);
      f.dispatch({ type: "sendNewSession", text: "must not reach Pi", revision: 4 });
      await vi.waitFor(() =>
        assert.ok(f.view.webview.messages.slice(mark).some((message: any) => message.type === "sendRejected")),
      );
      assert.equal(safety.mock.calls.length, 1);
      assert.equal(f.slots.count, 1);
      assert.equal(f.starts.length, starts);
      assert.equal(f.clients.has(launcher.runtime), false);
      assert.equal(f.displayed(), launcher);
      assert.equal((f.manager as any).launcher, launcher);
      assert.deepEqual(launcher.composer, { text: "must not reach Pi", revision: 4 });
    } finally {
      safety.mockRestore();
    }
  });
});

test("R8 cold native discovery starts the selected peer, not the first conversation", async () => {
  await fixture(
    async (f) => {
      await f.manager.create();
      const cold = f.displayed();
      assert.notEqual(cold, f.a);
      mock.window.showQuickPick = async (choices: any[]) => choices.find((item) => item.id === f.a.id);
      await mock.registrations.get("pi.switchSession")();
      assert.equal(f.displayed(), f.a);
      assert.equal(f.starts.length, 1);
      assert.equal(f.starts[0].runtime, cold.runtime);
      assert.equal(f.starts[0].resource.fsPath, f.root, "cold startup must use the validated workspace resource");
      assert.equal(f.clients.has(f.runtime), false);
      await f.resolveView();
      assert.equal(f.latest().sidebar.entryId, f.a.id);
      assert.equal(f.starts.length, 2, "first renderer readiness starts the newly selected conversation");
      assert.equal(f.clients.has(cold.runtime), true);
    },
    { resolveView: false },
  );
});

test.each(["pi.switchSession", "pi.previousSession", "pi.nextSession"])(
  "R8 cold native %s rejects untrusted workspace before startup or discovery",
  async (command) => {
    await fixture(
      async (f) => {
        mock.workspace.isTrusted = false;
        const picker = vi.fn();
        mock.window.showQuickPick = picker;
        const scan = vi.spyOn(require("../pi/sessions/sessionHistory"), "listRecentPiSessions");
        try {
          await assert.rejects(mock.registrations.get(command)(), /trust/i);
          assert.equal(f.starts.length, 0);
          assert.equal(f.entries().length, 1);
          assert.equal(f.displayed(), f.a);
          assert.equal(picker.mock.calls.length, 0);
          assert.equal(scan.mock.calls.length, 0);
        } finally {
          scan.mockRestore();
          mock.workspace.isTrusted = true;
        }
      },
      { resolveView: false },
    );
  },
);

test.each(["terminal ownership", "writer admission"])(
  "R8 cold native startup rejection from %s cannot authorize discovery or selection",
  async (reason) => {
    await fixture(
      async (f) => {
        const startup = vi.spyOn(f.runtime, "ensureStarted").mockRejectedValueOnce(new Error(reason));
        const picker = vi.fn();
        mock.window.showQuickPick = picker;
        const scan = vi.spyOn(require("../pi/sessions/sessionHistory"), "listRecentPiSessions");
        try {
          await assert.rejects(mock.registrations.get("pi.switchSession")(), new RegExp(reason));
          assert.equal(startup.mock.calls.length, 1);
          assert.equal(f.starts.length, 0);
          assert.equal(f.entries().length, 1);
          assert.equal(picker.mock.calls.length, 0);
          assert.equal(scan.mock.calls.length, 0);
        } finally {
          startup.mockRestore();
          scan.mockRestore();
        }
      },
      { resolveView: false },
    );
  },
);

test.each(["/new", "/resume"])(
  "R7 busy ordinary %s submission navigates without queueing or aborting A",
  async (command) => {
    await fixture(async (f) => {
      const saved = path.join(f.root, "busy-resume.jsonl");
      await writeFile(saved, `${JSON.stringify({ type: "session", id: "busy-resume", cwd: f.root })}\n`);
      mock.window.showOpenDialog = async () => [MockUri.file(saved)];
      await f.send(f.a, "keep A running during slash navigation");
      const client = f.clients.get(f.runtime);
      const originalPrompts = client.prompts.slice();
      assert.equal(originalPrompts.length, 1);
      f.compose(command, 2);
      f.dispatch({ type: "send", text: command, revision: 2 });
      await vi.waitFor(() => assert.notEqual(f.displayed(), f.a));
      const selected = f.displayed();
      if (command === "/resume") {
        await vi.waitFor(() => assert.equal(selected.runtime.currentState.sessionFile, saved));
        assert.equal(f.starts.length, 2);
      } else {
        assert.equal(
          f.clients.has(selected.runtime),
          false,
          "a fresh conversation must remain cold before its first Send",
        );
        assert.equal(f.starts.length, 1);
      }
      assert.equal(client.active, true);
      assert.equal(client.aborts, 0);
      assert.equal(client.stops, 0);
      assert.deepEqual(client.prompts, originalPrompts);
      const state = f.runtime.currentState;
      for (const queue of [state.queue, state.pendingQueue]) {
        assert.equal(queue?.steering.length ?? 0, 0);
        assert.equal(queue?.followUp.length ?? 0, 0);
      }
      await f.complete(f.a, "A completed after independent slash navigation");
    });
  },
);
