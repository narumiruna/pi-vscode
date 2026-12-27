import { realpath } from "node:fs/promises";
import * as vscode from "vscode";
import type { Logger } from "../../logging";
import { externalOwnershipKey, terminalWorkspaceRoot } from "../../pi/runtime";
import { createVscodeRuntime, type PiRuntimeOptions, type VscodeRuntime } from "../../runtimeHost";
import type { PiChatViewProvider } from "./sidebar";
import type { SidebarSessions } from "./sidebarSessions";

export interface SessionTarget {
  readonly runtime: VscodeRuntime;
  readonly controller: PiChatViewProvider;
}

/** Window registrations outlive individual conversations. Resolve a command's owner once, before any await. */
export class SessionWindow {
  private readonly retained = new Set<SessionTarget>();
  private editor?: SessionTarget;
  public sidebar!: SessionTarget;
  public navigation?: SidebarSessions;

  public constructor(private readonly terminalBridgeEnvironment?: NodeJS.ProcessEnv) {}

  public get current(): SessionTarget {
    return this.editor ?? this.sidebar;
  }

  public forCommand(): SessionTarget {
    if (!this.editor) this.navigation?.ensureSelection();
    return this.current;
  }

  // Match only trusted, open folders. The stored canonical root is not a resource or a settings scope.
  public async terminalWorkspace(context: vscode.ExtensionContext) {
    const root = terminalWorkspaceRoot(context.workspaceState.get(externalOwnershipKey));
    if (!root) return undefined;
    if (vscode.workspace.isTrusted) {
      for (const { uri } of vscode.workspace.workspaceFolders ?? []) {
        if (uri.scheme !== "file" || (await realpath(uri.fsPath).catch(() => undefined)) !== root) continue;
        if (
          vscode.workspace.isTrusted &&
          vscode.workspace.getWorkspaceFolder(uri)?.uri.toString() === uri.toString() &&
          terminalWorkspaceRoot(context.workspaceState.get(externalOwnershipKey)) === root
        )
          return { uri, root };
      }
    }
    throw new Error("Open and trust the original workspace folder before returning Pi ownership.");
  }

  public createRuntime(context: vscode.ExtensionContext, logger: Logger, options: PiRuntimeOptions): VscodeRuntime {
    const runtime: VscodeRuntime = createVscodeRuntime(context, logger, {
      ...options,
      terminalBridgeEnvironment: this.terminalBridgeEnvironment,
      isCurrent: () => this.current?.runtime === runtime,
      isSelectedSidebar: () => this.sidebar?.runtime === runtime,
    });
    return runtime;
  }

  public selectSidebar(target: SessionTarget): void {
    if (this.current?.runtime !== target.runtime) this.current?.runtime.clearAnnotations();
    this.editor = undefined;
    this.sidebar = target;
  }

  public selectEditor(target: SessionTarget): void {
    if (this.current.runtime !== target.runtime) this.current.runtime.clearAnnotations();
    this.editor = target;
  }

  public deselectEditor(runtime: VscodeRuntime): void {
    if (this.editor?.runtime === runtime) {
      runtime.clearAnnotations();
      this.editor = undefined;
    }
  }

  public retain(target: SessionTarget, root?: string): vscode.Disposable {
    if (root && this.retained.size) {
      for (const { controller } of this.retained) controller.changeTracker.enableConcurrentSafety(root);
      target.controller.changeTracker.enableConcurrentSafety(root);
    }
    this.retained.add(target);
    target.controller.setSessionWindow(this);
    return {
      dispose: () => {
        this.retained.delete(target);
        this.deselectEditor(target.runtime);
      },
    };
  }

  public checkpointContent(uri: vscode.Uri): string {
    for (const { controller } of this.retained) {
      const content = controller.changeTracker.lookupPreview(uri);
      if (content !== undefined) return content;
    }
    return "Checkpoint preview expired.";
  }

  public async returnFromTerminal(): Promise<void> {
    const owner = [...this.retained].find(({ runtime }) => runtime.ownsTerminal);
    if (owner) return owner.controller.returnFromTerminal();
    if (this.navigation) return this.navigation.recoverTerminal();
    return this.current.controller.returnFromTerminal();
  }
}
