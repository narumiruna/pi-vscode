import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gitEnvironment } from "../gitSnapshots";
import type { PiConversationController } from "../vscode/views";
import { installVscodeMock, MockUri } from "./vscodeMock";

// Shared mock stays installed for this isolated Node test process so cached host modules use one API instance.
const vscode = installVscodeMock();
const { registerGitReview } = require("../vscode/commands") as typeof import("../vscode/commands");
function ui(root: string) {
  const folder = { uri: MockUri.file(root), name: "Fixture" };
  vscode.workspace.workspaceFolders = [folder];
  vscode.workspace.isTrusted = true;
  vscode.workspace.getWorkspaceFolder = () => folder;
  vscode.workspace.getConfiguration = () => ({ get: (_key: string, fallback: unknown) => fallback });
  vscode.ProgressLocation = { Notification: 1 };
  vscode.EndOfLine = { LF: 1, CRLF: 2 };
  vscode.window.withProgress = async (_options: unknown, run: any) =>
    run({}, { isCancellationRequested: false, onCancellationRequested: () => ({ dispose() {} }) });
  const providers = new Map<string, any>();
  const inspected: string[] = [];
  vscode.workspace.registerTextDocumentContentProvider = (scheme: string, provider: any) => {
    providers.set(scheme, provider);
    return { dispose() {} };
  };
  vscode.workspace.openTextDocument = async (uri: unknown) => ({ uri });
  vscode.window.showTextDocument = async (document: any) => {
    if (document.uri && providers.has(document.uri.scheme))
      inspected.push(providers.get(document.uri.scheme).provideTextDocumentContent(document.uri));
  };
  vscode.window.showInformationMessage = async () => undefined;
  const errors: string[] = [];
  vscode.window.showErrorMessage = async (message: string) => {
    errors.push(message);
  };
  const context: any = { subscriptions: [] };
  const runtime: any = { currentCwd: root, currentState: { connected: true, sessionId: "s", busy: false } };
  return {
    context,
    runtime,
    folder,
    errors,
    inspected,
    dispose: () => {
      for (const item of context.subscriptions) item.dispose();
    },
  };
}

test("snapshot inspection formats zero, one and multiple warnings without exposing content in the prompt", async () => {
  const fixture = ui(tmpdir());
  const { inspectForTransmission, WorkflowDocuments } =
    require("../vscode/views/workflowUi") as typeof import("../vscode/views/workflowUi");
  const documents = new WorkflowDocuments();
  const disclosure =
    "Inspect this local snapshot. Pi history/instructions and later tool reads are separate. Secret warnings are best-effort. Nothing has been sent yet.";
  try {
    for (const [label, text, prefix] of [
      ["config", "ordinary snapshot", ""],
      [".env", "ordinary snapshot", "Sensitive filename. "],
      ["config", "api_key=supersecretvalue", "Possible secret pattern. "],
      [".env", "api_key=supersecretvalue", "Sensitive filename; Possible secret pattern. "],
    ]) {
      let confirmations = 0;
      vscode.window.showWarningMessage = async (message: string, ...actions: string[]) => {
        confirmations++;
        assert.equal(fixture.inspected.at(-1), text, "inspect locally before asking to send");
        assert.equal(message, prefix + disclosure);
        assert.deepEqual(actions, ["Send Snapshot", "Edit / Redact"]);
        return "Send Snapshot";
      };
      assert.equal(await inspectForTransmission(documents, label!, text!, 100), text);
      assert.equal(confirmations, 1);
    }
  } finally {
    documents.dispose();
    fixture.dispose();
  }
});

