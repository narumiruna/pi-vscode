import {
  closeSync,
  constants,
  fstatSync,
  ftruncateSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { type CheckpointObservation, CheckpointTracker, checkpointPathKey } from "../../workspace/checkpoints";
import { isDirtyFile, requireTrustedFile } from "../../workspaceAccess";

export class WorkspaceChangeTracker
  extends CheckpointTracker
  implements vscode.TextDocumentContentProvider, vscode.Disposable
{
  private readonly changesEmitter = new vscode.EventEmitter<void>();
  public readonly onDidInvalidateCheckpoints = this.changesEmitter.event;
  private readonly previews = new Map<string, string>();

  public constructor() {
    super({
      observeEditorChanges,
      fileUri: (absolute) => vscode.Uri.file(absolute).toString(),
      isDirtyFile,
      requireTrustedFile,
      restoreFile,
      clearPreviews: () => this.previews.clear(),
      onInvalidate: () => this.changesEmitter.fire(),
    });
  }

  public captureToolEvent(event: {
    readonly type: string;
    readonly toolName?: unknown;
    readonly args?: unknown;
  }): void {
    const observation = normalizeTool(String(event.toolName ?? ""), event.args);
    if (observation) this.observe(observation);
  }

  public async review(id: string): Promise<void> {
    const file = this.previewFile(id);
    const { name, checkpointId } = file;
    const before = vscode.Uri.from({ scheme: "pi-checkpoint", path: `/${name}`, query: `${checkpointId}-before` });
    const after = before.with({ query: `${checkpointId}-after` });
    this.previews.clear();
    this.previews.set(before.toString(), file.before);
    this.previews.set(after.toString(), file.after);
    await vscode.commands.executeCommand("vscode.diff", before, after, `Request checkpoint: ${name}`, {
      preview: true,
    });
  }
  public async open(id: string): Promise<void> {
    const { repository, name } = this.previewFile(id);
    await vscode.window.showTextDocument(
      await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(repository, name))),
      { preview: true },
    );
  }
  public async selectCheckpoint(cwd: string, sessionId: string | undefined): Promise<boolean> {
    requireTrustedFile(vscode.Uri.file(cwd));
    const selected = await vscode.window.showQuickPick(
      this.checkpointsFor(cwd, sessionId).map((record) => ({
        label: `${new Date(record.startedAt).toLocaleTimeString()} · ${record.covered} covered · ${record.excluded} excluded · ${record.status}`,
        id: record.id,
      })),
      { title: "Request checkpoints (memory-only; not a transcript rewind)" },
    );
    if (!selected) return false;
    const record = this.coverage(selected.id);
    const report = vscode.Uri.from({ scheme: "pi-checkpoint", path: "/coverage.txt", query: record.id });
    this.previews.clear();
    this.previews.set(
      report.toString(),
      `Request ${record.id}; session ${record.sessionId}; ${record.status}\nCovered: ${record.files.map((file) => `${file.path}${file.reverted ? " (reverted)" : ""}`).join(", ") || "none"}\nExcluded:\n${record.exclusions.join("\n")}\n${record.restoreFailed ? "A restore failed; recovery before/after snapshots are retained." : ""}`,
    );
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(report), { preview: true });
    const picks = await vscode.window.showQuickPick(
      record.files.filter((file) => !file.reverted).map((file) => ({ label: file.path, file })),
      {
        title: `Preview covered changes; exclusions: ${this.coverage(record.id).exclusions.slice(0, 5).join("; ")}`,
        canPickMany: true,
      },
    );
    if (!picks?.length) return false;
    const names = picks.map((pick) => pick.file.path);
    this.checkSelection(record.id, names);
    for (const name of names) await this.review(`${record.id}:${name}`);
    if (
      (await vscode.window.showWarningMessage(
        `Revert ${names.length} covered files? ${this.coverage(record.id).exclusions.length} exclusions remain. No transcript, index, or session rewind. Filesystem-wide atomicity is not guaranteed.`,
        { modal: true },
        "Revert Covered Changes",
      )) !== "Revert Covered Changes"
    )
      return false;
    this.restore(record.id, names);
    return true;
  }
  public lookupPreview(uri: vscode.Uri): string | undefined {
    return this.previews.get(uri.toString());
  }
  public provideTextDocumentContent(uri: vscode.Uri): string {
    return this.lookupPreview(uri) ?? "Checkpoint preview expired.";
  }
  public override dispose(): void {
    this.changesEmitter.dispose();
    super.dispose();
  }
}

