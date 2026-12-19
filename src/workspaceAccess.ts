import { realpathSync } from "node:fs";
import path from "node:path";
import * as vscode from "vscode";

export function isDirtyFile(absolute: string): boolean {
  const canonical = (value: string) => {
    try {
      value = realpathSync(value);
    } catch {
      value = path.resolve(value);
    }
    return process.platform === "win32" ? value.toLowerCase() : value;
  };
  return vscode.workspace.textDocuments.some(
    (document) =>
      document.uri.scheme === "file" && document.isDirty && canonical(document.uri.fsPath) === canonical(absolute),
  );
}

export function requireTrustedFile(uri?: vscode.Uri): void {
  if (!vscode.workspace.isTrusted) throw new Error("Pi workflow actions require a trusted workspace.");
  if (uri && uri.scheme !== "file")
    throw new Error("This Pi workflow requires file-backed resources; virtual resources are unsupported.");
}
