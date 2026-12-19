import { realpath } from "node:fs/promises";
import path from "node:path";
import * as vscode from "vscode";
import { assertSafeFile } from "../../backgroundResults";
import { EditPlan, type EditProposalInput } from "../../workflows/editProposals";
import { acquireOperation } from "../../workspace/operations";
import { requireTrustedFile } from "../../workspaceAccess";

const maxProposalFiles = 20;

interface ProposalReceiver {
  addEditProposal(input: EditProposalInput): string;
}

export interface DocumentEditSnapshot {
  readonly document: vscode.TextDocument;
  readonly version: number;
  readonly range: vscode.Range;
}

export interface MultiFileEditSnapshot {
  /** Canonical root owns the operation lock; editor URIs may use a workspace-root alias. */
  readonly root: string;
  readonly workspacePath?: string;
  readonly files: readonly {
    readonly path: string;
    readonly document: vscode.TextDocument;
    readonly version: number;
    readonly original: string;
    readonly replacement: string;
  }[];
}

export class EditPreviewProvider implements vscode.TextDocumentContentProvider, vscode.Disposable {
  public readonly scheme = `pi-edit-preview-${randomId()}`;
  private readonly contents = new Map<string, string>();
  private readonly emitter = new vscode.EventEmitter<vscode.Uri>();
  public readonly onDidChange = this.emitter.event;

  public create(original: vscode.Uri, content: string): vscode.Uri {
    const uri = vscode.Uri.from({ scheme: this.scheme, path: original.path, query: randomId() });
    this.contents.set(uri.toString(), content);
    return uri;
  }

  public delete(uri: vscode.Uri): void {
    this.contents.delete(uri.toString());
  }

  public provideTextDocumentContent(uri: vscode.Uri): string {
    return this.contents.get(uri.toString()) ?? "";
  }

  public dispose(): void {
    this.contents.clear();
    this.emitter.dispose();
  }
}

export function registerEditPreviewProvider(context: vscode.ExtensionContext): EditPreviewProvider {
  const previews = new EditPreviewProvider();
  context.subscriptions.push(previews, vscode.workspace.registerTextDocumentContentProvider(previews.scheme, previews));
  return previews;
}

export function addDocumentEditProposal(
  previews: EditPreviewProvider,
  conversation: ProposalReceiver,
  snapshot: DocumentEditSnapshot,
  replacement: string,
  label = `${path.basename(snapshot.document.uri.fsPath)}:${snapshot.range.start.line + 1}-${snapshot.range.end.line + 1}`,
  validate?: () => Promise<void>,
): string {
  assertDocumentSnapshotCurrent(
    snapshot,
    "The document changed while Pi was working. Regenerate the edit before previewing it.",
  );
  const convertedReplacement = convertLineEndings(replacement, snapshot.document.eol);
  const originalText = snapshot.document.getText();
  const startOffset = snapshot.document.offsetAt(snapshot.range.start);
  const endOffset = snapshot.document.offsetAt(snapshot.range.end);
  const plan = new EditPlan([
    { original: originalText.slice(startOffset, endOffset), replacement: convertedReplacement },
  ]);
  let previewUri: vscode.Uri | undefined;
  return conversation.addEditProposal({
    label,
    hunks: plan.hunks,
    onPreview: async (selected) => {
      requireTrustedFile(snapshot.document.isUntitled ? undefined : snapshot.document.uri);
      await validate?.();
      assertDocumentSnapshotCurrent(
        snapshot,
        "The document changed after Pi generated the proposal. Regenerate the edit before previewing it.",
      );
      await plan.preview(selected, async (_, target) => {
        if (previewUri) previews.delete(previewUri);
        previewUri = previews.create(
          snapshot.document.uri,
          originalText.slice(0, startOffset) + target + originalText.slice(endOffset),
        );
        await vscode.commands.executeCommand(
          "vscode.diff",
          snapshot.document.uri,
          previewUri,
          `Pi Edit Preview: ${path.basename(snapshot.document.uri.fsPath)}`,
          { preview: true },
        );
      });
    },
    onApply: async (selected) => {
      requireTrustedFile(snapshot.document.isUntitled ? undefined : snapshot.document.uri);
      await validate?.();
      assertDocumentSnapshotCurrent(
        snapshot,
        "The document changed after Pi generated the proposal. Regenerate the edit before applying it.",
      );
      const edit = new vscode.WorkspaceEdit();
      for (const { text } of plan.previewed(selected)) edit.replace(snapshot.document.uri, snapshot.range, text);
      if (!(await vscode.workspace.applyEdit(edit))) throw new Error("VS Code could not apply the Pi edit.");
    },
    onDispose: () => {
      plan.dispose();
      if (previewUri) previews.delete(previewUri);
    },
  });
}

