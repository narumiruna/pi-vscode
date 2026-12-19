import * as vscode from "vscode";

export function workflowCommand(context: vscode.ExtensionContext, id: string, action: () => Promise<void>): void {
  context.subscriptions.push(
    vscode.commands.registerCommand(id, async () => {
      try {
        await action();
      } catch (error) {
        await vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
      }
    }),
  );
}