test("snapshot confirmation preserves cancellation, redaction reinspection and failure limits", async () => {
  const fixture = ui(tmpdir());
  const { inspectForTransmission, WorkflowDocuments } =
    require("../vscode/views/workflowUi") as typeof import("../vscode/views/workflowUi");
  const documents = new WorkflowDocuments();
  const text = "private-value and private-value";
  let confirmations = 0;
  const decisions: (string | undefined)[] = [];
  vscode.window.showWarningMessage = async () => {
    confirmations++;
    return decisions.shift();
  };
  vscode.window.showInputBox = async (options: any) => {
    assert.equal(options.password, true);
    return "private-value";
  };
  try {
    assert.equal(await inspectForTransmission(documents, "config", text, 100), undefined);
    decisions.push("Edit / Redact", "Send Snapshot");
    assert.equal(await inspectForTransmission(documents, "config", text, 100), "[REDACTED] and [REDACTED]");
    assert.equal(confirmations, 3, "redaction needs another explicit confirmation");
    assert.deepEqual(fixture.inspected, [text, text, "[REDACTED] and [REDACTED]"]);
    decisions.push("Edit / Redact", undefined);
    assert.equal(await inspectForTransmission(documents, "config", text, 100), undefined);
    decisions.push("Edit / Redact");
    vscode.window.showInputBox = async () => undefined;
    assert.equal(await inspectForTransmission(documents, "config", text, 100), undefined);
    decisions.push("Edit / Redact");
    vscode.window.showInputBox = async () => "absent";
    await assert.rejects(inspectForTransmission(documents, "config", text, 100), /not found/);
    const inspected = fixture.inspected.length;
    const prompted = confirmations;
    await assert.rejects(inspectForTransmission(documents, "config", text, 1), /transmission limit/);
    assert.equal(fixture.inspected.length, inspected);
    assert.equal(confirmations, prompted);
  } finally {
    documents.dispose();
    fixture.dispose();
  }
});

test("staged command confirmation, immutable finding navigation, stale rejection and trust/virtual guards", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pi-review-controller-"));
  const fixture = ui(root);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, env: gitEnvironment() });
  try {
    git("init", "-q");
    await writeFile(path.join(root, "a.ts"), "staged\n");
    git("add", "a.ts");
    await writeFile(path.join(root, "a.ts"), "unstaged\nextra\n");
    const requests: any[] = [];
    const diffs: any[] = [];
    const controller: PiConversationController = {
      sendRequest: async (_request, contexts, options) => {
        requests.push({ contexts, options });
        const response = JSON.stringify({
          incomplete: false,
          findings: [
            { path: "a.ts", side: "after", startLine: 1, endLine: 1, severity: "warning", message: "Finding" },
          ],
        });
        await options?.onResponse?.(response);
        return response;
      },
      addEditProposal: () => "unused",
    };
    registerGitReview(fixture.context, () => ({ runtime: fixture.runtime, controller }));
    const command = vscode.registrations.get("pi.reviewStagedChanges")!;
    vscode.window.showWarningMessage = async () => undefined;
    await command();
    assert.equal(requests.length, 0);
    vscode.window.showWarningMessage = async () => "Send Staged Review";
    await command();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].options.policy, "read-only");
    assert.match(requests[0].contexts[0].content, /staged/);
    assert.doesNotMatch(requests[0].contexts[0].content, /unstaged/);
    vscode.commands.executeCommand = async (...args: unknown[]) => {
      diffs.push(args);
    };
    vscode.window.showQuickPick = async (items: any[]) => items[0];
    await vscode.registrations.get("pi.showStagedFindings")!();
    assert.equal(diffs[0][0], "vscode.diff");
    assert.notEqual(diffs[0][1].scheme, "file");
    assert.notEqual(diffs[0][2].scheme, "file");
    vscode.window.showWarningMessage = async () => {
      git("add", "a.ts");
      return "Send Staged Review";
    };
    await command();
    assert.equal(requests.length, 1);
    assert.match(fixture.errors.pop() ?? "", /stale/);
    vscode.workspace.isTrusted = false;
    await command();
    assert.match(fixture.errors.pop() ?? "", /trusted/);
    vscode.workspace.isTrusted = true;
    vscode.workspace.workspaceFolders = [{ uri: new MockUri("virtual", "/repo"), name: "Virtual" }];
    await command();
    assert.match(fixture.errors.pop() ?? "", /virtual/);
    assert.equal(requests.length, 1);
  } finally {
    fixture.dispose();
    await rm(root, { recursive: true, force: true });
  }
});

