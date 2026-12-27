import * as vscode from "vscode";
import { scopeLabel } from "../../gitSnapshots";
import type { GitReviewWorkflow, ReviewRecord } from "../../workflows/gitReview";
import { findingRange, ReviewFindingStore } from "./reviewFindings";

export { WorkspaceChangeTracker } from "./changeTracker";
export { ConcurrentSessions } from "./concurrentSessions";
export type { PiConversationController, PiEditorConversationController } from "./conversationController";
export { registerExtensionUiDialogs } from "./extensionUiDialogs";
export { SessionWindow } from "./sessionWindow";
export { PiChatViewProvider, registerPiSidebar } from "./sidebar";
export { SidebarSessions } from "./sidebarSessions";
export {
  assertRuntimeTarget,
  cancellable,
  inspectForTransmission,
  pickWorkspace,
  WorkflowDocuments,
} from "./workflowUi";

export class ReviewViews {
  private readonly findings = new ReviewFindingStore();

  constructor(
    context: vscode.ExtensionContext,
    private readonly workflow: GitReviewWorkflow,
  ) {
    const findings = this.findings;
    context.subscriptions.push(
      findings,
      vscode.languages.registerCodeActionsProvider(
        { scheme: "pi-review" },
        {
          provideCodeActions: async (document, range) => {
            const target = findings.target(document.uri);
            if (!target) return [];
            try {
              await this.workflow.validateRecord(target.record);
            } catch {
              return [];
            }
            const values: vscode.CodeAction[] = [];
            for (const [index, finding] of target.record.result.findings.entries()) {
              if (
                finding.side !== target.side ||
                finding.path !== target.path ||
                !findingRange(finding, document.getText()).intersection(range)
              )
                continue;
              const ask = new vscode.CodeAction("Ask Pi About Finding", vscode.CodeActionKind.QuickFix);
              ask.command = {
                command: "pi.askReviewFinding",
                title: ask.title,
                arguments: [target.record.id, index],
              };
              values.push(ask);
              try {
                if (!(await this.workflow.canFix(target.record, finding))) continue;
              } catch {
                // The review may expire while VS Code opens the document.
                return [];
              }
              const fix = new vscode.CodeAction("Fix Finding with Pi (Preview)", vscode.CodeActionKind.QuickFix);
              fix.command = {
                command: "pi.fixReviewFinding",
                title: fix.title,
                arguments: [target.record.id, index],
              };
              values.push(fix);
            }
            return values;
          },
        },
        { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] },
      ),
    );
  }

  get(id: string) {
    return this.findings.get(id);
  }

  remove(id: string): void {
    this.findings.remove(id);
  }

  publish(review: Omit<ReviewRecord, "id">): void {
    const { snapshot, result } = review;
    const id = this.findings.publish(review).id;
    // Do not hold the request/operation locks until a non-modal toast is
    // dismissed, or retain an evicted snapshot in its action callback.
    void vscode.window
      .showInformationMessage(
        `${result.findings.length} ${scopeLabel(snapshot.scope).toLowerCase()} findings${result.incomplete ? " · Incomplete review; see skipped scope" : " · Review complete"}.`,
        "Findings",
      )
      .then((action) => (action ? this.navigate(this.findings.get(id)) : undefined))
      .then(undefined, (error: unknown) => {
        void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
      });
  }

  showLatest(stagedOnly = false): Promise<void> {
    return this.navigate(this.findings.latest(stagedOnly));
  }

  private async navigate(record: ReviewRecord | undefined) {
    const findings = this.findings;
    if (!record) throw new Error("Run Review Changes first. Review results expire on reload.");
    await this.workflow.validateRecord(record);
    const selected = await vscode.window.showQuickPick(
      record.result.findings.map((finding, index) => ({
        label: `${finding.severity}: ${finding.message}`,
        description: `${JSON.stringify(finding.path)}:${finding.startLine} (${finding.side})`,
        index,
      })),
      {
        title: `${scopeLabel(record.snapshot.scope)} findings${record.result.incomplete ? " · incomplete review" : ""}`,
        matchOnDescription: true,
      },
    );
    if (!selected) return;
    await this.workflow.validateRecord(record);
    const finding = record.result.findings[selected.index];
    if (!finding) return;
    const file = record.snapshot.files.find(
      (file) => (finding.side === "before" ? file.oldPath : file.path) === finding.path,
    );
    if (!file) return;
    const before = findings.uri(record, "before", file.oldPath);
    const after = findings.uri(record, "after", file.path);
    await vscode.commands.executeCommand(
      "vscode.diff",
      before,
      after,
      `Captured ${scopeLabel(record.snapshot.scope).toLowerCase()} diff: ${file.path}`,
      { preview: true },
    );
    await vscode.window.showTextDocument(
      await vscode.workspace.openTextDocument(finding.side === "before" ? before : after),
      { preview: true, selection: findingRange(finding, file[finding.side] ?? "") },
    );
  }
}
