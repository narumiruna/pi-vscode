import { randomUUID } from "node:crypto";
import * as vscode from "vscode";
import type { VscodeRuntime } from "../../runtimeHost";
import {
  maxSettingsMessage,
  type SettingsRestartResult,
  type SettingsRestartStatus,
  type SettingsSnapshot,
  serializedSize,
} from "../../settingsModel";
import { NativePiForm } from "./nativePiForm";
import type { PanelRuntime } from "./runtime";
import { getSettingsHtml } from "./settingsHtml";

function openSettings(): Thenable<unknown> {
  return vscode.commands.executeCommand("workbench.action.openSettings", "@ext:narumi.narumi-pi");
}

function nativeFilesAvailable(): boolean {
  return vscode.workspace.isTrusted && vscode.workspace.workspaceFolders?.[0]?.uri.scheme === "file";
}

export function registerSettingsPanel(
  context: vscode.ExtensionContext,
  currentRuntime: () => VscodeRuntime,
  restart: (expected: PanelRuntime) => Promise<boolean>,
): SettingsPanelController {
  const controller = new SettingsPanelController(context.extensionUri, currentRuntime, restart);
  context.subscriptions.push(
    controller,
    vscode.commands.registerCommand("pi.openSettings", openSettings),
    vscode.commands.registerCommand("pi.openPiConfiguration", () => controller.show()),
  );
  return controller;
}

