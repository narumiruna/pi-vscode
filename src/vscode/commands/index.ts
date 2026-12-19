import { realpathSync } from "node:fs";
import { realpath } from "node:fs/promises";
import path from "node:path";
import * as vscode from "vscode";
import { assertSafeFile } from "../../backgroundResults";
import {
  assertGitReviewCurrent,
  captureGitReview,
  type GitReviewScope,
  type GitReviewSnapshot,
  gitIdentity,
  listGitReviewBases,
  scopeLabel,
} from "../../gitSnapshots";
import { ExclusiveOperationGate } from "../../pi/sessions";
import type { VscodeRuntime } from "../../runtimeHost";
import { GitReviewWorkflow, type ReviewTarget } from "../../workflows/gitReview";
import { requireTrustedFile } from "../../workspaceAccess";
import type { PiConversationController } from "../views";
import { assertRuntimeTarget, cancellable, pickWorkspace, ReviewViews, WorkflowDocuments } from "../views";
import { addDocumentEditProposal, isDocumentWritable, registerEditPreviewProvider } from "./editProposalController";
import { workflowCommand } from "./workflowCommand";

export { registerDebugContext } from "./debugContextController";
export { registerEditorActions } from "./editorActions";
export { registerPiCompatibility } from "./piCompatibility";
export { registerProviderAuthentication } from "./providerAuth";
export { registerSessionTransfer } from "./sessionTransferController";
export { registerTestRepair } from "./testRepairController";
export { registerWorkspaceDiagnostics } from "./workspaceDiagnosticsController";
export { registerWorktreeCommand } from "./worktreeController";

