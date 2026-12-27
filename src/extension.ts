import * as vscode from "vscode";
import { registerInlineCompletions } from "./inlineCompletion";
import { removeLegacyGlobalBridgeExtensions } from "./legacyBridge";
import { type LogMetadata, PiLogger, safeErrorCategory, safeErrorCode } from "./logging";
import { InteractiveSessionSlots, SessionWriters } from "./pi/sessions";
import { registerTerminalBridge } from "./runtimeHost";
import { abortAllPiInvocations, registerPiChat } from "./vscode/chat";
import {
  registerDebugContext,
  registerEditorActions,
  registerGitReview,
  registerPiCompatibility,
  registerProviderAuthentication,
  registerSessionTransfer,
  registerTestRepair,
  registerWorkspaceDiagnostics,
  registerWorktreeCommand,
} from "./vscode/commands";
import { initializePiRuntime, registerNativePiManagement, registerSettingsPanel } from "./vscode/settings";
import {
  ConcurrentSessions,
  PiChatViewProvider,
  registerExtensionUiDialogs,
  registerPiSidebar,
  SessionWindow,
  SidebarSessions,
  WorkspaceChangeTracker,
} from "./vscode/views";
import { closeCheckpointWorker } from "./workspace/checkpoints";

let shutdownSessions: (() => Promise<void>) | undefined;

export interface PiVscodeApi {
  broadcast(event: string, data: unknown): number;
}

export async function activate(context: vscode.ExtensionContext): Promise<PiVscodeApi> {
  initializePiRuntime(context.extensionUri.fsPath);
  let channel: vscode.LogOutputChannel | undefined;
  try {
    channel = vscode.window.createOutputChannel("Pi", { log: true });
  } catch {
    // An unavailable diagnostic channel must not prevent activation.
  }
  const logger = new PiLogger(channel);
  context.subscriptions.push(logger);
  const operationId = logger.operation();
  logger.record("info", "activation", {
    operationId,
    result: "started",
    extensionVersion: context.extension.packageJSON.version,
    vscodeVersion: vscode.version,
    platform: process.platform,
    host: vscode.env.remoteName ? "remote" : "local",
  });
  let activationStage: LogMetadata["stage"] = "migration";
  try {
    return await activateWithLogger(context, logger, operationId, (stage) => {
      activationStage = stage;
    });
  } catch (error) {
    logger.record("error", "activation", {
      operationId,
      result: "failed",
      stage: activationStage,
      category: safeErrorCategory(error),
      errorCode: safeErrorCode(error),
    });
    throw error;
  }
}

async function activateWithLogger(
  context: vscode.ExtensionContext,
  logger: PiLogger,
  operationId: LogMetadata["operationId"],
  setStage: (stage: LogMetadata["stage"]) => void,
): Promise<PiVscodeApi> {
  const stage = (value: LogMetadata["stage"]) => {
    setStage(value);
    logger.record("info", "activation", { operationId, stage: value, result: "started" });
  };
  stage("migration");
  try {
    await removeLegacyGlobalBridgeExtensions();
  } catch (error) {
    throw new Error(`Could not remove the legacy global Pi bridge extension: ${formatError(error)}`, { cause: error });
  }
  stage("bridge");
  const { bridge, environment } = await registerTerminalBridge(context);
  const writers = new SessionWriters();
  const window = new SessionWindow(environment);
  // If the original folder is unavailable, leave the marker unclaimed for explicit recovery.
  const recovery = await window.terminalWorkspace(context).catch(() => false as const);
  const runtime = window.createRuntime(context, logger, {
    editorWorkspace: recovery || undefined,
    sessionWriters: writers,
    sidebarSession: true,
    restoreOnStartup: true,
  });
  stage("ownership");
  if (recovery !== false) await runtime.initializeControlOwnership();
  stage("registration");
  const dialogs = registerExtensionUiDialogs(context);
  registerPiSidebar(context, runtime, logger, window);
  const slots = new InteractiveSessionSlots();
  const sessions = new ConcurrentSessions(context, window, dialogs, writers, logger, slots);
  const sidebarSessions = new SidebarSessions({
    context,
    window,
    dialogs,
    writers,
    slots,
    logger,
    revealEditorSession: (sessionFile) => sessions.revealSession(sessionFile),
    createConversation: (independentRuntime, resource, label) => {
      const tracker = new WorkspaceChangeTracker();
      try {
        return new PiChatViewProvider(
          context,
          independentRuntime,
          tracker,
          window.sidebar.controller.backgroundAgents,
          logger,
          {
            resource,
            label,
            reveal: async () => {
              await vscode.commands.executeCommand("pi.chatView.focus");
            },
          },
          window.sidebar.controller.draftStore,
        );
      } catch (error) {
        tracker.dispose();
        throw error;
      }
    },
  });
  const current = () => window.forCommand();
  const currentRuntime = () => current().runtime;
  context.subscriptions.push(
    sidebarSessions,
    vscode.commands.registerCommand("pi.clearAnnotations", () => window.current.runtime.clearAnnotations()),
  );
  shutdownSessions = async () => {
    await Promise.allSettled([sidebarSessions.shutdown(), sessions.shutdown()]);
  };
  registerSessionTransfer(context, currentRuntime);
  registerPiCompatibility(context, () => window.current.runtime);
  registerSettingsPanel(
    context,
    () => window.current.runtime,
    (expected) => {
      const target = window.current;
      if (expected !== target.runtime || sidebarSessions.isLauncher(target.controller))
        throw new Error("The Pi session changed. Reopen Pi Configuration before restarting.");
      return target.controller.restartSessionProcess();
    },
  );
  registerNativePiManagement(context, () => window.current.runtime);
  registerProviderAuthentication(context, () => window.current.runtime);
  registerPiChat(context);
  registerEditorActions(context, current);
  registerGitReview(context, current);
  registerWorktreeCommand(context);
  registerWorkspaceDiagnostics(context, current);
  registerTestRepair(context, current);
  registerDebugContext(context, current);
  registerInlineCompletions(context, logger);
  logger.record("info", "activation", { operationId, stage: "registration", result: "ready" });
  return Object.freeze({
    broadcast: (event: string, data: unknown) =>
      bridge.broadcast(event, data) + window.current.runtime.broadcastToPi(event, data),
  });
}

export async function deactivate(): Promise<void> {
  abortAllPiInvocations();
  await Promise.allSettled([shutdownSessions?.(), closeCheckpointWorker()]);
  shutdownSessions = undefined;
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
