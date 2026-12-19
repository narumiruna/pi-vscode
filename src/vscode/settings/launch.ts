import * as vscode from "vscode";
import type { PiInvocationOptions } from "../../piLaunch";
import { type PiConfiguration, piConfiguration } from "./configuration";

let extensionRoot: string | undefined;

/** Activation supplies the workspace Extension Host installation, without starting or validating Pi. */
export function initializePiRuntime(root: string): void {
  extensionRoot = root;
}

export function readPiInvocationSettings(resource?: vscode.Uri): PiInvocationOptions {
  const configuration = piConfiguration(undefined, resource);
  const resourceFolder = resource ? vscode.workspace.getWorkspaceFolder(resource) : undefined;
  const fallbackFolder = vscode.workspace.workspaceFolders?.[0];
  const cwd = resourceFolder?.uri.fsPath ?? fallbackFolder?.uri.fsPath ?? process.cwd();
  const thinkingLevel = configuration.get<string>("thinkingLevel", "default");

  return {
    executablePath: configuration.get<string>("executablePath", "").trim(),
    cwd,
    provider: optionalSetting(configuration, "provider"),
    model: optionalSetting(configuration, "model"),
    thinkingLevel: thinkingLevel === "default" ? undefined : thinkingLevel,
  };
}

export function readPiInvocationOptions(resource?: vscode.Uri): PiInvocationOptions {
  const settings = readPiInvocationSettings(resource);
  // The Runtime entry also loads interactive RPC and bridge code. Passive settings reads need none of it.
  const { resolvePiRuntime } = require("../../pi/runtime") as typeof import("../../pi/runtime");
  return { ...settings, ...resolvePiRuntime(settings.executablePath, extensionRoot) };
}

function optionalSetting(configuration: PiConfiguration, key: string): string | undefined {
  const value = configuration.get<string>(key, "").trim();
  return value || undefined;
}