test.each(["cancel", "workspace", "client", "late client", "late index"])(
  "review rejects a changed target or cancelled capture: %s",
  async (change) => {
    const root = await mkdtemp(path.join(tmpdir(), "pi-review-race-"));
    const fixture = ui(root);
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, env: gitEnvironment() });
    let sent = 0;
    const notifications = vi.spyOn(vscode.window, "showInformationMessage");
    try {
      git("init", "-q");
      await writeFile(path.join(root, "a.ts"), "staged\n");
      git("add", "a.ts");
      fixture.runtime.clientGeneration = 1;
      if (change === "cancel")
        vscode.window.withProgress = (_options: unknown, run: (progress: unknown, token: unknown) => unknown) =>
          run({}, { isCancellationRequested: true, onCancellationRequested: () => ({ dispose() {} }) });
      vscode.window.showWarningMessage = async () => {
        if (change === "workspace") fixture.runtime.currentCwd = tmpdir();
        if (change === "client") fixture.runtime.clientGeneration++;
        return "Send Staged Review";
      };
      const controller: PiConversationController = {
        sendRequest: async (_request, _contexts, options) => {
          options?.validate?.();
          sent++;
          if (change === "late client") fixture.runtime.clientGeneration++;
          if (change === "late index") git("rm", "--cached", "a.ts");
          const response = '{"findings":[],"incomplete":false}';
          await options?.onResponse?.(response);
          return response;
        },
        addEditProposal: () => assert.fail("No edit expected"),
      };
      registerGitReview(fixture.context, () => ({ runtime: fixture.runtime, controller }));
      await vscode.registrations.get("pi.reviewStagedChanges")();
      assert.equal(sent, change.startsWith("late") ? 1 : 0);
      assert.equal(notifications.mock.calls.length, 0);
      assert.match(fixture.errors.pop() ?? "", /cancel|target|session|stale/i);
      await vscode.registrations.get("pi.showStagedFindings")();
      assert.match(fixture.errors.pop() ?? "", /Run Review Changes first/);
    } finally {
      notifications.mockRestore();
      fixture.dispose();
      await rm(root, { recursive: true, force: true });
    }
  },
);

for (const workspaceKind of ["root", "subfolder"])
  test(`staged ${workspaceKind} review preserves runtime scope and highlights complete finding lines`, async () => {
    const root = await mkdtemp(path.join(tmpdir(), "pi-staged-scope-"));
    const nested = path.join(root, "nested");
    await mkdir(nested);
    const fixture = ui(workspaceKind === "root" ? root : nested);
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, env: gitEnvironment() });
    let finding = { path: "a.ts", side: "after", startLine: 1, endLine: 1 };
    let selection: any;
    const show = vscode.window.showTextDocument;
    vscode.window.showTextDocument = async (document: any, options: any) => {
      if (options?.selection) selection = options.selection;
      return show(document);
    };
    vscode.window.showWarningMessage = async () => "Send Staged Review";
    vscode.window.showQuickPick = async (items: any[]) => items[0];
    const controller: PiConversationController = {
      sendRequest: async (_request, _contexts, options) => {
        assert.equal(options?.resource, fixture.folder.uri);
        const response = JSON.stringify({
          incomplete: false,
          findings: [{ ...finding, severity: "warning", message: "Finding" }],
        });
        await options?.onResponse?.(response);
        return response;
      },
      addEditProposal: () => "unused",
    };
    registerGitReview(fixture.context, () => ({ runtime: fixture.runtime, controller }));
    try {
      git("init", "-q");
      await writeFile(path.join(root, "a.ts"), "old\r\nlast");
      git("add", "a.ts");
      git(
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=fixture@example.invalid",
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-qm",
        "base",
      );
      await writeFile(path.join(root, "a.ts"), "new\r\nfinal🙂");
      git("add", "a.ts");
      for (const side of ["before", "after"])
        for (const startLine of [1, 2]) {
          finding = { path: "a.ts", side, startLine, endLine: 2 };
          await vscode.registrations.get("pi.reviewStagedChanges")!();
          await vscode.registrations.get("pi.showStagedFindings")!();
          assert.deepEqual(fixture.errors, []);
          assert.equal(selection.startLine, startLine - 1);
          assert.equal(selection.startCharacter, 0);
          assert.equal(selection.endLine, 1);
          assert.equal(selection.endCharacter, side === "before" ? 4 : 7);
        }
      fixture.runtime.currentCwd = workspaceKind === "root" ? nested : root;
      await vscode.registrations.get("pi.showStagedFindings")!();
      assert.match(fixture.errors.pop() ?? "", /target does not match/);
      fixture.runtime.currentCwd = fixture.folder.uri.fsPath;
      fixture.runtime.currentState.sessionId = "changed";
      await vscode.registrations.get("pi.showStagedFindings")!();
      assert.match(fixture.errors.pop() ?? "", /session changed/);
    } finally {
      fixture.dispose();
      await rm(root, { recursive: true, force: true });
    }
  });

