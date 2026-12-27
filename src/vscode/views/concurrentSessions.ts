import * as vscode from "vscode";
import type { Logger } from "../../logging";
import {
  ExclusiveOperationGate,
  InteractiveSessionSlots,
  SessionAdmission,
  type SessionWriters,
  verifySessionWorkspace,
} from "../../pi/sessions";
import type { VscodeRuntime } from "../../runtimeHost";
import { requireTrustedFile } from "../../workspaceAccess";
import { WorkspaceChangeTracker } from "./changeTracker";
import type { ExtensionUiDialogs } from "./extensionUiDialogs";
import type { SessionWindow } from "./sessionWindow";
import { PiChatViewProvider } from "./sidebar";
import { isRecord } from "./sidebarHelpers";

interface EditorSession {
  readonly panel: vscode.WebviewPanel;
  readonly runtime: VscodeRuntime;
  readonly provider: PiChatViewProvider;
  readonly tracker: WorkspaceChangeTracker;
  readonly subscriptions: vscode.Disposable[];
  readonly admission: SessionAdmission;
  readonly closing?: Promise<void>;
  readonly cleanupUnverified: boolean;
}

/** Selecting a tab changes the next command target, never the owner of work in flight. */
export class ConcurrentSessions implements vscode.Disposable {
  private readonly sessions = new Set<EditorSession>();
  private readonly creation = new ExclusiveOperationGate("Wait for the new Pi session to open.");
  private sequence = 0;
  private disposed = false;