export function addMultiFileEditProposal(
  previews: EditPreviewProvider,
  conversation: ProposalReceiver,
  snapshot: MultiFileEditSnapshot,
  options?: {
    readonly label?: string;
    readonly onWillApply?: () => vscode.Disposable | void;
    readonly onApplied?: () => Promise<void> | void;
    readonly onDispose?: () => void;
  },
): string {
  if (
    !snapshot.files.length ||
    snapshot.files.length > maxProposalFiles ||
    new Set(snapshot.files.map((file) => file.document.uri.toString())).size !== snapshot.files.length
  )
    throw new Error("Invalid multi-file proposal targets.");
  const workspacePath = snapshot.workspacePath ?? snapshot.root;
  const plan = new EditPlan(
    snapshot.files.map((file) => {
      assertWorkspaceFile(workspacePath, file.document.uri);
      assertFileCurrent(file);
      return { ...file, replacement: convertLineEndings(file.replacement, file.document.eol) };
    }),
  );
  const files = plan.targets;
  const previewsByPath = new Map<string, vscode.Uri>();
  return conversation.addEditProposal({
    label: options?.label ?? `${files.length} files · ${plan.hunks.length} hunks`,
    managesApplyLock: true,
    hunks: plan.hunks,
    onPreview: async (selected) => {
      requireTrustedFile(vscode.Uri.file(snapshot.root));
      await assertWorkspaceRoot(snapshot.root, workspacePath);
      for (const file of files) {
        assertWorkspaceFile(workspacePath, file.document.uri);
        assertFileCurrent(file);
      }
      clearPreviews(previews, previewsByPath);
      await plan.preview(selected, async (file, target) => {
        const preview = previews.create(file.document.uri, target);
        previewsByPath.set(file.path, preview);
        await vscode.commands.executeCommand(
          "vscode.diff",
          file.document.uri,
          preview,
          `Pi Edit Preview: ${file.path}`,
          { preview: false },
        );
      });
    },
    onApply: async (selected) => {
      requireTrustedFile(vscode.Uri.file(snapshot.root));
      const preview = plan.previewed(selected);
      const release = acquireOperation(snapshot.root, "workspace edit proposal");
      try {
        await assertWorkspaceRoot(snapshot.root, workspacePath);
        for (const file of files) {
          assertWorkspaceFile(workspacePath, file.document.uri);
          await assertSafeFile(
            snapshot.root,
            path.relative(workspacePath, file.document.uri.fsPath).split(path.sep).join("/"),
          );
          assertFileCurrent(file);
          if (!(await isDocumentWritable(file.document))) throw new Error(`Read-only document: ${file.path}`);
        }
        // An alias must still resolve to the captured root after asynchronous checks.
        await assertWorkspaceRoot(snapshot.root, workspacePath);
        for (const file of files) assertFileCurrent(file);
        if (plan.previewed(selected) !== preview) throw new Error("Preview changed. Regenerate the edit.");
        const edit = new vscode.WorkspaceEdit();
        for (const { target: file, text } of preview) {
          const range = new vscode.Range(file.document.positionAt(0), file.document.positionAt(file.original.length));
          edit.replace(file.document.uri, range, text);
        }
        const observation = options?.onWillApply?.();
        try {
          if (!(await vscode.workspace.applyEdit(edit)))
            throw new Error("VS Code could not apply the Pi workspace edit.");
          try {
            await options?.onApplied?.();
          } catch {
            void vscode.window.showWarningMessage(
              "Edits applied; diagnostic verification was unavailable. Do not apply again.",
            );
          }
        } finally {
          observation?.dispose();
        }
      } finally {
        release();
      }
    },
    onDispose: () => {
      plan.dispose();
      clearPreviews(previews, previewsByPath);
      options?.onDispose?.();
    },
  });
}

export function assertDocumentSnapshotCurrent(
  snapshot: Pick<DocumentEditSnapshot, "document" | "version">,
  message: string,
): void {
  if (snapshot.document.isClosed || snapshot.document.version !== snapshot.version) throw new Error(message);
}

export async function isDocumentWritable(document: vscode.TextDocument): Promise<boolean> {
  if (document.isUntitled) return true;
  if (vscode.workspace.fs.isWritableFileSystem(document.uri.scheme) !== true) return false;
  try {
    const stat = await vscode.workspace.fs.stat(document.uri);
    return ((stat.permissions ?? 0) & vscode.FilePermission.Readonly) === 0;
  } catch {
    return false;
  }
}

async function assertWorkspaceRoot(root: string, workspacePath: string): Promise<void> {
  if ((await realpath(workspacePath)) !== root)
    throw new Error("Workspace root changed. Regenerate the edit proposal.");
}

function assertWorkspaceFile(root: string, uri: vscode.Uri): void {
  if (uri.scheme !== "file") throw new Error("Multi-file proposals require file-backed documents.");
  const relative = path.relative(path.resolve(root), path.resolve(uri.fsPath));
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))
    throw new Error("Edit target is outside the selected workspace.");
}

function assertFileCurrent(
  file: Pick<MultiFileEditSnapshot["files"][number], "document" | "version" | "original" | "path">,
): void {
  if (file.document.isClosed || file.document.version !== file.version || file.document.getText() !== file.original)
    throw new Error(`Document changed or is stale: ${file.path}`);
}

function clearPreviews(previews: EditPreviewProvider, values: Map<string, vscode.Uri>): void {
  for (const uri of values.values()) previews.delete(uri);
  values.clear();
}

function convertLineEndings(value: string, lineEnding: vscode.EndOfLine): string {
  const normalized = value.replace(/\r\n/g, "\n");
  return lineEnding === vscode.EndOfLine.CRLF ? normalized.replace(/\n/g, "\r\n") : normalized;
}

function randomId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