function normalizeTool(tool: string, input: unknown): CheckpointObservation | undefined {
  if (
    [
      "read",
      "grep",
      "find",
      "ls",
      "vscode_context",
      "vscode_code_context",
      "vscode_open_file",
      "vscode_notify",
    ].includes(tool)
  )
    return;
  if (tool !== "edit" && tool !== "write") return { kind: "unproven", tool };
  if (!input || typeof input !== "object") return { kind: "invalid", missingPath: false };
  const args = input as Record<string, unknown>;
  const path = args.path ?? args.filePath ?? args.file_path;
  if (typeof path !== "string" || path.length > 4096) return { kind: "invalid", missingPath: true };
  if (tool === "write") {
    return typeof args.content === "string"
      ? { kind: "write", path, content: args.content }
      : { kind: "unsupported", path };
  }
  const edits = [];
  for (const item of Array.isArray(args.edits) ? args.edits : [args]) {
    if (!item || typeof item !== "object") return { kind: "unsupported", path };
    const oldText = item.oldText ?? item.old_text;
    const newText = item.newText ?? item.new_text;
    if (typeof oldText !== "string" || typeof newText !== "string") return { kind: "unsupported", path };
    edits.push({ oldText, newText });
  }
  return { kind: "edit", path, edits };
}

function observeEditorChanges(root: string) {
  const paths = new Set<string>();
  let ambiguous = false;
  const rootKey = checkpointPathKey(root);
  const exclude = (doc: vscode.TextDocument) => {
    if (doc.uri.scheme !== "file" || ambiguous) return;
    let absolute: string;
    try {
      absolute = realpathSync(doc.uri.fsPath);
    } catch {
      absolute = path.resolve(doc.uri.fsPath);
    }
    const key = checkpointPathKey(absolute);
    const relative = path.relative(rootKey, key);
    if (!relative || path.isAbsolute(relative) || relative.startsWith(`..${path.sep}`) || relative === "..") return;
    if (paths.size >= 10_000 && !paths.has(key)) ambiguous = true;
    else paths.add(key);
  };
  const listeners = [
    vscode.workspace.onDidOpenTextDocument((doc) => {
      if (doc.isDirty) exclude(doc);
    }),
    vscode.workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
      if (document.isDirty || contentChanges.length) exclude(document);
    }),
  ];
  return {
    paths,
    get ambiguous() {
      return ambiguous;
    },
    collectDirty: () => {
      for (const doc of vscode.workspace.textDocuments) if (doc.isDirty) exclude(doc);
    },
    dispose: () => {
      for (const listener of listeners) listener.dispose();
    },
  };
}

// Parent and leaf were checked in preflight. Recheck the open file immediately before writing.
function restoreFile(absolute: string, before: string, after: string): void {
  const fd = openSync(absolute, constants.O_RDWR | constants.O_NOFOLLOW);
  try {
    const opened = fstatSync(fd);
    const named = lstatSync(absolute);
    if (
      opened.ino !== named.ino ||
      opened.dev !== named.dev ||
      opened.nlink !== 1 ||
      realpathSync(absolute) !== absolute
    )
      throw new Error("File identity changed during restore.");
    const current = Buffer.alloc(Buffer.byteLength(after) + 1);
    const count = readSync(fd, current, 0, current.length, 0);
    if (current.subarray(0, count).toString("utf8") !== after || isDirtyFile(absolute))
      throw new Error("File changed during restore preflight.");
    writeFileSync(fd, before, "utf8");
    ftruncateSync(fd, Buffer.byteLength(before));
  } finally {
    closeSync(fd);
  }
}