export function registerGitReview(
  context: vscode.ExtensionContext,
  runtime: Pick<VscodeRuntime, "currentState" | "currentCwd" | "ensureStarted" | "clientGeneration">,
  conversation: PiConversationController,
): void {
  const documents = new WorkflowDocuments();
  const previews = registerEditPreviewProvider(context);
  const gate = new ExclusiveOperationGate("A Pi review operation is already active.");
  context.subscriptions.push(documents);

  const checkTarget = (target: ReviewTarget) => {
    const folder = vscode.workspace.workspaceFolders?.find(({ uri }) => uri.fsPath === target.workspace);
    requireTrustedFile(folder?.uri);
    if (
      !folder ||
      realpathSync.native(target.workspace) !== target.root ||
      realpathSync.native(runtime.currentCwd) !== target.root
    )
      throw new Error("The target does not match Pi's active working directory. Capture a fresh review.");
    const state = runtime.currentState;
    if (
      !state.connected ||
      runtime.clientGeneration !== target.generation ||
      state.sessionId !== target.sessionId ||
      (target.sessionFile && target.sessionFile !== state.sessionFile)
    )
      throw new Error("The Pi session changed; capture a new snapshot.");
    return folder.uri;
  };

  const checkRepository = async (workspace: string, snapshot: GitReviewSnapshot, signal?: AbortSignal) => {
    if (JSON.stringify(await gitIdentity(workspace, signal)) !== JSON.stringify(snapshot.repository))
      throw new Error("Selected workspace Git identity changed; capture a fresh review.");
  };

  const workflow: GitReviewWorkflow = new GitReviewWorkflow({
    async bindPrimarySession(workspace) {
      await assertRuntimeTarget(runtime, workspace);
      const root = await realpath(workspace);
      const { busy, sessionId, sessionFile } = runtime.currentState;
      if (busy) throw new Error("Wait for Pi to finish before reviewing changes.");
      return { workspace, root, generation: runtime.clientGeneration, sessionId, sessionFile };
    },
    checkTarget,
    pickScope,
    capture: (workspace, scope) =>
      cancellable(`Capture ${scopeLabel(scope).toLowerCase()} Git changes`, async (signal) => {
        const snapshot = await captureGitReview(workspace, scope, signal);
        await checkRepository(workspace, snapshot, signal);
        return snapshot;
      }),
    async checkSnapshot(target, snapshot, signal) {
      await checkRepository(target.workspace, snapshot, signal);
      await assertGitReviewCurrent(snapshot, signal);
    },
    async showEmpty(scope) {
      await vscode.window.showInformationMessage(`There are no ${scopeLabel(scope).toLowerCase()} changes.`);
    },
    async confirm(snapshot, content) {
      const { scope, files } = snapshot;
      const reviewed = files.filter((file) => !file.skipped).length;
      const summary =
        `${snapshot.repository.root}\n${reviewed} text files reviewed; ${files.length - reviewed} not reviewed.\n` +
        files.map((file) => `${JSON.stringify(file.path)}: ${file.skipped ?? file.status}`).join("\n");
      await documents.inspect(`${scopeLabel(scope)} review context.json`, content);
      const approval = scope.kind === "staged" ? "Send Staged Review" : "Send Review";
      return (
        (await vscode.window.showWarningMessage(
          `${summary}\nSend these ${scopeLabel(scope).toLowerCase()} snapshots to the Pi provider? Existing Pi history and later read-only tool reads are separate context.`,
          { modal: true },
          approval,
        )) === approval
      );
    },
    async promptReadOnly(target, prompt) {
      await conversation.sendRequest(prompt.request, [prompt.context], {
        resource: checkTarget(target),
        policy: "read-only",
        instructions: prompt.instructions,
        preflight: prompt.preflight,
        validate: () => {
          checkTarget(target);
          prompt.validate?.();
        },
        onResponse: prompt.onResponse,
      });
    },
    publish: (review) => views.publish(review),
    get: (id) => views.get(id),
    remove: (id) => views.remove(id),
    async openDocument({ target, snapshot }, file) {
      try {
        const relative = path.relative(target.root, path.join(snapshot.repository.root, file));
        await assertSafeFile(target.root, relative.split(path.sep).join("/"));
        // Use the workspace URI spelling so an alias cannot bypass a dirty editor buffer.
        const document = await vscode.workspace.openTextDocument(
          vscode.Uri.file(path.join(target.workspace, relative)),
        );
        const { version } = document;
        if (!(await isDocumentWritable(document)) || document.isClosed || document.version !== version)
          return undefined;
        const text = document.getText();
        return {
          text,
          version,
          assertCurrent() {
            if (document.isClosed || document.version !== version || document.getText() !== text)
              throw new Error("Finding target changed. Regenerate the fix.");
          },
          proposeFix(replacement, label, validate) {
            const range = new vscode.Range(document.positionAt(0), document.positionAt(text.length));
            addDocumentEditProposal(previews, conversation, { document, version, range }, replacement, label, validate);
          },
        };
      } catch {
        return undefined;
      }
    },
  });
  const views = new ReviewViews(context, workflow);
  const review = async (stagedOnly: boolean) => {
    const release = gate.acquire();
    try {
      const folder = await pickWorkspace();
      if (folder) await workflow.review(folder.fsPath, stagedOnly);
    } finally {
      release();
    }
  };
  context.subscriptions.push(
    vscode.commands.registerCommand("pi.askReviewFinding", (id, index) => workflow.action(id, index, false)),
    vscode.commands.registerCommand("pi.fixReviewFinding", (id, index) => workflow.action(id, index, true)),
  );
  workflowCommand(context, "pi.reviewStagedChanges", () => review(true));
  workflowCommand(context, "pi.reviewChanges", () => review(false));
  workflowCommand(context, "pi.showStagedFindings", () => views.showLatest(true));
  workflowCommand(context, "pi.showReviewFindings", () => views.showLatest());
}

async function pickScope(root: string): Promise<GitReviewScope | undefined> {
  const selected = await vscode.window.showQuickPick(
    [
      { label: "Staged Changes", scopeKind: "staged" as const },
      { label: "Unstaged Changes (including untracked)", scopeKind: "unstaged" as const },
      { label: "All Working Tree Changes", scopeKind: "workingTree" as const },
      { label: "Current Branch vs Base", scopeKind: "branch" as const },
    ],
    { title: "Choose Git review scope" },
  );
  if (selected?.scopeKind !== "branch") return selected ? { kind: selected.scopeKind } : undefined;
  const base = await vscode.window.showQuickPick(await listGitReviewBases(root), {
    title: "Select base ref (merge-base to HEAD; no fetch)",
  });
  return base ? { kind: "branch", baseRef: base.ref, baseOid: base.oid } : undefined;
}
