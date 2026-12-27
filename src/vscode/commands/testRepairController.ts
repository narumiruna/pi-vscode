import { realpath } from "node:fs/promises";
import path from "node:path";
import * as vscode from "vscode";
import { assertSafeFile, readRegularText } from "../../backgroundResults";
import { runBoundedProcess } from "../../boundedProcess";
import type { VscodeRuntime } from "../../runtimeHost";
import { runTestRepair, validateTestCommand } from "../../workflows/testRepair";
import { acquireOperation } from "../../workspace/operations";
import { requireTrustedFile } from "../../workspaceAccess";
import type { PiConversationController } from "../views";
import { assertRuntimeTarget, cancellable, inspectForTransmission, pickWorkspace, WorkflowDocuments } from "../views";
import { workflowCommand } from "./workflowCommand";

export function registerTestRepair(
  context: vscode.ExtensionContext,
  current: () => {
    readonly runtime: Pick<VscodeRuntime, "ensureStarted" | "currentState" | "currentCwd">;
    readonly controller: PiConversationController;
  },
): void {
  const documents = new WorkflowDocuments();
  context.subscriptions.push(documents);
  let active = false;
  workflowCommand(context, "pi.repairFailedTest", async () => {
    if (active) throw new Error("A test repair invocation is already active.");
    active = true;
    try {
      const { runtime, controller } = current();
      const folder = await pickWorkspace();
      if (!folder) return;
      await assertRuntimeTarget(runtime, folder.fsPath);
      const sessionId = runtime.currentState.sessionId;
      const value = await vscode.window.showInputBox({
        title: "Approved test command (JSON)",
        prompt:
          'Executable and arguments only; no shell expressions. Example: {"executable":"node","args":["--test","test/example.test.js"]}',
      });
      if (!value) return;
      const command = validateTestCommand(JSON.parse(value));
      const sourceChoice = await vscode.window.showOpenDialog({
        title: "Select the single source file to propose repairing",
        defaultUri: folder,
        canSelectMany: false,
        filters: { Source: ["*"] },
      });
      const uri = sourceChoice?.[0];
      if (!uri) return;
      requireTrustedFile(uri);
      if (vscode.workspace.getWorkspaceFolder(uri)?.uri.toString() !== folder.toString())
        throw new Error("Choose a source file in the selected workspace.");
      const root = await realpath(folder.fsPath);
      // Derive names from the selected workspace spelling; root owns filesystem checks.
      const relative = path.relative(folder.fsPath, uri.fsPath).split(path.sep).join("/");
      await assertSafeFile(root, relative);
      const document = await vscode.workspace.openTextDocument(uri);
      const validateWorkspace = async () => {
        if ((await realpath(folder.fsPath)) !== root)
          throw new Error("Source workspace root changed; start a fresh repair.");
        // Recheck synchronous guards after the filesystem await.
        requireTrustedFile(uri);
        if (runtime.currentState.sessionId !== sessionId) throw new Error("Session changed; start a fresh repair.");
      };
      const captureSource = async () => {
        await validateWorkspace();
        const before = document.getText();
        const version = document.version;
        if (before.length > 200_000) throw new Error("Repair source is limited to 200,000 characters.");
        if (document.isClosed || document.isDirty)
          throw new Error("Save the selected source before capturing test evidence.");
        if ((await readRegularText(root, relative, 800_000)) !== before)
          throw new Error("Source disk contents differ from the editor; capture fresh test evidence.");
        if (document.isClosed || document.isDirty || document.version !== version)
          throw new Error("Source changed during test evidence capture.");
        return { before, version };
      };
      const method = await vscode.window.showQuickPick(["Run Approved Command", "Supply Existing Failure Log"], {
        title: "Capture test evidence",
      });
      if (!method) return;
      const readLog = async () => {
        const logUri = (
          await vscode.window.showOpenDialog({
            title: "Select existing UTF-8 failure log (up to 100,000 bytes; supplied, not observed evidence)",
            defaultUri: folder,
            canSelectMany: false,
            canSelectFiles: true,
            canSelectFolders: false,
          })
        )?.[0];
        if (!logUri) return;
        requireTrustedFile(logUri);
        const input = await readRegularText(
          await realpath(path.dirname(logUri.fsPath)),
          path.basename(logUri.fsPath),
          100_000,
        );
        if (input === undefined) throw new Error("Failure log no longer exists.");
        return input;
      };
      let preview: vscode.Uri | undefined;
      const releasePreview = () => {
        if (preview) documents.release(preview);
        preview = undefined;
      };
      await runTestRepair(command, {
        cwd: folder.fsPath,
        sourcePath: uri.fsPath,
        assertTarget: () => assertRuntimeTarget(runtime, folder.fsPath, sessionId),
        validateWorkspace,
        captureSource,
        assertCurrent: (version) => {
          requireTrustedFile(uri);
          if (document.isClosed || document.isDirty || document.version !== version)
            throw new Error("Source changed; regenerate the repair.");
          if (runtime.currentState.sessionId !== sessionId) throw new Error("Session changed; start a fresh repair.");
        },
        lineEnding: () => (document.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n"),
        readLog: method === "Supply Existing Failure Log" ? readLog : undefined,
        confirmRun: async (command, cwd) =>
          (await vscode.window.showWarningMessage(
            `Run in ${cwd}:\n${JSON.stringify(command)}\nWorkspace code executes with your permissions. 60-second timeout, 256 KiB output limit. ${process.platform === "win32" ? "Windows descendant cleanup cannot be guaranteed." : "Owned process-group cleanup enabled."}`,
            { modal: true },
            "Run Test Command",
          )) === "Run Test Command",
        acquireRun: () => acquireOperation(root, "test command"),
        run: (command, options) =>
          cancellable("Run approved tests", (signal) =>
            runBoundedProcess(command.executable, command.args, { ...options, signal }),
          ),
        inspect: (label, text) => documents.inspect(label, text),
        inspectForTransmission: (text, limit) => inspectForTransmission(documents, "Test repair context", text, limit),
        promptReadOnly: ({ request, context, validate, instructions }) =>
          controller.sendRequest(request, [context], {
            resource: folder,
            policy: "read-only",
            validate,
            instructions,
          }),
        addEditProposal: (input) => controller.addEditProposal(input),
        preview: async (text) => {
          releasePreview();
          preview = documents.create("test-repair-preview", text);
          await vscode.commands.executeCommand("vscode.diff", uri, preview, "Pi Test Repair Preview", {
            preview: true,
          });
        },
        releasePreview,
        confirmSaveAndRerun: async () =>
          (await vscode.window.showWarningMessage(
            "Apply the previewed repair, save the source and rerun the same approved test command?",
            { modal: true },
            "Save and Rerun",
          )) === "Save and Rerun",
        apply: async (length, text) => {
          const edit = new vscode.WorkspaceEdit();
          edit.replace(uri, new vscode.Range(document.positionAt(0), document.positionAt(length)), text);
          return vscode.workspace.applyEdit(edit);
        },
        save: async () => document.save(),
      });
    } finally {
      active = false;
    }
  });
}
