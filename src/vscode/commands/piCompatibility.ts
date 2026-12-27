import * as vscode from "vscode";
import type { VscodeRuntime } from "../../runtimeHost";

export function registerPiCompatibility(context: vscode.ExtensionContext, currentRuntime: () => VscodeRuntime): void {
  context.subscriptions.push(
    vscode.commands.registerCommand("pi.extensionUiCompatibility", async () => {
      const runtime = currentRuntime();
      const choice = await vscode.window.showInformationMessage(
        "Pi RPC supports standard dialogs and text widgets. Custom terminal components, overlays, keybindings, custom tool/entry renderers, editor/header/footer components, and Pi theme switching cannot render in Pi Chat. Unsupported calls can be silent; there is no automatic detector. Use a terminal for those extensions. Handoff stops the writer for this session. The terminal keeps ownership until you explicitly return it.",
        { modal: true },
        "Hand Off to Terminal",
      );
      if (choice === "Hand Off to Terminal") await runtime.openInTerminal();
    }),
  );
}
