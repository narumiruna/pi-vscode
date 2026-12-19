import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gitEnvironment, gitIdentity, gitRevision } from "../gitSnapshots";
import {
  vscodeAnnotationTokenEnvironmentKey,
  vscodeBridgeExtensionEnvironmentKey,
  vscodeBridgePortEnvironmentKey,
  vscodeBridgeTokenEnvironmentKey,
} from "../pi/bridge";
import { buildRpcArguments } from "../pi/rpc";
import { PiRpcClient } from "../pi/rpc/client";
import { buildPiProcessEnvironment } from "../piSpawn";
import { acquireOperation, hasOperation } from "../workspace/operations";
import { seedTaskRepository, simulateSharedGitDirectory } from "./backgroundGitFixture";
import { installVscodeMock, MockUri } from "./vscodeMock";

test("background manager restores legacy/interrupted tasks safely, previews cancelled results, recovers imports and guards cleanup", async () => {
  const vscode = installVscodeMock();
  vscode.workspace.getConfiguration = () => ({
    get: (key: string, fallback: unknown) => (key === "executablePath" ? "pi" : fallback),
  });
  vscode.ProgressLocation = { Notification: 1 };
  vscode.window.withProgress = async (_options: unknown, run: any) =>
    run({}, { isCancellationRequested: false, onCancellationRequested: () => ({ dispose() {} }) });
  const { BackgroundAgentManager } =
    require("../vscode/views/backgroundAgents") as typeof import("../vscode/views/backgroundAgents");
  const root = await realpath(await mkdtemp(path.join(tmpdir(), "pi-background-manager-")));
  const repository = path.join(root, "repo");
  const storage = path.join(root, "storage");
  const worktree = path.join(storage, "worktrees", "cancelled");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repository, env: gitEnvironment() });
  let identity: ReturnType<typeof simulateSharedGitDirectory> | undefined;
  const managers: InstanceType<typeof BackgroundAgentManager>[] = [];
  let persisted: any[] = [];
  const create = (records: unknown[]) => {
    const manager = new BackgroundAgentManager({
      workspaceState: {
        get: () => records,
        update: async (_key: string, value: any[]) => {
          persisted = value;
        },
      },
      globalStorageUri: MockUri.file(storage),
      extensionUri: MockUri.file(root),
    } as any);
    managers.push(manager);
    return manager;
  };
  try {
    await mkdir(repository);
    git("init", "-q");
    await writeFile(path.join(repository, "a.txt"), "base\n");
    git("add", "a.txt");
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

    const clientPrototype = PiRpcClient.prototype as any;
    const originalStart = clientPrototype.start;
    const originalStop = clientPrototype.stop;
    const originalPrompt = clientPrototype.prompt;
    const originalSetSessionName = clientPrototype.setSessionName;
    let launchOptions: any;
    clientPrototype.start = async function () {
      launchOptions = this.options;
    };
    clientPrototype.stop = async function () {
      assert.equal(hasOperation(repository), true, "the operation lock covers cleanup");
      this.emit({ type: "runtime_warning", message: "Descendant cleanup could not be verified." });
    };
    clientPrototype.prompt = async () => {};
    clientPrototype.setSessionName = async () => {};
    vscode.workspace.getWorkspaceFolder = () => ({ uri: MockUri.file(repository) });
    const launchManager = create([]);
    try {
      const launched = await launchManager.start("default tools", [], [], repository, false);
      assert.equal(launchOptions.tools, undefined);
      assert.equal(
        launchOptions.appendSystemPrompt,
        "This is an independent background task. Work only in the provided working directory.",
      );
      assert.equal(buildRpcArguments(launchOptions).includes("--tools"), false);
      assert.equal(launchOptions.extensions, undefined);
      assert.equal(launchOptions.env, undefined);
      assert.deepEqual(launchOptions.unsetEnv, [
        vscodeBridgePortEnvironmentKey,
        vscodeBridgeTokenEnvironmentKey,
        vscodeBridgeExtensionEnvironmentKey,
        vscodeAnnotationTokenEnvironmentKey,
      ]);
      assert.equal(
        buildPiProcessEnvironment(
          { [vscodeAnnotationTokenEnvironmentKey]: "foreground-only" },
          launchOptions.env,
          launchOptions.unsetEnv,
        )[vscodeAnnotationTokenEnvironmentKey],
        undefined,
        "background clients remove inherited annotation credentials",
      );
      await launchManager.cancel(launched);
      assert.match(
        launchManager.states.find((task) => task.id === launched)?.output ?? "",
        /Descendant cleanup could not be verified/,
      );
      assert.equal(hasOperation(repository), false);
    } finally {
      clientPrototype.start = originalStart;
      clientPrototype.stop = originalStop;
      clientPrototype.prompt = originalPrompt;
      clientPrototype.setSessionName = originalSetSessionName;
    }

    const baseCommit = (await gitRevision(repository)).head;
    assert.ok(baseCommit);
    const origin = { repository: await gitIdentity(repository), baseCommit };
    await seedTaskRepository(worktree, origin.repository, origin.baseCommit);
    identity = simulateSharedGitDirectory(worktree, origin.repository);
    await writeFile(path.join(worktree, "a.txt"), "result\n");
    const base = { title: "fixture", output: "Model says tests passed", status: "completed" };
    const manager = create([
      { ...base, id: "legacy", worktreePath: path.join(root, "missing") },
      { ...base, id: "interrupted", status: "running", worktreePath: worktree, origin },
      { ...base, id: "live-pid", status: "failed", worktreePath: worktree, origin, processId: process.pid },
      { ...base, id: "missing", worktreePath: path.join(root, "missing"), origin },
      { ...base, id: "cancelled", status: "cancelled", worktreePath: worktree, origin },
      { ...base, id: "invalid", worktreePath: "relative/path" },
    ]);
    assert.equal(manager.states.length, 5);
    assert.equal(manager.states.find((task) => task.id === "legacy")?.origin, undefined);
    assert.equal(manager.states.find((task) => task.id === "interrupted")?.status, "failed");
    await assert.rejects(manager.reviewResults("legacy"), /Legacy/);
    await assert.rejects(manager.reviewResults("interrupted"), /inactivity/);
    await assert.rejects(manager.reviewResults("live-pid"), /still running/);
    await assert.rejects(manager.reviewResults("missing"));
    await assert.rejects(manager.cleanupWorktree("legacy"));
    await assert.rejects(manager.openSession("legacy"), /Open Worktree/);
    await assert.rejects(manager.openSession("cancelled"), /Open Worktree/);
    const resumable = create([{ ...base, id: "local", sessionFile: path.join(root, "local.jsonl") }]);
    assert.equal(await resumable.openSession("local"), path.join(root, "local.jsonl"));
    const inspected: string[] = [];
    // Capture the already-created manager's provider directly for local-only inspection evidence.
    vscode.workspace.openTextDocument = async (uri: any) => ({ uri });
    vscode.window.showTextDocument = async (document: any) => {
      inspected.push((manager as any).documents.provideTextDocumentContent(document.uri));
    };
    vscode.window.showQuickPick = async (items: any[]) => items;
    await manager.reviewResults("cancelled");
    assert.equal(manager.states.find((task) => task.id === "cancelled")?.resultPreviewReady, true);
    assert.match(inspected[0]!, /Tests: not verified/);
    const reloaded = create(persisted);
    assert.equal(reloaded.states.find((task) => task.id === "cancelled")?.resultPreviewReady, false);
    await assert.rejects(reloaded.applySelected("cancelled", repository), /preview selected/);
    (manager as any).resultOperations.add("cancelled");
    await assert.rejects(manager.cleanupWorktree("cancelled"), /review\/import/);
    (manager as any).resultOperations.delete("cancelled");
    const nested = path.join(repository, "nested");
    await mkdir(nested);
    const releaseForeground = acquireOperation(nested, "foreground request");
    try {
      await assert.rejects(manager.applySelected("cancelled", nested), /Wait for foreground/);
    } finally {
      releaseForeground();
    }
    assert.equal(hasOperation(repository), false, "failed subfolder lock acquisition releases the repository gate");
    await assert.rejects(manager.applySelected("cancelled", worktree), /originating worktree/);
    vscode.window.showWarningMessage = async (message: string) => {
      assert.ok(message.includes(`into ${repository}?`), "approval names the actual repository-wide destination");
      assert.ok(hasOperation(repository));
      assert.ok(hasOperation(nested));
      return "Import Selected";
    };
    await manager.applySelected("cancelled", nested);
    assert.equal(hasOperation(repository), false);
    assert.equal(hasOperation(nested), false);
    assert.equal(await readFile(path.join(repository, "a.txt"), "utf8"), "result\n");
    assert.deepEqual(manager.states.find((task) => task.id === "cancelled")?.importReport?.applied, ["a.txt"]);
    assert.equal(await readFile(path.join(worktree, "a.txt"), "utf8"), "result\n", "import retains recovery source");
    const recovered = create(persisted);
    assert.deepEqual(recovered.states.find((task) => task.id === "cancelled")?.importReport?.applied, ["a.txt"]);
    const childProcess = require("node:child_process") as {
      execFile(
        command: string,
        args: string[],
        options: unknown,
        callback: (error: Error | null, stdout: string, stderr: string) => void,
      ): void;
    };
    const exec = vi
      .spyOn(childProcess, "execFile")
      .mockImplementationOnce((_command, _args, _options, callback) => {
        callback(null, `worktree ${repository}\0\0worktree ${worktree}\0\0`, "");
      })
      .mockImplementationOnce((_command, _args, _options, callback) => {
        void rm(worktree, { recursive: true }).then(
          () => callback(null, "", ""),
          (error: Error) => callback(error, "", ""),
        );
      })
      .mockImplementation(() => assert.fail("Unexpected Git subprocess during cleanup"));
    try {
      await manager.cleanupWorktree("cancelled");
      assert.deepEqual(
        exec.mock.calls.map(([command, args]) => [command, ...args]),
        [
          ["git", "-C", worktree, "worktree", "list", "--porcelain", "-z"],
          ["git", "-C", repository, "worktree", "remove", "--force", worktree],
        ],
      );
    } finally {
      exec.mockRestore();
    }
    assert.equal(manager.states.find((task) => task.id === "cancelled")?.worktreePath, undefined);
    await assert.rejects(manager.openSession("cancelled"), /Isolated sessions/);
    await assert.rejects(readFile(path.join(worktree, "a.txt")), { code: "ENOENT" });
    const bounded = create(Array.from({ length: 25 }, (_, index) => ({ ...base, id: String(index) })));
    assert.equal(bounded.states.length, 20);
    (bounded as any).resultOperations.add("5");
    (bounded as any).setTask({ ...base, id: "new" });
    assert.equal(bounded.states.length, 20);
    assert.ok(
      bounded.states.some((task) => task.id === "5"),
      "an in-progress review cannot be evicted",
    );
    assert.equal(
      bounded.states.some((task) => task.id === "6"),
      false,
    );
  } finally {
    managers.forEach((manager) => {
      manager.dispose();
    });
    identity?.mockRestore();
    vscode.restore();
    await rm(root, { recursive: true, force: true });
  }
});
