import type * as vscode from "vscode";
import type { RuntimeControls, RuntimeLifecycle, RuntimeWindow } from "../../pi/runtime";

type Lifecycle = RuntimeLifecycle<vscode.Uri>;
type Controls = RuntimeControls<vscode.Uri>;

export type NativeLocation = Pick<Lifecycle, "currentCwd">;
export type NativeWorkspace = NativeLocation & Pick<Controls, "withWorkspaceOperation">;
export type PanelRuntime = NativeWorkspace & Pick<Lifecycle, "clientGeneration" | "currentState">;
export type ManagementRuntime = NativeWorkspace &
  Pick<Lifecycle, "currentState"> &
  Pick<RuntimeWindow<vscode.Uri>, "ownsTerminal"> &
  Pick<Controls, "configureNativeRuntimeControl" | "openInTerminal" | "reloadResources">;
