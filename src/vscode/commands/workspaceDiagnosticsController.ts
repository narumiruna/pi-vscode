import { realpath } from "node:fs/promises";
import path from "node:path";
import * as vscode from "vscode";
import { assertSafeFile } from "../../backgroundResults";
import { ExclusiveOperationGate } from "../../pi/sessions";
import type { VscodeRuntime } from "../../runtimeHost";
import {
  type DiagnosticLike,
  type DiagnosticRepairSnapshot,
  diagnosticCandidates,
  diagnosticDiskText,
  diagnosticResults,
  repairDiagnostics,
} from "../../workflows/diagnostics";
import { requireTrustedFile } from "../../workspaceAccess";
import { readWorkspaceFile } from "../../workspaceFiles";
import type { PiConversationController } from "../views";
import { assertRuntimeTarget, pickWorkspace, WorkflowDocuments } from "../views";
import { addMultiFileEditProposal, isDocumentWritable, registerEditPreviewProvider } from "./editProposalController";
import { workflowCommand } from "./workflowCommand";

export function registerWorkspaceDiagnostics(
  context: vscode.ExtensionContext,
  current: () => {
    readonly runtime: Pick<VscodeRuntime, "ensureStarted" | "currentState" | "currentCwd">;
    readonly controller: PiConversationController;
  },
): void {
  const previews = registerEditPreviewProvider(context);
  const documents = new WorkflowDocuments();
  const gate = new ExclusiveOperationGate("A diagnostic repair is already being prepared.");
  const observations = new Set<DiagnosticObservation>();
  context.subscriptions.push(documents, {
    dispose: () => {
      for (const item of observations) item.dispose();
      observations.clear();
    },
  });
  workflowCommand(context, "pi.fixWorkspaceDiagnostics", async () => {
    const release = gate.acquire();
    try {
      const { runtime, controller } = current();
      const folder = await pickWorkspace();
      if (!folder) return;
      await assertRuntimeTarget(runtime, folder.fsPath);
      if (runtime.currentState.busy) throw new Error("Wait for Pi before repairing workspace diagnostics.");
      const root = await realpath(folder.fsPath);
      const sessionId = runtime.currentState.sessionId;
      const uris = new Map<string, vscode.Uri>();
      function* workspaceGroups(folder: vscode.Uri) {
        for (const [uri, diagnostics] of vscode.languages.getDiagnostics()) {
          if (uri.scheme !== "file" || vscode.workspace.getWorkspaceFolder(uri)?.uri.toString() !== folder.toString())
            continue;
          const relative = path.relative(folder.fsPath, uri.fsPath).split(path.sep).join("/");
          if (!relative || relative.startsWith("../") || path.isAbsolute(relative)) continue;
          if (!uris.has(relative)) uris.set(relative, uri);
          yield { path: relative, diagnostics: diagnostics.map(plainDiagnostic) };
        }
      }
      const choices = diagnosticCandidates(workspaceGroups(folder)).map((diagnostic) => ({
        label: diagnostic.message.slice(0, 500),
        description: `${diagnostic.path}:${diagnostic.range.start.line + 1} · ${diagnostic.source ?? "diagnostic"}`,
        diagnostic,
      }));
      if (!choices.length) {
        await vscode.window.showInformationMessage("No workspace errors or warnings are available to repair.");
        return;
      }
      choices.sort((a, b) => a.description.localeCompare(b.description) || a.label.localeCompare(b.label));
      const selected = await vscode.window.showQuickPick(choices, {
        title: "Select errors/warnings to repair (up to 100 diagnostics / 20 files)",
        canPickMany: true,
        matchOnDescription: true,
      });
      if (!selected?.length) return;
      const sources = new Map<string, vscode.TextDocument>();
      const assertRoot = async () => {
        if ((await realpath(folder.fsPath)) !== root) throw new Error("Workspace root changed during capture.");
      };
      await repairDiagnostics(
        selected.map((item) => item.diagnostic),
        {
          dirtySource: (name) => {
            const existing = vscode.workspace.textDocuments.find(
              (document) => !document.isClosed && document.uri.toString() === uris.get(name)!.toString(),
            );
            if (!existing?.isDirty) return;
            sources.set(name, existing);
            return documentSnapshot(existing);
          },
          capture: async (name, maxBytes) => {
            const uri = uris.get(name)!;
            const dirty = sources.get(name);
            let bytes: Buffer | undefined;
            if (dirty) await assertSafeFile(root, name);
            else {
              bytes = await readWorkspaceFile(root, name, maxBytes);
              if (bytes === undefined) throw new Error(`File disappeared: ${name}`);
            }
            const document = dirty ?? (await vscode.workspace.openTextDocument(uri));
            const writable = await isDocumentWritable(document);
            await assertRoot();
            sources.set(name, document);
            const diskText = bytes
              ? diagnosticDiskText(
                  bytes,
                  vscode.workspace.getConfiguration("files", uri).get<string>("encoding", "utf8"),
                  document.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n",
                )
              : undefined;
            return { ...documentSnapshot(document), writable, diskText };
          },
          currentSource: (name) => documentSnapshot(sources.get(name)!),
          currentDiagnostics: (name) => vscode.languages.getDiagnostics(uris.get(name)!).map(plainDiagnostic),
          assertSession: () => {
            requireTrustedFile(folder);
            if (runtime.currentState.sessionId !== sessionId)
              throw new Error("Pi session changed before diagnostic repair.");
          },
          assertTarget: async () => {
            await assertRuntimeTarget(runtime, root, sessionId);
            await assertRoot();
          },
          confirm: async (text, fileCount) => {
            await documents.inspect("Workspace diagnostic repair.json", text);
            return (
              (await vscode.window.showWarningMessage(
                `Send ${selected.length} diagnostics and ${fileCount} complete file snapshots to Pi? Dirty editor buffers are included. Existing Pi history and later read-only tool reads are separate context.`,
                { modal: true },
                "Send Diagnostic Repair",
              )) === "Send Diagnostic Repair"
            );
          },
          promptReadOnly: async ({ request, context, validate, instructions, onResponse }) => {
            await controller.sendRequest(request, [context], {
              resource: folder,
              policy: "read-only",
              validate,
              instructions,
              onResponse,
            });
          },
          propose: (snapshot, targets) => {
            let observation: DiagnosticObservation | undefined;
            const disposeObservation = () => {
              if (observation) {
                observation.dispose();
                observations.delete(observation);
                observation = undefined;
              }
            };
            addMultiFileEditProposal(
              previews,
              controller,
              {
                root,
                workspacePath: folder.fsPath,
                files: targets.map((target) => ({ ...target, document: sources.get(target.path)! })),
              },
              {
                label: `Repair ${selected.length} diagnostics · ${targets.length} files`,
                onWillApply: () => {
                  disposeObservation();
                  observation = new DiagnosticObservation(snapshot, sources);
                  observations.add(observation);
                  return { dispose: disposeObservation };
                },
                onApplied: async () => {
                  try {
                    await observation?.report();
                  } finally {
                    disposeObservation();
                  }
                },
                onDispose: disposeObservation,
              },
            );
          },
        },
      );
    } finally {
      release();
    }
  });
}

