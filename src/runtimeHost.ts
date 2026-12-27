import path from "node:path";
import * as vscode from "vscode";
import { EditorAnnotations } from "./editorAnnotations";
import type { Logger } from "./logging";
import {
  vscodeBridgeExtensionEnvironmentKey,
  vscodeBridgePortEnvironmentKey,
  vscodeBridgeTokenEnvironmentKey,
} from "./pi/bridge";
import { createPiRpcClient } from "./pi/rpc";
import { createRuntime, type RuntimeHost, type PiRuntimeOptions as RuntimeOptions } from "./pi/runtime";
import {
  initializePiRuntime,
  piConfiguration,
  readPiInvocationOptions,
  readPiInvocationSettings,
} from "./vscode/settings";
import { createVscodeBridge } from "./vscodeBridge";

export type PiRuntimeOptions = RuntimeOptions<vscode.Uri>;
export type VscodeRuntime = ReturnType<typeof createVscodeRuntime>;

/** Integrated shells keep a window bridge even after their originating conversation closes. */
export async function registerTerminalBridge(context: vscode.ExtensionContext) {
  const host = createRuntimeHost(context);
  const bridge = createVscodeBridge();
  context.subscriptions.push({
    dispose() {
      bridge.dispose();
      host.clearBridgeEnvironment();
    },
  });
  const environment = {
    ...(await bridge.start()),
    [vscodeBridgeExtensionEnvironmentKey]: path.join(host.extensionRoot, "resources", "pi-bridge.ts"),
  };
  host.publishBridgeEnvironment(environment);
  return { bridge, environment };
}

export function createVscodeRuntime(context: vscode.ExtensionContext, logger?: Logger, options?: PiRuntimeOptions) {
  initializePiRuntime(context.extensionUri.fsPath);
  return createRuntime(createRuntimeHost(context), logger, options);
}

function describe(uri: vscode.Uri) {
  return { scheme: uri.scheme, path: uri.fsPath, identity: uri.toString() };
}

export function createRuntimeHost(context: vscode.ExtensionContext): RuntimeHost<vscode.Uri> {
  return {
    extensionRoot: context.extensionUri.fsPath,
    workspaceState: context.workspaceState,
    isTrusted: () => vscode.workspace.isTrusted,
    activeResource: () => vscode.window.activeTextEditor?.document.uri,
    describe,
    workspace(resource) {
      const folder = resource ? vscode.workspace.getWorkspaceFolder(resource) : vscode.workspace.workspaceFolders?.[0];
      return folder && describe(folder.uri);
    },
    settings: (resource) => readPiInvocationSettings(resource),
    resolveLaunch: (resource) => readPiInvocationOptions(resource),
    projectResourcesApproved: () => piConfiguration().get<boolean>("approveProjectResources", false),
    createClient: createPiRpcClient,
    createEmitter: <T>() => new vscode.EventEmitter<T>(),
    createAnnotations: () => new EditorAnnotations(),
    createBridge: createVscodeBridge,
    publishBridgeEnvironment(environment) {
      const collection = context.environmentVariableCollection;
      collection.description = "Connects process-local Pi bridge extensions to the active Pi VS Code window.";
      for (const key of [
        vscodeBridgePortEnvironmentKey,
        vscodeBridgeTokenEnvironmentKey,
        vscodeBridgeExtensionEnvironmentKey,
      ]) {
        collection.replace(key, environment[key] ?? "");
      }
    },
    clearBridgeEnvironment: () => context.environmentVariableCollection.clear(),
    deleteSessionFile: (sessionFile, useTrash) =>
      vscode.workspace.fs.delete(vscode.Uri.file(sessionFile), { useTrash }),
    async confirm(message, action) {
      return (await vscode.window.showWarningMessage(message, { modal: true }, action)) === action;
    },
    openTerminal({ cwd, command, args, env }) {
      vscode.window.createTerminal({ name: "Pi", cwd, shellPath: command, shellArgs: args, env }).show();
    },
  };
}