test.each([false, true])("failed-test repair previews and reruns (workspace alias: %s)", async (alias) => {
  const directory = await mkdtemp(path.join(tmpdir(), "pi-repair-controller-"));
  const root = path.join(directory, "workspace");
  await mkdir(root);
  const workspace = alias ? path.join(directory, "alias") : root;
  if (alias) await symlink(root, workspace, "junction");
  const fixture = ui(workspace);
  const source = path.join(workspace, "source.cjs");
  // The process under test is an independent test runner, not a nested Node test worker.
  const parentTestContext = process.env.NODE_TEST_CONTEXT;
  delete process.env.NODE_TEST_CONTEXT;
  try {
    await writeFile(source, "module.exports = 0;\n");
    await writeFile(
      path.join(root, "failure.test.cjs"),
      "const fs=require('node:fs');const n=fs.existsSync('runs')?Number(fs.readFileSync('runs')):0;fs.writeFileSync('runs',String(n+1));require('node:assert/strict').equal(require('./source.cjs'),42);\n",
    );
    let text = await readFile(source, "utf8");
    let version = 1;
    const document = {
      uri: MockUri.file(source),
      isClosed: false,
      eol: 1,
      get version() {
        return version;
      },
      getText: () => text,
      positionAt: (offset: number) => ({ line: 0, character: offset }),
      save: async () => {
        await writeFile(source, text);
        return true;
      },
    };
    vscode.workspace.openTextDocument = async (uri: any) => {
      if (uri.scheme !== "file") return { uri };
      assert.equal(uri.toString(), document.uri.toString(), "Keep the selected workspace's editor URI");
      return document;
    };
    vscode.window.showOpenDialog = async () => [MockUri.file(source)];
    const command = { executable: process.execPath, args: ["--test", "failure.test.cjs"] };
    vscode.window.showInputBox = async () => JSON.stringify(command);
    vscode.window.showQuickPick = async () => "Run Approved Command";
    const approvals: string[] = [];
    vscode.window.showWarningMessage = async (_message: string, ...args: any[]) => {
      const action = args.find((arg) => typeof arg === "string");
      if (action) approvals.push(action);
      return action;
    };
    vscode.WorkspaceEdit = class {
      value = "";
      replace(uri: MockUri, _range: unknown, value: string) {
        assert.equal(uri.toString(), document.uri.toString());
        this.value = value;
      }
    };
    vscode.workspace.applyEdit = async (edit: any) => {
      text = edit.value;
      version++;
      return true;
    };
    vscode.commands.executeCommand = async () => undefined;
    let requests = 0;
    let previews = 0;
    let applications = 0;
    const { registerTestRepair } =
      require("../vscode/commands/testRepairController") as typeof import("../vscode/commands/testRepairController");
    const controller: PiConversationController = {
      sendRequest: async (_request, contexts, options) => {
        requests++;
        assert.equal(options?.policy, "read-only");
        const snapshot = JSON.parse(contexts[0]!.content);
        assert.equal(snapshot.source.path, source);
        assert.equal(snapshot.repository, workspace);
        assert.deepEqual(snapshot.command, command);
        assert.equal(snapshot.exitCode, 1);
        return "<<<PI_VSCODE_REPLACEMENT_START>>>\nmodule.exports = 42;\n\n<<<PI_VSCODE_REPLACEMENT_END>>>";
      },
      addEditProposal: (input) => {
        void (async () => {
          const ids = input.hunks?.map((hunk) => hunk.id);
          await input.onPreview(ids);
          previews++;
          await input.onApply(ids);
          applications++;
          await input.onDispose?.();
        })();
        return "fixture-proposal";
      },
    };
    const owner = { runtime: fixture.runtime, controller };
    const other = {
      runtime: { ...fixture.runtime, currentCwd: directory },
      controller: {
        sendRequest: async () => assert.fail("Do not redirect a test repair"),
        addEditProposal: () => assert.fail("Do not redirect a test proposal"),
      },
    };
    let selected: typeof owner = other;
    registerTestRepair(fixture.context, () => selected);
    selected = owner;
    const pending = vscode.registrations.get("pi.repairFailedTest")();
    selected = other;
    await pending;
    selected = owner;
    assert.deepEqual(fixture.errors, []);
    assert.ok(requests > 0, fixture.inspected.join("\n"));
    assert.equal(await readFile(path.join(root, "runs"), "utf8"), "2");
    assert.equal(requests, 1);
    assert.equal(previews, 1);
    assert.equal(applications, 1);
    assert.deepEqual(approvals, ["Run Test Command", "Send Snapshot", "Save and Rerun", "Run Test Command"]);
    // Denial at process approval must not start any new process or model request.
    vscode.window.showWarningMessage = async () => undefined;
    await vscode.registrations.get("pi.repairFailedTest")!();
    assert.equal(await readFile(path.join(root, "runs"), "utf8"), "2");
    assert.equal(requests, 1);
  } finally {
    if (parentTestContext !== undefined) process.env.NODE_TEST_CONTEXT = parentTestContext;
    fixture.dispose();
    await rm(directory, { recursive: true, force: true });
  }
});