export class SettingsPanelController implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  private listeners: vscode.Disposable[] = [];
  private queue = Promise.resolve();
  private queued = 0;
  private disposed = false;
  private nativeForm?: { owner: PanelRuntime; form: NativePiForm };
  private actionGeneration = 0;
  private restartAction?: { token: string; owner: PanelRuntime; origin: string };
  private restartResult?: SettingsRestartResult;

  public constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly currentRuntime: () => PanelRuntime,
    private readonly restart: (expected: PanelRuntime) => Promise<boolean>,
  ) {}

  public show(): void {
    if (this.disposed) return;
    if (this.panel) {
      this.panel.reveal();
      this.postSnapshot(this.panel);
      return;
    }
    const root = vscode.Uri.joinPath(this.extensionUri, "out", "settings");
    const panel = vscode.window.createWebviewPanel("pi.settings", "Pi Configuration", vscode.ViewColumn.Active, {
      enableScripts: true,
      localResourceRoots: [root],
    });
    this.panel = panel;
    this.invalidateActions();
    const invalidateNative = () => {
      this.invalidateActions();
      this.nativeForm?.form.invalidate();
      // Availability must reach the browser before an invalidation can trigger a new load.
      this.postSnapshot(panel);
      if (this.panel === panel) void panel.webview.postMessage({ type: "nativeInvalidated" });
    };
    this.listeners = [
      panel.onDidDispose(() => this.release(panel)),
      panel.webview.onDidReceiveMessage((message: unknown) => {
        const type =
          message && typeof message === "object" && !Array.isArray(message)
            ? (message as Record<string, unknown>).type
            : undefined;
        const native = type === "nativeLoad" || type === "nativeSave" || type === "nativeReset";
        const actionGeneration = this.actionGeneration;
        if (this.queued >= 16) {
          this.postRestartResult(panel, message, "rejected");
          if (native) {
            const { id } = message as Record<string, unknown>;
            if (typeof id === "string" && /^[a-zA-Z0-9-]{1,80}$/.test(id)) {
              void panel.webview.postMessage({
                type: "nativeResult",
                id,
                ok: false,
                error: "Settings are busy. Try saving this row again.",
              });
            }
          }
          return;
        }
        // Capture before queueing. A later selection must not inherit another runtime's file guards or restart token.
        const owner = native || type === "restartPi" || type === "openPiFile" ? this.currentRuntime() : undefined;
        if (native && owner && this.nativeForm?.owner !== owner) {
          this.nativeForm?.form.invalidate();
          this.nativeForm = { owner, form: new NativePiForm(owner, () => this.panel === panel && !this.disposed) };
        }
        const form = native ? this.nativeForm?.form : undefined;
        const request = form && { form, generation: type === "nativeLoad" ? form.supersede() : form.currentGeneration };
        this.queued++;
        this.queue = this.queue
          .then(() => this.handleMessage(panel, message, actionGeneration, owner, request))
          .finally(() => {
            this.queued--;
          });
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration("pi")) invalidateNative();
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(invalidateNative),
      vscode.workspace.onDidGrantWorkspaceTrust(invalidateNative),
    ];
    panel.webview.html = getSettingsHtml({
      source: panel.webview.cspSource,
      script: panel.webview.asWebviewUri(vscode.Uri.joinPath(root, "settings.js")).toString(),
      style: panel.webview.asWebviewUri(vscode.Uri.joinPath(root, "settings.css")).toString(),
    });
  }

  public dispose(): void {
    this.disposed = true;
    this.panel?.dispose();
  }

  private release(panel: vscode.WebviewPanel): void {
    if (this.panel !== panel) return;
    this.panel = undefined;
    this.restartResult = undefined;
    this.invalidateActions();
    this.nativeForm?.form.invalidate();
    this.nativeForm = undefined;
    for (const listener of this.listeners.splice(0)) listener.dispose();
  }

  private invalidateActions(): void {
    this.actionGeneration++;
    this.restartAction = undefined;
  }

  private restartOrigin(owner: PanelRuntime): string | undefined {
    const state = owner.currentState;
    if (!state.connected && !state.sessionId && !state.sessionFile) return undefined;
    return JSON.stringify([
      this.actionGeneration,
      vscode.workspace.workspaceFolders?.[0]?.uri.toString(),
      process.env.PI_CODING_AGENT_DIR,
      owner.currentCwd,
      owner.clientGeneration,
      state.sessionId,
      state.sessionFile,
      state.connected,
    ]);
  }

  private snapshot(): SettingsSnapshot {
    const available = nativeFilesAvailable();
    if (available) {
      try {
        const owner = this.currentRuntime();
        const origin = this.restartOrigin(owner);
        if (!origin) this.restartAction = undefined;
        else if (this.restartAction?.owner !== owner || this.restartAction.origin !== origin)
          this.restartAction = { token: randomUUID(), owner, origin };
      } catch {
        // Invalid launch settings must not prevent navigation to Settings or poison the panel queue.
        this.restartAction = undefined;
      }
    } else this.restartAction = undefined;
    return {
      type: "snapshot",
      nativeFilesAvailable: available,
      ...(this.restartAction ? { restartActionToken: this.restartAction.token } : {}),
    };
  }

  private postRestartResult(panel: vscode.WebviewPanel, input: unknown, status: SettingsRestartStatus): void {
    if (this.panel !== panel || this.disposed || !input || typeof input !== "object") return;
    const message = input as Record<string, unknown>;
    if (message.type !== "restartPi" || typeof message.id !== "string" || !/^[a-zA-Z0-9-]{1,80}$/.test(message.id))
      return;
    this.restartResult = { type: "restartResult", id: message.id, status };
    void panel.webview.postMessage(this.restartResult);
  }

  private postSnapshot(panel: vscode.WebviewPanel): void {
    if (this.panel === panel) void panel.webview.postMessage(this.snapshot());
  }

  private async handleMessage(
    panel: vscode.WebviewPanel,
    input: unknown,
    actionGeneration: number,
    owner: PanelRuntime | undefined,
    native?: { form: NativePiForm; generation: number },
  ): Promise<void> {
    if (this.panel !== panel || this.disposed) return;
    try {
      if (!input || typeof input !== "object" || Array.isArray(input) || serializedSize(input) > maxSettingsMessage)
        throw new Error("Invalid settings message.");
      const message = input as Record<string, unknown>;
      if (native) {
        await native.form.handle(message, native.generation, (reply) => {
          if (this.panel === panel) void panel.webview.postMessage(reply);
        });
        return;
      }
      if (message.type === "ready") {
        this.postSnapshot(panel);
        // A hidden webview can miss an outcome. Reconcile it on reveal without replaying the action.
        if (this.restartResult) void panel.webview.postMessage(this.restartResult);
        return;
      }
      if (message.type === "openNative") {
        await openSettings();
        return;
      }
      if (message.type === "openProjectApproval") {
        if (
          Object.keys(message).some((key) => key !== "type") ||
          actionGeneration !== this.actionGeneration ||
          !nativeFilesAvailable()
        )
          throw new Error("Project approval settings are unavailable or the request expired.");
        await vscode.commands.executeCommand("workbench.action.openSettings", "pi.approveProjectResources");
        return;
      }
      if (message.type === "restartPi") {
        if (
          Object.keys(message).some((key) => !["type", "id", "actionToken"].includes(key)) ||
          typeof message.id !== "string" ||
          !/^[a-zA-Z0-9-]{1,80}$/.test(message.id) ||
          typeof message.actionToken !== "string" ||
          message.actionToken !== this.restartAction?.token ||
          actionGeneration !== this.actionGeneration ||
          !nativeFilesAvailable() ||
          !owner ||
          this.restartAction.owner !== owner ||
          this.currentRuntime() !== owner ||
          this.restartAction.origin !== this.restartOrigin(owner)
        ) {
          this.postSnapshot(panel);
          this.postRestartResult(panel, message, "rejected");
          return;
        }
        this.restartAction = undefined;
        this.restartResult = undefined;
        try {
          // Dispatch through the guarded conversation, never a command that can resolve a different owner.
          const completed = await this.restart(owner);
          this.postRestartResult(
            panel,
            message,
            completed === true ? "completed" : completed === false ? "cancelled" : "failed",
          );
        } catch {
          this.postRestartResult(panel, message, "failed");
        }
        this.postSnapshot(panel);
        return;
      }
      if (message.type === "openPiFile") {
        if (message.kind !== "settings" && message.kind !== "mcp") throw new Error("Invalid Pi file kind.");
        if (message.scope !== "global" && message.scope !== "project") throw new Error("Invalid Pi scope.");
        if (!nativeFilesAvailable() || owner !== this.currentRuntime())
          throw new Error("The configuration workspace or session changed.");
        await vscode.commands.executeCommand(
          message.kind === "settings" ? "pi.openNativeSettings" : "pi.openNativeMcp",
          message.scope,
        );
        return;
      }
      throw new Error("Unknown configuration action.");
    } catch {
      if (this.panel !== panel) return;
      if (input && typeof input === "object" && (input as Record<string, unknown>).type === "restartPi") {
        this.postSnapshot(panel);
        this.postRestartResult(panel, input, "rejected");
      } else if (native) {
        const candidate = input && typeof input === "object" ? (input as Record<string, unknown>).id : undefined;
        if (typeof candidate === "string" && /^[a-zA-Z0-9-]{1,80}$/.test(candidate))
          void panel.webview.postMessage({
            type: "nativeResult",
            id: candidate,
            ok: false,
            error: "Native configuration is unavailable or the request exceeds its limit. Reload before retrying.",
          });
      } else {
        this.postSnapshot(panel);
        void panel.webview.postMessage({
          type: "result",
          ok: false,
          error: "Could not open configuration. Use the Command Palette to open settings or native management.",
        });
      }
    }
  }
}