function documentSnapshot(document: vscode.TextDocument) {
  return { version: document.version, content: document.getText(), closed: document.isClosed };
}

function plainDiagnostic({ range, severity, source, code, message }: vscode.Diagnostic): DiagnosticLike {
  return {
    severity,
    source,
    code: typeof code === "object" ? code.value : code,
    message,
    range: {
      start: { line: range.start.line, character: range.start.character },
      end: { line: range.end.line, character: range.end.character },
    },
  };
}

/** Events only indicate provider publication; no event means no revalidation evidence. */
class DiagnosticObservation implements vscode.Disposable {
  private readonly observed = new Set<string>();
  private readonly subscription: vscode.Disposable;
  private disposed = false;
  public constructor(
    private readonly snapshot: DiagnosticRepairSnapshot,
    private readonly sources: ReadonlyMap<string, vscode.TextDocument>,
  ) {
    const affected = new Set([...sources.values()].map((document) => document.uri.toString()));
    this.subscription = vscode.languages.onDidChangeDiagnostics((event) => {
      for (const uri of event.uris) if (affected.has(uri.toString())) this.observed.add(uri.toString());
    });
  }
  public async report(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    if (this.disposed) return;
    const publications = new Map<string, readonly DiagnosticLike[]>();
    for (const [name, { uri }] of this.sources) {
      if (this.observed.has(uri.toString()))
        publications.set(name, vscode.languages.getDiagnostics(uri).map(plainDiagnostic));
    }
    const { disappeared, remaining, unverified } = diagnosticResults(this.snapshot.diagnostics, publications);
    // A non-modal notification resolves only when dismissed. Do not retain the
    // Apply lock or observation listener while the user leaves it open.
    void vscode.window.showInformationMessage(
      `Diagnostic update: ${disappeared} disappeared, ${remaining} still present, ${unverified} not revalidated. This is not test evidence.`,
    );
    this.dispose();
  }
  public dispose(): void {
    this.disposed = true;
    this.subscription.dispose();
  }
}