test("test repair rejects a retargeted workspace alias even when source bytes match", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "pi-repair-alias-"));
  const root = path.join(directory, "workspace");
  const outside = path.join(directory, "outside");
  const workspace = path.join(directory, "alias");
  await mkdir(root);
  await mkdir(outside);
  await symlink(root, workspace, "junction");
  const fixture = ui(workspace);
  const source = path.join(workspace, "source.cjs");
  const text = "module.exports = 0;\n";
  const document = {
    uri: MockUri.file(source),
    isClosed: false,
    isDirty: false,
    version: 1,
    eol: 1,
    getText: () => text,
  };
  let requests = 0;
  vscode.workspace.openTextDocument = async (uri: any) => (uri.scheme === "file" ? document : { uri });
  vscode.window.showOpenDialog = async () => [document.uri];
  vscode.window.showInputBox = async () => JSON.stringify({ executable: "/nonexistent/must-not-run", args: [] });
  vscode.window.showQuickPick = async () => {
    await unlink(workspace);
    await symlink(outside, workspace, "junction");
    return "Supply Existing Failure Log";
  };
  vscode.window.showWarningMessage = async () => "Send Snapshot";
  const { registerTestRepair } =
    require("../vscode/commands/testRepairController") as typeof import("../vscode/commands/testRepairController");
  const controller: PiConversationController = {
    sendRequest: async () => {
      requests++;
      return `<<<PI_VSCODE_REPLACEMENT_START>>>\n${text}\n<<<PI_VSCODE_REPLACEMENT_END>>>`;
    },
    addEditProposal: () => assert.fail("A retargeted workspace must not propose edits"),
  };
  registerTestRepair(fixture.context, () => ({ runtime: fixture.runtime, controller }));
  try {
    await writeFile(source, text);
    await writeFile(path.join(outside, "source.cjs"), text);
    await vscode.registrations.get("pi.repairFailedTest")!();
    assert.equal(requests, 0);
    assert.deepEqual(fixture.inspected, []);
    assert.match(fixture.errors[0] ?? "", /workspace root changed/);
    assert.equal(await readFile(path.join(root, "source.cjs"), "utf8"), text);
    assert.equal(await readFile(path.join(outside, "source.cjs"), "utf8"), text);
  } finally {
    fixture.dispose();
    await rm(directory, { recursive: true, force: true });
  }
});

