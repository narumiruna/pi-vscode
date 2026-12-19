import path from "node:path";
import * as vscode from "vscode";
import { type Bridge, type BridgeOperations, createBridge } from "./pi/bridge";
import { isCodeContextOperation, queryCodeContext } from "./semanticContext";
import { requireTrustedFile } from "./workspaceAccess";

const maxSelectionCharacters = 20_000;
const maxDiagnostics = 100;
const maxDiagnosticMessageCharacters = 2_000;

export function createVscodeBridge(annotations?: BridgeOperations["annotations"]): Bridge {
  return createBridge({
    annotations,
    editorContext,
    async codeContext(target, operation) {
      if (!isCodeContextOperation(operation)) throw new Error("VS Code bridge semantic operation is unsupported.");
      const uri = vscode.Uri.file(target.path);
      requireTrustedFile(uri);
      if (!vscode.workspace.getWorkspaceFolder(uri)) throw new Error("Semantic target is outside the workspace.");
      return queryCodeContext(operation, uri, new vscode.Position(target.line - 1, target.column - 1));
    },
    async openFile(target, preserveFocus) {
      const document = await vscode.workspace.openTextDocument(vscode.Uri.file(target.path));
      const line = Math.min(target.line - 1, Math.max(document.lineCount - 1, 0));
      const column = Math.min(target.column - 1, document.lineAt(line).text.length);
      const position = new vscode.Position(line, column);
      const editor = await vscode.window.showTextDocument(document, {
        preview: false,
        preserveFocus,
        selection: new vscode.Range(position, position),
      });
      editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
      return {
        uri: document.uri.toString(),
        path: document.uri.fsPath,
        line: position.line + 1,
        column: position.character + 1,
      };
    },
    notify(message, level) {
      if (level === "error") {
        void vscode.window.showErrorMessage(message);
      } else if (level === "warning") {
        void vscode.window.showWarningMessage(message);
      } else {
        void vscode.window.showInformationMessage(message);
      }
    },
  });
}

function editorContext(): Record<string, unknown> {
  const editor = vscode.window.activeTextEditor;
  return {
    workspaceFolders: (vscode.workspace.workspaceFolders ?? []).map((folder) => ({
      name: folder.name,
      uri: folder.uri.toString(),
      path: folder.uri.scheme === "file" ? folder.uri.fsPath : undefined,
    })),
    activeEditor: editor ? describeEditor(editor, true) : undefined,
    visibleEditors: vscode.window.visibleTextEditors.map((visibleEditor) => describeEditor(visibleEditor, false)),
    diagnostics: editor
      ? vscode.languages.getDiagnostics(editor.document.uri).slice(0, maxDiagnostics).map(describeDiagnostic)
      : [],
  };
}

function describeEditor(editor: vscode.TextEditor, includeSelection: boolean): Record<string, unknown> {
  const document = editor.document;
  const folder = vscode.workspace.getWorkspaceFolder(document.uri);
  const selection = editor.selection;
  const selectedText = includeSelection ? document.getText(selection) : "";
  return {
    uri: document.uri.toString(),
    path: document.uri.scheme === "file" ? document.uri.fsPath : undefined,
    relativePath:
      folder && folder.uri.scheme === "file" && document.uri.scheme === "file"
        ? path.relative(folder.uri.fsPath, document.uri.fsPath)
        : undefined,
    languageId: document.languageId,
    version: document.version,
    dirty: document.isDirty,
    selection: includeSelection
      ? {
          start: describePosition(selection.start),
          end: describePosition(selection.end),
          text: selectedText.slice(0, maxSelectionCharacters),
          truncated: selectedText.length > maxSelectionCharacters,
        }
      : undefined,
  };
}

function describeDiagnostic(diagnostic: vscode.Diagnostic): Record<string, unknown> {
  return {
    severity: ["Error", "Warning", "Information", "Hint"][diagnostic.severity] ?? "Unknown",
    message: diagnostic.message.slice(0, maxDiagnosticMessageCharacters),
    source: diagnostic.source,
    code: typeof diagnostic.code === "object" ? diagnostic.code.value : diagnostic.code,
    range: {
      start: describePosition(diagnostic.range.start),
      end: describePosition(diagnostic.range.end),
    },
  };
}

function describePosition(position: vscode.Position): Record<string, number> {
  return { line: position.line + 1, column: position.character + 1 };
}