  public constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly window: SessionWindow,
    private readonly dialogs: ExtensionUiDialogs,
    private readonly writers: SessionWriters,
    private readonly logger: Logger,
    private readonly slots = new InteractiveSessionSlots(),
  ) {
    context.subscriptions.push(
      this,
      vscode.commands.registerCommand("pi.newConcurrentSession", () => this.open()),
    );
  }

  private async workspace() {
    const cwd = this.window.current.runtime.currentCwd;
    const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(cwd));
    if (folder?.uri.scheme !== "file") throw new Error("A file-backed workspace is required.");
    // Keep the opened URI for scoped settings; canonical paths are only for safety checks and locks.
    const resource = folder.uri;
    const folderIdentity = resource.toString();
    const assertBinding = () => {
      this.assertAvailable();
      requireTrustedFile(resource);
      if (
        this.window.current.runtime.currentCwd !== cwd ||
        vscode.workspace.getWorkspaceFolder(vscode.Uri.file(cwd))?.uri.toString() !== folderIdentity ||
        vscode.workspace.getWorkspaceFolder(resource)?.uri.toString() !== folderIdentity
      )
        throw new Error("Pi workspace changed.");
    };

    const root = await verifySessionWorkspace(cwd, resource.fsPath, assertBinding);
    assertBinding();
    const choice = await vscode.window.showWarningMessage(
      "Open an independent Pi session in an editor tab? Sessions can run at the same time and change the same workspace files. They are not isolated. Closing a tab stops only that session; saved Pi history remains. New Pi actions target the last selected conversation.",
      { modal: true },
      "Open Session",
    );

    if (choice !== "Open Session") return undefined;
    assertBinding();
    await verifySessionWorkspace(cwd, resource.fsPath, assertBinding, root);
    return { resource, root, assertBinding };
  }

  public async open(): Promise<void> {
    const release = this.creation.acquire();
    const admission = new SessionAdmission();
    let runtime: VscodeRuntime | undefined;
    let tracker: WorkspaceChangeTracker | undefined;
    let panel: vscode.WebviewPanel | undefined;
    let provider: PiChatViewProvider | undefined;
    const subscriptions: vscode.Disposable[] = [];
    let session: EditorSession | undefined;
    try {
      this.assertAvailable();
      const workspace = await admission.admit(this.slots, () => this.workspace());
      if (!workspace) return;
      const { resource, root } = workspace;
      workspace.assertBinding();
      runtime = this.window.createRuntime(this.context, this.logger, {
        editorSession: true,
        editorWorkspace: { uri: resource, root },
        sessionWriters: this.writers,
      });
      subscriptions.push(runtime.onEvent((event) => admission.observe(event)));
      tracker = new WorkspaceChangeTracker();
      const label = `Pi Session ${++this.sequence}`;
      subscriptions.push(this.dialogs.addRuntime(runtime, label));
      panel = vscode.window.createWebviewPanel("pi.concurrentSession", label, vscode.ViewColumn.Active, {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, "out", "rich-content")],
      });
      const ownedPanel = panel;
      provider = new PiChatViewProvider(
        this.context,
        runtime,
        tracker,
        this.window.sidebar.controller.backgroundAgents,
        this.logger,
        { reveal: () => ownedPanel.reveal(), resource, label },
        this.window.sidebar.controller.draftStore,
      );
      const target = { runtime, controller: provider };
      subscriptions.push(this.window.retain(target, root));
      const ownedSession: EditorSession = {
        panel,
        runtime,
        provider,
        tracker,
        subscriptions,
        admission,
        get closing() {
          return admission.closing;
        },
        get cleanupUnverified() {
          return admission.cleanupUnverified;
        },
      };
      session = ownedSession;
      this.sessions.add(ownedSession);
      subscriptions.push(
        panel.onDidDispose(() => {
          void this.close(ownedSession);
        }),
        panel.webview.onDidReceiveMessage((message: unknown) => {
          if (ownedPanel.active && !ownedSession.closing && isRecord(message) && message.type === "focusSession")
            this.window.selectEditor(target);
        }),
        panel.onDidChangeViewState(() => {
          if (ownedPanel.active && !ownedSession.closing) this.window.selectEditor(target);
          if (ownedPanel.visible) ownedSession.provider.refreshView();
        }),
        runtime.onDidChangeState((state) => {
          const name = state.sessionName?.replace(/[\p{Cc}\p{Cf}]/gu, "").slice(0, 80);
          ownedPanel.title = `${label}${name ? `: ${name}` : ""}${state.busy ? " (working)" : ""}`;
        }),
      );
      provider.resolveWebviewView(panel);
      this.window.selectEditor(target);
    } catch (error) {
      if (session) {
        panel?.dispose();
        await this.close(session);
      } else if (admission.admitted) {
        provider?.dispose();
        panel?.dispose();
        await admission.close({
          shutdown: () => runtime?.shutdown(),
          dispose: () => {
            for (const subscription of subscriptions) subscription.dispose();
            tracker?.dispose();
          },
          warn: () => this.warnCleanupUnverified(),
        });
      }
      throw error;
    } finally {
      release();
    }
  }

  public revealSession(sessionFile: string): boolean {
    const session = [...this.sessions].find((entry) => entry.runtime.currentState.sessionFile === sessionFile);
    if (!session) return false;
    if (session.closing)
      throw new Error("This session's previous writer has not stopped safely. Inspect cleanup warnings.");
    session.panel.reveal();
    return true;
  }

  private assertAvailable(): void {
    if (this.disposed) throw new Error("Pi sessions are closing.");
    requireTrustedFile();
  }

  private warnCleanupUnverified(): void {
    void vscode.window.showWarningMessage(
      "Pi session cleanup could not be verified. Inspect remaining processes before conflicting work. Its session file remains blocked in this window.",
    );
  }

  private close(session: EditorSession): Promise<void> {
    return session.admission.close({
      shutdown: () => {
        this.window.deselectEditor(session.runtime);
        session.provider.dispose();
        return session.runtime.shutdown();
      },
      dispose: () => {
        for (const subscription of session.subscriptions) subscription.dispose();
        session.tracker.dispose();
      },
      forget: () => this.sessions.delete(session),
      warn: () => this.warnCleanupUnverified(),
    });
  }

  public async shutdown(): Promise<void> {
    this.disposed = true;
    const sessions = [...this.sessions];
    for (const session of sessions) session.panel.dispose();
    await Promise.all(sessions.map((session) => this.close(session)));
  }

  public dispose(): void {
    void this.shutdown();
  }
}