test("test repair rejects dirty sources and buffer/disk changes around observed runs", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pi-repair-source-"));
  const fixture = ui(root);
  const source = path.join(root, "source.cjs");
  const runs = path.join(root, "runs");
  let text = "module.exports = 0;\n";
  let version = 1;
  let dirty = false;
  let scenario = "";
  const document = {
    uri: MockUri.file(source),
    isClosed: false,
    get isDirty() {
      return dirty;
    },
    get version() {
      return version;
    },
    getText: () => text,
  };
  vscode.workspace.openTextDocument = async (uri: any) => (uri.scheme === "file" ? document : { uri });
  vscode.window.showOpenDialog = async () => [MockUri.file(source)];
  vscode.window.showInputBox = async () =>
    JSON.stringify({
      executable: process.execPath,
      args: ["-e", "require('fs').writeFileSync('runs','ran');process.exit(1)"],
    });
  vscode.window.showQuickPick = async () => "Run Approved Command";
  vscode.window.showWarningMessage = async (_message: string, ...args: any[]) => {
    if (scenario === "approval-edit") {
      text = "changed";
      version++;
    }
    return args.find((arg) => typeof arg === "string");
  };
  const progress = vscode.window.withProgress;
  vscode.window.withProgress = async (options: unknown, run: any) => {
    const result = await progress(options, run);
    if (scenario === "buffer-edit") {
      text = "changed";
      version++;
    }
    if (scenario === "disk-edit") await writeFile(source, "external edit");
    return result;
  };
  let requests = 0;
  const { registerTestRepair } =
    require("../vscode/commands/testRepairController") as typeof import("../vscode/commands/testRepairController");
  const controller: PiConversationController = {
    sendRequest: async () => {
      requests++;
      return "unused";
    },
    addEditProposal: () => "unused",
  };
  registerTestRepair(fixture.context, () => ({ runtime: fixture.runtime, controller }));
  try {
    for (scenario of ["dirty", "approval-edit", "buffer-edit", "disk-edit"]) {
      text = "module.exports = 0;\n";
      version++;
      dirty = scenario === "dirty";
      await writeFile(source, text);
      await rm(runs, { force: true });
      await vscode.registrations.get("pi.repairFailedTest")!();
      assert.match(fixture.errors.pop() ?? "", /Source|source/);
      assert.equal(requests, 0, scenario);
      if (["dirty", "approval-edit"].includes(scenario)) await assert.rejects(readFile(runs), { code: "ENOENT" });
      else assert.equal(await readFile(runs, "utf8"), "ran");
    }
  } finally {
    fixture.dispose();
    await rm(root, { recursive: true, force: true });
  }
});

test("supplied failure log files preserve multiline evidence and reject missing, binary or oversized input", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pi-repair-log-"));
  const fixture = ui(root);
  const source = path.join(root, "source.cjs");
  const log = path.join(root, "failure.log");
  const text = "module.exports = 0;\n";
  const output = "AssertionError: expected 42\r\n  at test.js:3\r\n\n漢字 context\n";
  let picks = 0;
  let cancelLog = false;
  let requests = 0;
  const document = {
    uri: MockUri.file(source),
    isClosed: false,
    isDirty: false,
    eol: 1,
    version: 1,
    getText: () => text,
  };
  vscode.workspace.openTextDocument = async (uri: any) => (uri.scheme === "file" ? document : { uri });
  vscode.window.showOpenDialog = async () =>
    ++picks % 2 === 1 ? [MockUri.file(source)] : cancelLog ? undefined : [MockUri.file(log)];
  vscode.window.showInputBox = async () => JSON.stringify({ executable: "/nonexistent/must-not-run", args: [] });
  vscode.window.showQuickPick = async () => "Supply Existing Failure Log";
  vscode.window.showWarningMessage = async () => "Send Snapshot";
  const { registerTestRepair } =
    require("../vscode/commands/testRepairController") as typeof import("../vscode/commands/testRepairController");
  const controller: PiConversationController = {
    sendRequest: async (_request, contexts) => {
      requests++;
      const snapshot = JSON.parse(contexts[0]!.content);
      assert.equal(snapshot.output, output);
      assert.equal(snapshot.status, "supplied-log");
      assert.equal(snapshot.exitCode, null);
      return `<<<PI_VSCODE_REPLACEMENT_START>>>\n${text}\n<<<PI_VSCODE_REPLACEMENT_END>>>`;
    },
    addEditProposal: () => assert.fail("unchanged response must not propose edits"),
  };
  registerTestRepair(fixture.context, () => ({ runtime: fixture.runtime, controller }));
  try {
    await writeFile(source, text);
    await writeFile(log, output);
    const command = vscode.registrations.get("pi.repairFailedTest")!;
    await command();
    assert.equal(requests, 1);
    assert.deepEqual(fixture.errors, []);
    for (const invalid of [Buffer.from([0, 1]), Buffer.alloc(100_001, 65)]) {
      await writeFile(log, invalid);
      await command();
      assert.equal(requests, 1);
      assert.match(fixture.errors.pop() ?? "", /Binary|Oversized/);
    }
    await rm(log);
    await command();
    assert.match(fixture.errors.pop() ?? "", /no longer exists/);
    cancelLog = true;
    await command();
    assert.equal(requests, 1);
    assert.deepEqual(fixture.errors, []);
  } finally {
    fixture.dispose();
    await rm(root, { recursive: true, force: true });
  }
});

test("debug capture rejects stale pauses and sends approved snapshots to the initiating Pi session", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pi-debug-controller-"));
  const fixture = ui(root);
  let factory: any;
  vscode.DebugStackFrame = class {
    constructor(
      public session: any,
      public frameId = 1,
      public threadId = 1,
    ) {}
  };
  vscode.debug = {
    registerDebugAdapterTrackerFactory: (_type: string, value: any) => {
      factory = value;
      return { dispose() {} };
    },
    onDidTerminateDebugSession: () => ({ dispose() {} }),
    onDidChangeActiveStackItem: () => ({ dispose() {} }),
  };
  let dap = 0;
  const session: any = {
    id: "debug",
    type: "pwa-node",
    workspaceFolder: fixture.folder,
    configuration: {},
    customRequest: async (command: string) => {
      dap++;
      return command === "stackTrace"
        ? { stackFrames: [{ id: 1, name: "paused", line: 1 }] }
        : command === "scopes"
          ? { scopes: [] }
          : { variables: [] };
    },
  };
  vscode.debug.activeStackItem = new vscode.DebugStackFrame(session);
  const { registerDebugContext } =
    require("../vscode/commands/debugContextController") as typeof import("../vscode/commands/debugContextController");
  const first = vi.fn(async () => "answer");
  const second = vi.fn(async () => "answer");
  let selected = first;
  registerDebugContext(fixture.context, () => ({ runtime: fixture.runtime, controller: { sendRequest: selected } }));
  const events = factory.createDebugAdapterTracker(session);
  const command = vscode.registrations.get("pi.askDebugContext")!;
  try {
    events.onDidSendMessage({ type: "event", event: "stopped" });
    vscode.window.showWarningMessage = async () => undefined;
    await command();
    assert.equal(dap, 0);
    assert.equal(first.mock.calls.length, 0);
    session.type = "unsupported";
    await command();
    assert.equal(dap, 0);
    assert.match(fixture.errors.pop() ?? "", /unsupported/);
    session.type = "pwa-node";
    let expandGetters = true;
    vscode.workspace.getConfiguration = (section: string, scope: any) => ({
      get: (_key: string, fallback: unknown) => {
        if (section !== "debug.javascript") return fallback;
        assert.equal(
          scope,
          fixture.folder.uri,
          "resolve settings in the debug session's workspace, not the default root",
        );
        return expandGetters;
      },
    });
    await command();
    assert.equal(dap, 0);
    assert.match(fixture.errors.pop() ?? "", /getter expansion/);
    expandGetters = false;
    vscode.window.showWarningMessage = async () => {
      expandGetters = true;
      return "Capture Locally";
    };
    await command();
    assert.equal(dap, 0);
    assert.match(fixture.errors.pop() ?? "", /getter expansion/);
    expandGetters = false;
    vscode.window.showQuickPick = async () => [];
    vscode.window.showWarningMessage = async (_message: string, ...args: any[]) => {
      const action = args.find((arg) => typeof arg === "string");
      if (action === "Send Snapshot") events.onWillReceiveMessage({ type: "request", command: "continue" });
      return action;
    };
    await command();
    assert.ok(dap > 0);
    assert.equal(first.mock.calls.length, 0);
    assert.match(fixture.errors.pop() ?? "", /paused|changed/);

    events.onDidSendMessage({ type: "event", event: "stopped" });
    vscode.window.showWarningMessage = async (_message: string, ...args: unknown[]) =>
      args.find((arg) => typeof arg === "string");
    vscode.window.showInputBox = async () => "What is paused?";
    const pending = command();
    selected = second;
    await pending;
    assert.equal(first.mock.calls.length, 1, "Keep the inspected debug snapshot with the original session");
    assert.equal(second.mock.calls.length, 0);
    await command();
    assert.equal(second.mock.calls.length, 1, "A new invocation uses the newly selected session");
    assert.deepEqual(fixture.errors, []);
  } finally {
    fixture.dispose();
    await rm(root, { recursive: true, force: true });
  }
});
