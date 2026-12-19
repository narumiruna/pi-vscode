import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import path from "node:path";
import * as vscode from "vscode";
import { piConfiguration } from "./configuration";
import {
  type BashResultView,
  shellAbortDeadlineMs,
  shellExecutionDeadlineMs,
  validateShellCommand,
} from "./directShell";
import { EditorAnnotations } from "./editorAnnotations";
import { type ExtensionDialogRequest, ExtensionDialogRequests } from "./extensionDialogRequests";
import { type Logger, nullLogger, type OperationId, safeErrorCategory, safeErrorCode } from "./logging";
import {
  vscodeAnnotationTokenEnvironmentKey,
  vscodeBridgeExtensionEnvironmentKey,
  vscodeBridgePortEnvironmentKey,
  vscodeBridgeTokenEnvironmentKey,
} from "./pi/bridge";
import {
  createPiRpcClient,
  type PiRpcClient,
  type PiRpcClientOptions,
  type PiRpcEvent,
  type PiRpcImage,
  type PiRpcQueue,
  parseRpcQueue,
} from "./pi/rpc";
import { ConversationResponseCapture, ExclusiveOperationGate } from "./pi/sessions";
import { PiRuntimeControl } from "./piRuntimeControl";
import { assertAssignedSessionWorkspace, assertSessionWorkspace, MissingSessionFileError } from "./sessionIdentity";
import { SessionInUseError, type SessionWriters } from "./sessionWriters";
import { createVscodeBridge } from "./vscodeBridge";
import { initializePiRuntime, readPiInvocationOptions, readPiInvocationSettings } from "./vscodePi";
import { markWorkspaceCleanupUnverified } from "./workspace/operations";

const sessionPathKey = "pi.rpc.sessionPath.v1";
let nextRuntimeGeneration = 0;

export interface PiRuntimeOptions {
  readonly editorSession?: boolean;
  /** Auxiliary Sidebar role; primary window services and persistence remain separate. */
  readonly sidebarSession?: boolean;
  /** Original workspace binding for either additional runtime role. */
  readonly editorWorkspace?: { readonly uri: vscode.Uri; readonly root: string };
  /** Cold-start saved target; failure must not substitute a fresh session. */
  readonly initialSession?: { readonly file: string; readonly sessionId?: string };
  readonly sessionWriters?: SessionWriters;
}
const maxQueueRecoveryBytes = 30 * 1024 * 1024;
const maxPendingQueueDisplayCharacters = 1_000;

export class SessionTrashUnavailableError extends Error {
  public constructor(
    public readonly sessionFile: string,
    options?: ErrorOptions,
    public readonly operationId: OperationId = "op-0",
  ) {
    super("This file provider cannot move the conversation to Trash.", options);
    this.name = "SessionTrashUnavailableError";
  }
}

export function isTrashUnavailableError(error: unknown): boolean {
  const code = isRecord(error) && typeof error.code === "string" ? error.code.toLowerCase() : "";
  const message = (
    isRecord(error) && typeof error.message === "string" ? error.message : formatError(error)
  ).toLowerCase();
  return (
    code === "notsupported" ||
    code === "not_supported" ||
    /trash.{0,80}(?:unavailable|unsupported|not supported|not implemented)/.test(message) ||
    /(?:provider|filesystem).{0,40}(?:does not support|unsupported).{0,40}trash/.test(message)
  );
}

export type DeleteConversationOutcome =
  | { readonly status: "deleted"; readonly permanently: boolean }
  | { readonly status: "kept" }
  | { readonly status: "failed"; readonly error: unknown; readonly permanently: boolean };

export async function deleteConversationWithTrashFallback(actions: {
  readonly moveToTrash: () => Promise<void>;
  readonly confirmPermanent: (error: SessionTrashUnavailableError) => Promise<boolean>;
  readonly deletePermanently: (error: SessionTrashUnavailableError) => Promise<void>;
}): Promise<DeleteConversationOutcome> {
  let trashUnavailable: SessionTrashUnavailableError;
  try {
    await actions.moveToTrash();
    return { status: "deleted", permanently: false };
  } catch (error) {
    if (!(error instanceof SessionTrashUnavailableError)) return { status: "failed", error, permanently: false };
    trashUnavailable = error;
  }
  if (!(await actions.confirmPermanent(trashUnavailable))) return { status: "kept" };
  try {
    await actions.deletePermanently(trashUnavailable);
    return { status: "deleted", permanently: true };
  } catch (error) {
    return { status: "failed", error, permanently: true };
  }
}

export class NativeRuntimeControlAppliedError extends Error {
  public constructor() {
    super(
      "Pi acknowledged a runtime change, but current-state verification failed. Global persistence remains unverified. Check the active runtime and file before retrying.",
    );
    this.name = "NativeRuntimeControlAppliedError";
  }
}

export interface PendingQueueInstruction {
  readonly id: string;
  readonly kind: "steering" | "followUp";
  readonly text: string;
  readonly hasAttachments: boolean;
}

export interface PiRuntimePendingQueue {
  readonly steering: readonly PendingQueueInstruction[];
  readonly followUp: readonly PendingQueueInstruction[];
}

export interface QueueInstructionDeliveredEvent extends PiRpcEvent {
  readonly type: "queue_instruction_delivered";
  readonly instruction: PendingQueueInstruction;
}

export interface PiRuntimeState {
  readonly connected: boolean;
  readonly busy: boolean;
  readonly model?: Record<string, unknown>;
  readonly thinkingLevel?: string;
  readonly steeringMode?: "all" | "one-at-a-time";
  readonly followUpMode?: "all" | "one-at-a-time";
  readonly autoCompactionEnabled?: boolean;
  readonly sessionFile?: string;
  readonly sessionId?: string;
  readonly sessionName?: string;
  readonly availableModels: readonly Record<string, unknown>[];
  readonly availableThinkingLevels: readonly string[];
  readonly commands: readonly Record<string, unknown>[];
  readonly stats?: Record<string, unknown>;
  readonly queue?: PiRpcQueue;
  readonly pendingQueue?: PiRuntimePendingQueue;
  readonly queueable?: boolean;
  readonly recoveredDrafts?: readonly { id: string; text: string; uncertain: boolean; hasAttachments?: boolean }[];
}

export interface QueueInstructionOptions {
  readonly instructionId?: string;
  readonly images?: readonly PiRpcImage[];
  readonly resource?: vscode.Uri;
  readonly recoveryText?: string;
  readonly restoreAttachments?: () => void;
  readonly hasAttachments?: boolean;
  readonly recoveryBytes?: number;
}

type RuntimeQueueKind = "steering" | "followUp";
interface TrackedQueueInstruction {
  readonly id: string;
  readonly kind: RuntimeQueueKind;
  readonly message: string;
  readonly recoveryText: string;
  readonly restoreAttachments?: () => void;
  readonly hasAttachments: boolean;
  readonly recoveryBytes: number;
}

export function runtimeSessionIdentityChanged(
  before: Pick<PiRuntimeState, "sessionFile" | "sessionId">,
  after: Pick<PiRuntimeState, "sessionFile" | "sessionId">,
): boolean {
  return Boolean(
    (before.sessionFile && after.sessionFile && before.sessionFile !== after.sessionFile) ||
      (before.sessionId && after.sessionId && before.sessionId !== after.sessionId),
  );
}

interface RuntimeRequestLog {
  readonly operationId: OperationId;
  generation: number;
  cancelled: boolean;
  sideEffects: boolean;
  submitted: boolean;
  exited: boolean;
}

/** Owns VS Code RPC, bridge, policy and extension UI lifecycle; not an SDK runtime. */
export class PiRuntimeManager implements vscode.Disposable {
  private readonly extensionDialogs = new ExtensionDialogRequests();
  private readonly dialogOrigins = new WeakMap<PiRpcEvent, ExtensionDialogRequest>();
  private dialogGeneration = 0;
  private readonly eventEmitter = new vscode.EventEmitter<PiRpcEvent>();
  private readonly stateEmitter = new vscode.EventEmitter<PiRuntimeState>();
  private readonly annotations = new EditorAnnotations();
  private readonly bridge = createVscodeBridge((method, params, isCancelled) =>
    this.annotationRequest(method, params, isCancelled),
  );
  private annotationLaunch:
    | { readonly client: PiRpcClient; readonly credential: string; readonly cwd: string }
    | undefined;
  private annotationScope = randomBytes(32).toString("hex");
  private client: PiRpcClient | undefined;
  private nextClientGeneration = 0;
  private readonly clientGenerations = new WeakMap<PiRpcClient, number>();
  private readonly clientRoots = new WeakMap<PiRpcClient, string>();
  private readonly unverifiedCleanupClients = new WeakSet<PiRpcClient>();
  private readonly clientStops = new WeakMap<PiRpcClient, Promise<void>>();
  private readonly inFlightClientStops = new Set<Promise<void>>();
  private requestLog: RuntimeRequestLog | undefined;
  private disposed = false;
  private shutdownPromise: Promise<void> | undefined;
  private rememberedSession: string | undefined;
  private initialSession: PiRuntimeOptions["initialSession"];
  private clientSubscription: vscode.Disposable | undefined;
  private startPromise: Promise<void> | undefined;
  private resource: vscode.Uri | undefined;
  private readonly editorWorkspace:
    | { readonly uri: vscode.Uri; readonly identity: string; readonly root: string }
    | undefined;
  private state: PiRuntimeState;
  private readonly queueGate = new ExclusiveOperationGate("Wait for the current queue operation.");
  private readonly ownership = new ExclusiveOperationGate("Wait for the current Pi request or session operation.");
  private refreshRevision = 0;
  private readonly control: PiRuntimeControl;
  private queueStopping = false;
  private promptActive = false;
  private shellActive:
    | {
        readonly id: string;
        readonly client: PiRpcClient;
        readonly sessionId: string;
        readonly sessionFile?: string;
        readonly cwd: string;
        readonly workspacePath: string;
        readonly assertCurrent: () => Promise<void>;
        cancelled: boolean;
        execution?: Promise<BashResultView>;
        stopping?: Promise<void>;
      }
    | undefined;
  private queueRevision = 0;
  private readonly trackedQueue: Record<RuntimeQueueKind, TrackedQueueInstruction[]> = { steering: [], followUp: [] };
  private readonly awaitingQueueStarts: TrackedQueueInstruction[] = [];
  private readonly recoveredAttachmentHandles = new Map<
    string,
    { readonly restore: () => void; readonly bytes: number }
  >();
  private pendingInstruction:
    | { record: TrackedQueueInstruction; minimumOccurrences: number; observed: boolean; delivered: boolean }
    | undefined;

  public readonly onEvent = this.eventEmitter.event;
  public readonly onDidChangeState = this.stateEmitter.event;

  public constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly logger: Logger = nullLogger,
    private readonly options: PiRuntimeOptions = {},
  ) {
    initializePiRuntime(context.extensionUri.fsPath);
    this.initialSession = options.initialSession ? { ...options.initialSession } : undefined;
    this.rememberedSession = this.initialSession?.file;
    if (this.isAdditionalSession && options.editorWorkspace) {
      this.editorWorkspace = { ...options.editorWorkspace, identity: options.editorWorkspace.uri.toString() };
      this.resource = this.editorWorkspace.uri;
    }
    this.state = emptyState();
    const runtime = this;
    this.control = new PiRuntimeControl({
      context,
      editorSession: this.isAdditionalSession,
      get cwd() {
        return runtime.currentCwd;
      },
      get resource() {
        return runtime.resource;
      },
      get state() {
        return runtime.state;
      },
      get client() {
        return runtime.client;
      },
      get hasPendingDialogs() {
        return runtime.hasPendingExtensionDialogs;
      },
      get queuePending() {
        return runtime.hasPendingQueueWork;
      },
      owned: (action) => runtime.owned(action),
      start: () => runtime.ensureStarted(runtime.resource),
      startSession: (sessionFile, allowUnsaved, root) => runtime.createAndStartClient(sessionFile, allowUnsaved, root),
      stop: () => runtime.stopClient(),
      refresh: () => runtime.refreshState(true, true),
      emit: (event) => {
        if (event.type === "runtime_warning") runtime.emitWarning(event);
        else runtime.eventEmitter.fire(event);
      },
      resetUi: () => runtime.resetExtensionUi(),
      terminalOptions: async () =>
        runtime.buildClientOptions(runtime.state.sessionFile, await runtime.bridgeEnvironment()),
    });
  }

  public get currentState(): PiRuntimeState {
    return { ...this.state, busy: this.state.busy || this.ownership.isPending };
  }

  public get clientGeneration(): number {
    return this.generation;
  }

  private get generation(): number {
    return (this.client && this.clientGenerations.get(this.client)) ?? this.nextClientGeneration;
  }

  private get hasPendingQueueWork(): boolean {
    return (
      this.queueGate.isPending ||
      this.queueStopping ||
      Boolean(
        this.pendingInstruction ||
          this.state.queue?.steering.length ||
          this.state.queue?.followUp.length ||
          this.state.pendingQueue?.steering.length ||
          this.state.pendingQueue?.followUp.length ||
          this.awaitingQueueStarts.length,
      )
    );
  }

  private logWarning(
    event: PiRpcEvent,
    generation = this.generation,
    operationId = this.requestLog?.operationId,
  ): void {
    if (event.warningCode === "cleanup-unverified" && this.client && generation === this.generation)
      this.unverifiedCleanupClients.add(this.client);
    this.logger.warning(event.warningCode, generation, { operationId });
  }

  private markClientCleanupUnverified(client: PiRpcClient): void {
    this.unverifiedCleanupClients.add(client);
    const root = this.clientRoots.get(client);
    if (root) markWorkspaceCleanupUnverified(root);
  }

  private emitWarning(event: PiRpcEvent, generation = this.generation, operationId?: OperationId): void {
    this.logWarning(event, generation, operationId ?? this.requestLog?.operationId);
    this.eventEmitter.fire(event);
  }

  private logProcessExit(event: PiRpcEvent, generation: number, operationId?: OperationId): void {
    this.logger.record(event.expected === true ? "info" : "warn", "process-exit", {
      operationId,
      generation,
      expected: event.expected === true,
      exitCode: typeof event.code === "number" ? event.code : null,
      signal: event.signal,
    });
  }

  private async logRequest<T>(
    command: "prompt" | "bash",
    retryable: boolean,
    action: (request: RuntimeRequestLog) => Promise<T>,
  ): Promise<T> {
    const request: RuntimeRequestLog = {
      operationId: this.logger.operation(),
      generation: this.generation,
      cancelled: false,
      sideEffects: false,
      submitted: false,
      exited: false,
    };
    const started = Date.now();
    this.logger.record("info", "request", {
      operationId: request.operationId,
      generation: request.generation,
      command,
      result: "started",
    });
    let result: "completed" | "failed" | "cancelled" | "uncertain" = "failed";
    let failure: unknown;
    try {
      const value = await action(request);
      if (command === "bash" && isRecord(value) && value.cancelled === true) request.cancelled = true;
      result = request.cancelled ? "cancelled" : value === undefined ? "failed" : "completed";
      if (result !== "completed" && request.sideEffects) result = "uncertain";
      return value;
    } catch (error) {
      failure = error;
      result =
        request.sideEffects || request.exited || (command === "bash" && request.submitted)
          ? "uncertain"
          : request.cancelled
            ? "cancelled"
            : "failed";
      throw error;
    } finally {
      this.logger.record(result === "completed" || result === "cancelled" ? "info" : "warn", "request", {
        operationId: request.operationId,
        generation: request.generation || this.generation,
        command,
        result,
        durationMs: Date.now() - started,
        retryAvailable:
          command === "prompt" &&
          retryable &&
          request.submitted &&
          !request.exited &&
          (result === "failed" || result === "cancelled") &&
          !request.sideEffects,
        ...(failure === undefined ? {} : { category: safeErrorCategory(failure), errorCode: safeErrorCode(failure) }),
      });
      if (this.requestLog === request) this.requestLog = undefined;
    }
  }

  private async owned<T>(action: () => Promise<T>): Promise<T> {
    const release = this.ownership.acquire();
    this.stateEmitter.fire(this.currentState);
    try {
      return await action();
    } finally {
      release();
      this.stateEmitter.fire(this.currentState);
    }
  }

  public get currentCwd(): string {
    return this.editorWorkspace?.uri.fsPath ?? readPiInvocationSettings(this.resource).cwd;
  }

  private get isAdditionalSession(): boolean {
    return Boolean(this.options.editorSession || this.options.sidebarSession);
  }

  private get bridgeExtensionPath(): string {
    return path.join(this.context.extensionUri.fsPath, "resources", "pi-bridge.ts");
  }

  private async bridgeEnvironment(): Promise<NodeJS.ProcessEnv> {
    return {
      ...(await this.bridge.start()),
      [vscodeBridgeExtensionEnvironmentKey]: this.bridgeExtensionPath,
    };
  }

  public initializeControlOwnership(): Promise<void> {
    if (this.isAdditionalSession) return Promise.resolve();
    return this.control.initializeOwnership();
  }

  public async initializeBridge(): Promise<void> {
    if (this.isAdditionalSession) return;
    const environment = await this.bridgeEnvironment();
    this.context.environmentVariableCollection.description =
      "Connects process-local Pi bridge extensions to the active Pi VS Code window.";
    for (const key of [
      vscodeBridgePortEnvironmentKey,
      vscodeBridgeTokenEnvironmentKey,
      vscodeBridgeExtensionEnvironmentKey,
    ]) {
      this.context.environmentVariableCollection.replace(key, environment[key] ?? "");
    }
  }

  public broadcastToPi(event: string, data: unknown): number {
    return this.bridge.broadcast(event, data);
  }

  public clearAnnotations(): void {
    this.annotationScope = randomBytes(32).toString("hex");
    this.annotations.clear();
  }

  private async annotationRequest(
    method: "annotationOrigin" | "annotate",
    params: Record<string, unknown>,
    isCancelled: () => boolean,
  ): Promise<unknown> {
    if (this.isAdditionalSession) throw new Error("Annotations are available only in the primary Pi sidebar session.");
    const launch = this.annotationLaunch;
    const scope = this.annotationScope;
    const sessionId = this.state.sessionId;
    const sessionFile = this.state.sessionFile;
    const cwd = this.currentCwd;
    if (!launch) throw new Error("Annotations require the current foreground sidebar session.");
    const assertCurrent = () => {
      if (
        this.disposed ||
        isCancelled() ||
        !vscode.workspace.isTrusted ||
        this.annotationLaunch !== launch ||
        this.client !== launch.client ||
        !launch.client.isRunning ||
        !this.state.connected ||
        !sessionId ||
        this.state.sessionId !== sessionId ||
        this.state.sessionFile !== sessionFile ||
        this.annotationScope !== scope ||
        this.currentCwd !== cwd ||
        (this.ownership.isPending && !this.promptActive) ||
        this.shellActive
      )
        throw new Error("Annotations require the current foreground sidebar session.");
      this.control.assertSidebarOwnership();
    };
    assertCurrent();
    if (method === "annotationOrigin") {
      if (
        Object.keys(params).some((key) => !["credential", "sessionId", "cwd"].includes(key)) ||
        !annotationTokenMatches(params.credential, launch.credential) ||
        params.sessionId !== sessionId ||
        typeof params.cwd !== "string" ||
        params.cwd.length > 8_192 ||
        !path.isAbsolute(params.cwd)
      )
        throw new Error("Annotation foreground authorization failed.");
      const cwd = await realpath(params.cwd);
      if (cwd !== launch.cwd || (await realpath(this.currentCwd)) !== launch.cwd)
        throw new Error("Annotation workspace does not match the foreground session.");
      assertCurrent();
      return { origin: scope };
    }
    if (
      Object.keys(params).some((key) => !["origin", "path", "annotations"].includes(key)) ||
      !annotationTokenMatches(params.origin, scope)
    )
      throw new Error("Annotation origin expired or is unavailable.");
    // Enter the controller before any await so it captures document versions and clear revisions at arrival.
    return this.annotations.annotate(
      { path: params.path, annotations: params.annotations },
      { cwd, root: launch.cwd, assertCurrent },
    );
  }

  public async ensureStarted(resource?: vscode.Uri, operationId?: OperationId): Promise<void> {
    if (this.disposed) throw new Error("Pi runtime is closing.");
    await this.control.initializeOwnership();
    if (this.disposed) throw new Error("Pi runtime is closing.");
    this.control.assertSidebarOwnership();
    if (!vscode.workspace.isTrusted) throw new Error("Pi requires a trusted workspace.");
    if (resource && !["file", "untitled"].includes(resource.scheme))
      throw new Error("Pi requires file-backed resources (or an untitled editor in a file-backed workspace).");
    const folder = resource ? vscode.workspace.getWorkspaceFolder(resource) : vscode.workspace.workspaceFolders?.[0];
    if (folder && folder.uri.scheme !== "file") throw new Error("Pi does not support virtual workspaces.");
    if (this.editorWorkspace) await this.assertEditorWorkspace();
    if (this.disposed) throw new Error("Pi runtime is closing.");
    if (this.startPromise) {
      return this.startPromise;
    }
    if (this.client?.isRunning) {
      return;
    }
    this.resource =
      this.editorWorkspace?.uri ?? resource ?? this.resource ?? vscode.window.activeTextEditor?.document.uri;
    this.startPromise = this.startClient(operationId);
    try {
      await this.startPromise;
    } finally {
      this.startPromise = undefined;
    }
  }

  private async assertEditorWorkspace(): Promise<void> {
    const binding = this.editorWorkspace;
    if (!binding) return;
    this.assertEditorWorkspaceMembership();
    const root = await realpath(binding.uri.fsPath);
    this.assertEditorWorkspaceMembership();
    if (root !== binding.root) throw new Error("Pi session workspace changed. Close this session and open a new one.");
    if (!vscode.workspace.isTrusted) throw new Error("Pi requires a trusted workspace.");
  }

  private assertEditorWorkspaceMembership(): void {
    const binding = this.editorWorkspace;
    if (binding && vscode.workspace.getWorkspaceFolder(binding.uri)?.uri.toString() !== binding.identity)
      throw new Error("Pi session workspace changed. Close this session and open a new one.");
  }

  private async assertResourceMatchesActiveWorkspace(resource: vscode.Uri): Promise<void> {
    if (!["file", "untitled"].includes(resource.scheme)) throw new Error("Pi requests require file-backed resources.");
    const target = readPiInvocationSettings(resource).cwd;
    if ((await realpath(target)) !== (await realpath(this.currentCwd)))
      throw new Error(
        "The target workspace differs from Pi's active working directory. Switch workspace/session explicitly.",
      );
  }

  public async prompt(
    message: string,
    resource?: vscode.Uri,
    images?: readonly PiRpcImage[],
    onAccepted?: () => void,
    beforeSubmit?: () => void | Promise<() => void>,
    allowQueue = false,
    retryable = false,
  ): Promise<string | { disposition: "handled" } | undefined> {
    return this.logRequest("prompt", retryable, (request) =>
      this.promptRequest(request, message, resource, images, onAccepted, beforeSubmit, allowQueue),
    );
  }

  private async promptRequest(
    request: RuntimeRequestLog,
    message: string,
    resource?: vscode.Uri,
    images?: readonly PiRpcImage[],
    onAccepted?: () => void,
    beforeSubmit?: () => void | Promise<() => void>,
    allowQueue = false,
  ): Promise<string | { disposition: "handled" } | undefined> {
    if (/^\/vscode-pi-/i.test(message.trimStart()))
      throw new Error("The vscode-pi-* namespace is reserved for verified host controls.");
    return this.owned(async () => {
      this.requestLog = request;
      await this.ensureStarted(resource);
      if (resource) await this.assertResourceMatchesActiveWorkspace(resource);
      const client = this.requireClient();
      if (this.state.busy) {
        throw new Error("Pi is already working. Send a steering message or cancel the active request first.");
      }
      const captureOrigin = [this.generation, this.state.sessionId, this.state.sessionFile, this.currentCwd];
      const preparation = beforeSubmit?.();
      const commit = preparation && (await preparation);
      if (resource && preparation) await this.assertResourceMatchesActiveWorkspace(resource);
      if (this.editorWorkspace) await this.assertEditorWorkspace();
      this.assertEditorWorkspaceMembership();
      if (!vscode.workspace.isTrusted) throw new Error("Pi requires a trusted workspace.");
      const current = [this.generation, this.state.sessionId, this.state.sessionFile, this.currentCwd];
      if (
        this.disposed ||
        this.client !== client ||
        !client.isRunning ||
        this.state.busy ||
        captureOrigin.some((value, index) => value !== current[index])
      )
        throw new Error("Pi request was disposed or replaced before submission.");
      commit?.();

      const settled = this.createSettledWaiter();
      void settled.promise.catch(() => undefined);
      this.promptActive = true;
      this.trackedQueue.steering.splice(0);
      this.trackedQueue.followUp.splice(0);
      this.awaitingQueueStarts.splice(0);
      this.updateState({
        busy: true,
        queueable: allowQueue,
        queue: { steering: [], followUp: [] },
        pendingQueue: emptyPendingQueue(),
      });
      try {
        request.submitted = true;
        request.generation = this.generation;
        const disposition = await client.prompt(message, images);
        onAccepted?.();
        if (disposition === "handled") {
          this.promptActive = false;
          this.updateState({ busy: false });
          await this.refreshStateAfterCommand(true, "Slash command");
          return { disposition: "handled" };
        }
        return await settled.promise;
      } catch (error) {
        this.promptActive = false;
        await (this.shutdownPromise ?? (this.client === client ? this.stopClient() : this.stopDetachedClient(client)));
        this.updateState({ busy: false });
        throw error;
      } finally {
        this.promptActive = false;
        this.updateState({ queueable: false });
        settled.dispose();
      }
    });
  }

  /** Only the explicit idle composer dispatch calls this mutation route. */
  public async executeBash(
    command: string,
    excludeFromContext: boolean,
    onAccepted?: () => void,
    onHistory?: (messages: readonly unknown[]) => Promise<void>,
  ): Promise<BashResultView | undefined> {
    return this.logRequest("bash", false, (request) =>
      this.executeBashRequest(request, command, excludeFromContext, onAccepted, onHistory),
    );
  }

  private async executeBashRequest(
    request: RuntimeRequestLog,
    command: string,
    excludeFromContext: boolean,
    onAccepted?: () => void,
    onHistory?: (messages: readonly unknown[]) => Promise<void>,
  ): Promise<BashResultView | undefined> {
    return this.withForegroundOperation("direct shell", async (client, assertCurrent) => {
      this.requestLog = request;
      validateShellCommand(command);
      if (this.state.busy || this.state.queue?.steering.length || this.state.queue?.followUp.length)
        throw new Error("Direct shell requires an idle session with no queued work.");
      const folder = this.resource
        ? vscode.workspace.getWorkspaceFolder(this.resource)
        : vscode.workspace.workspaceFolders?.[0];
      if (!folder || folder.uri.scheme !== "file") throw new Error("Direct shell requires a file-backed workspace.");
      const cwd = await realpath(this.currentCwd);
      if ((await realpath(folder.uri.fsPath)) !== cwd)
        throw new Error("Direct shell workspace differs from Pi's working directory.");
      // The shared owner verifies existing headers and the canonical launch binding for unsaved sessions.
      await assertCurrent();
      const commands = await client.getCommands();
      const readOnlyPath = path.join(this.context.extensionUri.fsPath, "resources", "pi-read-only-gate.ts");
      const hasPolicy = async (name: string, sourcePath: string, descriptions: readonly string[]): Promise<boolean> => {
        const matches = commands.filter((value) => isRecord(value) && value.name === name);
        const value = matches[0];
        if (
          matches.length !== 1 ||
          !isRecord(value) ||
          value.source !== "extension" ||
          typeof value.description !== "string" ||
          !descriptions.includes(value.description) ||
          !isRecord(value.sourceInfo) ||
          typeof value.sourceInfo.path !== "string"
        )
          return false;
        try {
          return (await realpath(value.sourceInfo.path)) === (await realpath(sourcePath));
        } catch {
          return false;
        }
      };
      if (
        !(await hasPolicy("vscode-pi-read-only-ready", readOnlyPath, [
          "VS Code read-only direct-shell policy v1; Pi 1.3.0",
          "VS Code read-only direct-shell policy v1; Pi 1.5.2",
          "VS Code read-only direct-shell policy v1; Pi 1.10.0",
        ]))
      )
        throw new Error(
          "Direct shell is unavailable: verified Pi 1.3.0, 1.5.2, or 1.10.0 read-only policy is required. No command ran.",
        );
      if (!this.state.sessionId || this.state.sessionId.length > 200 || cwd.length > 8_192)
        throw new Error("Direct shell requires a bounded verified session and working-directory identity.");
      await assertCurrent();
      const shell = {
        id: randomUUID(),
        client,
        sessionId: this.state.sessionId,
        sessionFile: this.state.sessionFile,
        cwd,
        workspacePath: folder.uri.fsPath,
        assertCurrent,
        cancelled: false,
        execution: undefined as Promise<BashResultView> | undefined,
        stopping: undefined as Promise<void> | undefined,
      };
      this.shellActive = shell;
      // The shared owner projects busy while its state stays idle for assertCurrent.
      this.updateState({ queueable: false });
      let result: BashResultView = { output: "", cancelled: false, truncated: false };
      let submitted = false;
      try {
        await this.assertShellOrigin(shell);
        submitted = true;
        request.submitted = true;
        request.generation = this.generation;
        this.eventEmitter.fire({
          type: "shell_execution",
          id: shell.id,
          command,
          excludeFromContext,
          result,
          state: "running",
        });
        shell.execution = client.bash(command, excludeFromContext, (update) => {
          if (
            this.shellActive !== shell ||
            this.client !== client ||
            this.state.sessionId !== shell.sessionId ||
            this.state.sessionFile !== shell.sessionFile
          )
            return;
          result = update;
          this.eventEmitter.fire({
            type: "shell_execution",
            id: shell.id,
            command,
            excludeFromContext,
            result,
            state: "running",
          });
        });
        onAccepted?.();
        try {
          result = await withDeadline(
            shell.execution,
            shellExecutionDeadlineMs,
            "Direct shell reached its execution deadline.",
          );
        } catch (error) {
          await this.stopShell(shell);
          throw error;
        }
        if (shell.stopping) await shell.stopping;
        if (!shell.cancelled) await this.assertShellOrigin(shell);
        const finalState = await client.getState();
        if (finalState.sessionId !== shell.sessionId || stringField(finalState, "sessionFile") !== shell.sessionFile)
          throw new Error("Pi session changed while shell was running; output belongs to the original session.");
        this.eventEmitter.fire({
          type: "shell_execution",
          id: shell.id,
          command,
          excludeFromContext,
          result,
          state: "finished",
        });
        if (onHistory) {
          const history = await client.getMessages();
          await shell.assertCurrent();
          await onHistory(history);
        }
        await this.refreshStateAfterCommand(false, "Direct shell");
        return result;
      } catch (error) {
        if (submitted) {
          try {
            if (this.client === client) await this.stopClient();
            else await this.stopDetachedClient(client);
          } catch (cleanupError) {
            this.markClientCleanupUnverified(client);
            this.emitWarning(
              {
                type: "runtime_warning",
                warningCode: "cleanup-unverified",
                message: `Shell cleanup failed after an uncertain execution. ${formatError(cleanupError)}`,
              },
              this.clientGenerations.get(client),
            );
          } finally {
            if (!this.client) this.updateState({ connected: false, busy: false, queueable: false });
          }
          if (
            this.shellActive === shell &&
            (!this.client || this.client === client) &&
            this.state.sessionId === shell.sessionId &&
            this.state.sessionFile === shell.sessionFile
          )
            this.eventEmitter.fire({
              type: "shell_execution",
              id: shell.id,
              command,
              excludeFromContext,
              result,
              state: "uncertain",
            });
          throw new Error(
            `Direct shell did not complete reliably. Do not repeat it automatically. Inspect processes, Source Control, and external effects. ${formatError(error)}`,
          );
        }
        throw error;
      } finally {
        if (this.shellActive === shell) {
          this.shellActive = undefined;
          if (!this.client || this.client === client) this.updateState({ busy: false, queueable: false });
        }
      }
    });
  }

  private async assertShellOrigin(shell: NonNullable<PiRuntimeManager["shellActive"]>): Promise<void> {
    await shell.assertCurrent();
    if (
      !vscode.workspace.isTrusted ||
      this.shellActive !== shell ||
      shell.cancelled ||
      this.client !== shell.client ||
      !shell.client.isRunning ||
      this.state.sessionId !== shell.sessionId ||
      this.state.sessionFile !== shell.sessionFile ||
      (await realpath(this.currentCwd)) !== shell.cwd ||
      (await realpath(shell.workspacePath)) !== shell.cwd
    )
      throw new Error("Direct shell origin is stale or belongs to another workspace/session.");
    // Repeat synchronous identity checks after the asynchronous canonical checks.
    if (
      !vscode.workspace.isTrusted ||
      this.shellActive !== shell ||
      shell.cancelled ||
      this.client !== shell.client ||
      this.state.sessionId !== shell.sessionId ||
      this.state.sessionFile !== shell.sessionFile
    )
      throw new Error("Direct shell origin changed during validation.");
  }

  private async stopShell(shell: NonNullable<PiRuntimeManager["shellActive"]>): Promise<void> {
    shell.cancelled = true;
    if (!shell.execution) return;
    if (shell.stopping) return shell.stopping;
    shell.stopping = (async () => {
      try {
        await withDeadline(shell.client.abortBash(), shellAbortDeadlineMs, "Shell abort was not acknowledged.");
        await withDeadline(shell.execution!, shellAbortDeadlineMs, "Shell did not settle after abort.");
        this.markClientCleanupUnverified(shell.client);
        this.emitWarning(
          {
            type: "runtime_warning",
            warningCode: "cleanup-unverified",
            message:
              "The shell acknowledged cancellation and returned a final result. Escaped descendants may remain; Windows descendant cleanup is unverified. Inspect processes and effects before conflicting work.",
          },
          this.clientGenerations.get(shell.client),
        );
      } catch (error) {
        this.markClientCleanupUnverified(shell.client);
        if (this.client === shell.client) await this.stopClient();
        else await this.stopDetachedClient(shell.client);
        this.emitWarning(
          {
            type: "runtime_warning",
            warningCode: "cleanup-unverified",
            message: `Direct shell disconnected without verified settlement. Escaped or Windows descendants may remain. ${formatError(error)}`,
          },
          this.clientGenerations.get(shell.client),
        );
        throw error;
      }
    })();
    return shell.stopping;
  }

  public async queueInstruction(
    kind: "steer" | "followUp",
    text: string,
    options: QueueInstructionOptions = {},
  ): Promise<void> {
    if (!this.state.busy || !this.state.queueable || this.queueStopping || text.trimStart().startsWith("/"))
      throw new Error(
        "Only an active ordinary composer request accepts queued instructions that are not slash commands.",
      );
    const release = this.queueGate.acquire();
    if (this.requestLog) this.requestLog.sideEffects = true;
    try {
      if (options.resource) await this.assertResourceMatchesActiveWorkspace(options.resource);
      const queue = this.state.queue ?? { steering: [], followUp: [] };
      const queueKind = kind === "steer" ? "steering" : "followUp";
      parseRpcQueue({
        steering: queueKind === "steering" ? [...queue.steering, text] : queue.steering,
        followUp: queueKind === "followUp" ? [...queue.followUp, text] : queue.followUp,
      });
      this.seedTrackedQueue(queue);
      const recoveryBytes = options.recoveryBytes ?? 0;
      const pendingRecoveryBytes = [
        ...this.trackedQueue.steering,
        ...this.trackedQueue.followUp,
        ...this.awaitingQueueStarts,
      ].reduce((total, record) => total + record.recoveryBytes, 0);
      const recoveredBytes = [...this.recoveredAttachmentHandles.values()].reduce(
        (total, handle) => total + handle.bytes,
        0,
      );
      if (
        !Number.isSafeInteger(recoveryBytes) ||
        recoveryBytes < 0 ||
        recoveredBytes + pendingRecoveryBytes + recoveryBytes > maxQueueRecoveryBytes
      ) {
        throw new Error("Queued attachment snapshots exceed the 30 MiB in-memory recovery limit.");
      }
      const id = options.instructionId ?? randomUUID();
      if (!id || id.length > 200 || this.hasQueueInstruction(id))
        throw new Error("Queued instruction identity is invalid or already active.");
      const record: TrackedQueueInstruction = {
        id,
        kind: queueKind,
        message: text,
        recoveryText: options.recoveryText ?? text,
        restoreAttachments: options.restoreAttachments,
        hasAttachments: Boolean(options.hasAttachments),
        recoveryBytes,
      };
      this.trackedQueue[queueKind].push(record);
      const client = this.requireClient();
      const revision = this.queueRevision;
      this.pendingInstruction = {
        record,
        minimumOccurrences: queue[queueKind].filter((item) => item === text).length,
        observed: false,
        delivered: false,
      };
      try {
        await client[kind](text, options.images);
        if (
          !this.state.busy ||
          !this.state.queueable ||
          this.queueRevision === revision ||
          (!this.pendingInstruction.observed && !this.pendingInstruction.delivered)
        )
          throw new Error(
            "Pi settled during acceptance or did not report the queued instruction; delivery is uncertain.",
          );
      } catch (error) {
        const delivered = this.pendingInstruction?.record.id === record.id && this.pendingInstruction.delivered;
        // process_exit owns recovery, including an unacknowledged submission.
        await client.stop();
        if (delivered) {
          this.emitWarning({
            type: "runtime_warning",
            warningCode: "queue-delivered",
            message: `Pi delivered the queued instruction but its acknowledgement failed. Pi disconnected without replay. ${formatError(error)}`,
          });
          return;
        }
        throw new Error(
          `Queue acceptance is uncertain or unsupported. Pi disconnected; do not blindly resend. ${formatError(error)}`,
        );
      }
    } finally {
      this.pendingInstruction = undefined;
      release();
    }
  }

  public async clearInstructions(): Promise<void> {
    if (!this.state.queueable) throw new Error("This request does not own a composer queue.");
    const release = this.queueGate.acquire();
    this.queueStopping = true;
    try {
      const client = this.requireClient();
      try {
        const cleared = await client.clearQueue();
        this.completeQueueClear(cleared);
      } catch (error) {
        await client.stop();
        throw new Error(`Queue clearing unsupported/uncertain; disconnected without replay. ${formatError(error)}`);
      }
    } finally {
      release();
      this.queueStopping = false;
    }
  }

  private completeQueueClear(cleared: PiRpcQueue): void {
    if (this.awaitingQueueStarts.length)
      throw new Error("A queued instruction left the pending queue without a delivery event.");
    this.recoverQueue(this.takeClearedInstructions(cleared), false);
    this.updateState({ queue: { steering: [], followUp: [] }, pendingQueue: emptyPendingQueue() });
  }

  public restoreRecoveredDraftAttachments(id: string): void {
    const draft = this.state.recoveredDrafts?.find((candidate) => candidate.id === id);
    if (!draft) throw new Error("This recovered queue draft is no longer available.");
    const handle = this.recoveredAttachmentHandles.get(id);
    if (!handle) return;
    handle.restore();
    this.recoveredAttachmentHandles.delete(id);
    this.updateState({
      recoveredDrafts: this.state.recoveredDrafts?.map((candidate) =>
        candidate.id === id ? { ...candidate, hasAttachments: false } : candidate,
      ),
    });
  }

  private recoverQueue(records: readonly TrackedQueueInstruction[], uncertain: boolean): void {
    const existing = this.state.recoveredDrafts ?? [];
    const additions = records.map((record) => {
      const id = randomUUID();
      if (record.restoreAttachments)
        this.recoveredAttachmentHandles.set(id, { restore: record.restoreAttachments, bytes: record.recoveryBytes });
      return { id, text: record.recoveryText, uncertain, ...(record.hasAttachments ? { hasAttachments: true } : {}) };
    });
    const candidates = [...existing, ...additions];
    const retainedReversed: typeof candidates = [];
    let retainedBytes = 0;
    for (let index = candidates.length - 1; index >= 0 && retainedReversed.length < 20; index -= 1) {
      const candidate = candidates[index]!;
      const bytes = this.recoveredAttachmentHandles.get(candidate.id)?.bytes ?? 0;
      if (retainedBytes + bytes > maxQueueRecoveryBytes) continue;
      retainedBytes += bytes;
      retainedReversed.push(candidate);
    }
    const recoveredDrafts = retainedReversed.reverse();
    const retained = new Set(recoveredDrafts.map((draft) => draft.id));
    for (const id of this.recoveredAttachmentHandles.keys())
      if (!retained.has(id)) this.recoveredAttachmentHandles.delete(id);
    this.updateState({ recoveredDrafts });
  }

  public async abort(): Promise<void> {
    if (this.requestLog) this.requestLog.cancelled = true;
    if (this.shellActive) return this.stopShell(this.shellActive);
    const client = this.client;
    if (!client) return;
    try {
      this.extensionDialogs.cancelPending();
    } catch (error) {
      await client.stop();
      throw new Error(`Pi disconnected after a dialog cancellation write failed. ${formatError(error)}`);
    }
    if (this.queueGate.isPending) {
      await client.stop();
      throw new Error(
        "Pi disconnected during an ambiguous queue operation. Check recovered drafts; no automatic replay.",
      );
    }
    this.queueStopping = true;
    const release = this.queueGate.acquire();
    try {
      const cleared = await client.clearQueue();
      this.completeQueueClear(cleared);
      await client.abort();
    } catch (error) {
      await client.stop();
      throw new Error(
        `Could not guarantee clear-queue before abort. Pi disconnected; pending delivery is uncertain. ${formatError(error)}`,
      );
    } finally {
      release();
      this.queueStopping = false;
    }
  }

  public async newSession(): Promise<void> {
    return this.owned(async () => {
      await this.ensureStarted(this.resource);
      if (this.state.busy) throw new Error("Stop or wait for Pi before starting a session.");
      if (this.hasPendingExtensionDialogs) throw new Error("Finish or cancel the Pi extension dialog first.");
      this.invalidateExtensionDialogs();
      this.control.invalidate();
      this.resetExtensionUi();
      const result = await this.requireClient().newSession();
      if (isRecord(result) && result.cancelled) throw new Error("Pi cancelled the session switch.");
      this.resetQueueTracking();
      this.updateState({ queue: { steering: [], followUp: [] }, pendingQueue: emptyPendingQueue(), queueable: false });
      await this.refreshState(true);
    });
  }

  public async deleteSession(): Promise<void> {
    await this.deleteSessionFile(true);
  }

  public async deleteSessionPermanently(
    sessionFile: string,
    operationId: OperationId = this.logger.operation(),
  ): Promise<void> {
    return this.logDeletion(operationId, () =>
      this.owned(async () => {
        if (this.state.busy) throw new Error("Cancel or wait for the active request before deleting the conversation.");
        await assertSessionWorkspace(sessionFile, this.currentCwd);
        if (this.state.sessionFile !== sessionFile) {
          await this.deleteReservedSessionFile(sessionFile, false);
          this.logger.record("info", "deletion", { operationId, generation: this.generation, result: "deleted" });
          return;
        }
        if (this.state.connected) await this.stopClient(operationId);
        try {
          await this.deleteReservedSessionFile(sessionFile, false);
        } catch (error) {
          await this.recoverStartup(operationId).catch(() => undefined);
          throw error;
        }
        this.logger.record("info", "deletion", { operationId, generation: this.generation, result: "deleted" });
        await this.finishDeletedSession(operationId);
      }),
    );
  }

  private async deleteSessionFile(useTrash: boolean): Promise<void> {
    const operationId = this.logger.operation();
    return this.logDeletion(operationId, () =>
      this.owned(async () => {
        await this.ensureStarted(this.resource, operationId);
        if (this.state.busy) throw new Error("Cancel or wait for the active request before deleting the conversation.");
        const sessionFile = this.state.sessionFile;
        await this.stopClient(operationId);
        if (sessionFile) {
          this.logger.record("info", "trash", { operationId, generation: this.generation, result: "started" });
          try {
            await this.deleteReservedSessionFile(sessionFile, useTrash);
          } catch (error) {
            const unsupported = useTrash && isTrashUnavailableError(error);
            this.logger.record(unsupported ? "warn" : "error", "trash", {
              operationId,
              generation: this.generation,
              result: unsupported ? "unsupported" : "failed",
              category: unsupported ? "unsupported" : safeErrorCategory(error),
              errorCode: safeErrorCode(error),
            });
            const failure = unsupported
              ? new SessionTrashUnavailableError(sessionFile, { cause: error }, operationId)
              : error;
            await this.recoverStartup(operationId).catch(() => undefined);
            throw failure;
          }
          this.logger.record("info", "trash", { operationId, generation: this.generation, result: "completed" });
        }
        this.logger.record("info", "deletion", { operationId, generation: this.generation, result: "deleted" });
        await this.finishDeletedSession(operationId);
      }),
    );
  }

  private async deleteReservedSessionFile(sessionFile: string, useTrash: boolean): Promise<void> {
    const deletion = {};
    try {
      await this.options.sessionWriters?.reserve(deletion, sessionFile);
      if (this.disposed || !vscode.workspace.isTrusted) throw new Error("Pi session deletion is no longer available.");
      await vscode.workspace.fs.delete(vscode.Uri.file(sessionFile), { useTrash });
    } finally {
      this.options.sessionWriters?.release(deletion);
    }
  }

  private async logDeletion(operationId: OperationId, action: () => Promise<void>): Promise<void> {
    const started = Date.now();
    this.logger.record("info", "deletion", { operationId, generation: this.generation, result: "started" });
    try {
      await action();
    } catch (error) {
      if (!(error instanceof SessionTrashUnavailableError))
        this.logger.record("error", "deletion", {
          operationId,
          generation: this.generation,
          durationMs: Date.now() - started,
          result: "failed",
          category: safeErrorCategory(error),
          errorCode: safeErrorCode(error),
        });
      this.logger.record("info", "deletion", { operationId, generation: this.generation, result: "retained" });
      throw error;
    }
  }

  private async recoverStartup(operationId: OperationId): Promise<void> {
    const started = Date.now();
    try {
      await this.ensureStarted(this.resource, operationId);
      this.logger.record("info", "recovery-startup", {
        operationId,
        generation: this.generation,
        durationMs: Date.now() - started,
        result: "ready",
      });
    } catch (error) {
      this.logger.record("error", "recovery-startup", {
        operationId,
        generation: this.generation,
        durationMs: Date.now() - started,
        result: "failed",
        category: safeErrorCategory(error),
        errorCode: safeErrorCode(error),
      });
      throw error;
    }
  }

  private async finishDeletedSession(operationId: OperationId = this.logger.operation()): Promise<void> {
    const warnings: string[] = [];
    try {
      await this.rememberSession(undefined);
      this.logger.record("info", "storage-cleanup", { operationId, generation: this.generation, result: "completed" });
    } catch (error) {
      this.logger.record("warn", "storage-cleanup", {
        operationId,
        generation: this.generation,
        result: "failed",
        category: safeErrorCategory(error),
        errorCode: safeErrorCode(error),
      });
      warnings.push(`Session storage cleanup failed: ${formatError(error)}`);
    }
    this.recoveredAttachmentHandles.clear();
    this.resetQueueTracking();
    this.state = emptyState();
    this.stateEmitter.fire(this.state);
    try {
      await this.recoverStartup(operationId);
    } catch (error) {
      warnings.push(`A replacement Pi session could not start: ${formatError(error)}`);
    }
    if (warnings.length)
      this.emitWarning(
        {
          type: "runtime_warning",
          warningCode: "deleted-cleanup",
          message: `The conversation was deleted. ${warnings.join(" ")}`,
        },
        this.generation,
        operationId,
      );
  }

  public async setSessionName(name: string): Promise<void> {
    if (this.shellActive) throw new Error("Wait for direct shell before renaming the session.");
    await this.ensureStarted(this.resource);
    await this.requireClient().setSessionName(name);
    await this.refreshState(false);
  }

  public async switchSession(sessionPath: string, expectedSessionId?: string): Promise<void> {
    return this.withForegroundOperation("switching session", async (client, assertCurrent) => {
      const cwd = this.currentCwd;
      const resource = this.resource;
      const generation = this.generation;
      const origin = JSON.stringify([this.state.sessionFile, this.state.sessionId]);
      const policy = () =>
        JSON.stringify({
          ...readPiInvocationSettings(this.resource),
          approveProjectResources: piConfiguration().get<boolean>("approveProjectResources", false),
        });
      const launchPolicy = policy();
      const root = await realpath(cwd);
      const target = await readSessionSwitchTarget(sessionPath, root);
      if (expectedSessionId !== undefined && target.sessionId !== expectedSessionId)
        throw new Error("The destination session no longer matches the selected session.");
      const assertSwitchOrigin = (checkSession = false) => {
        this.control.assertSidebarOwnership();
        const folder =
          (resource ? vscode.workspace.getWorkspaceFolder(resource) : undefined) ??
          vscode.workspace.workspaceFolders?.[0];
        if (
          this.disposed ||
          !vscode.workspace.isTrusted ||
          !folder ||
          folder.uri.scheme !== "file" ||
          client !== this.client ||
          !client.isRunning ||
          this.state.busy ||
          this.hasPendingQueueWork ||
          this.hasPendingExtensionDialogs ||
          generation !== this.generation ||
          resource !== this.resource ||
          (checkSession && origin !== JSON.stringify([this.state.sessionFile, this.state.sessionId])) ||
          cwd !== this.currentCwd ||
          launchPolicy !== policy()
        )
          throw new Error("Pi session switch origin changed. Inspect the current session before trying again.");
      };
      await assertCurrent();
      // Validate again after asynchronous origin checks; a picker destination can be removed or replaced.
      const currentTarget = await readSessionSwitchTarget(sessionPath, root);
      if (JSON.stringify(currentTarget) !== JSON.stringify(target))
        throw new Error("The destination session changed before switching.");
      if ((await realpath(cwd)) !== root) throw new Error("Pi workspace changed before switching session.");
      assertSwitchOrigin(true);
      this.refreshRevision += 1;
      await this.options.sessionWriters?.reserve(client, target.sessionFile);
      let cancelled = false;
      try {
        assertSwitchOrigin(true);
        this.control.invalidate();
        // Pi can emit new extension UI during switch_session, so retain the existing pre-dispatch reset.
        this.resetExtensionUi();
        assertSwitchOrigin(true);
        const result = await client.switchSession(target.sessionFile);
        cancelled = isRecord(result) && result.cancelled === true;
        if (cancelled) {
          cancelled = false;
          assertSwitchOrigin(true);
          await this.options.sessionWriters?.cancelReservation(client, target.sessionFile);
          assertSwitchOrigin(true);
          cancelled = true;
          throw new Error("Pi cancelled the session switch.");
        }
        assertSwitchOrigin();
        await this.refreshState(true, true, target);
        if ((await realpath(cwd)) !== root) throw new Error("Pi workspace changed during session switch.");
        assertSwitchOrigin();
        if (this.state.sessionFile !== target.sessionFile || this.state.sessionId !== target.sessionId)
          throw new Error("Pi could not verify the destination session as active.");
        this.resetQueueTracking();
        this.updateState({
          queue: { steering: [], followUp: [] },
          pendingQueue: emptyPendingQueue(),
          queueable: false,
        });
      } catch (error) {
        if (cancelled) throw error;
        // A lost RPC response can also hide a completed switch. Never retain a usable, stale session.
        if (this.client === client) {
          try {
            await this.stopClient();
          } finally {
            if (!this.client) this.updateState({ connected: false, busy: false, queueable: false });
          }
        } else {
          await this.stopDetachedClient(client);
        }
        throw new Error(
          "Pi may have switched sessions, but verification failed. Pi disconnected; inspect the session before reconnecting. Do not repeat the switch automatically.",
          { cause: error },
        );
      }
    });
  }

  public async compact(customInstructions?: string, onAccepted?: () => void): Promise<void> {
    return this.owned(async () => {
      if (this.state.busy) throw new Error("Wait for Pi before compacting the session.");
      await this.ensureStarted(this.resource);
      this.updateState({ busy: true });
      try {
        await this.requireClient().compact(customInstructions);
        onAccepted?.();
        await this.refreshStateAfterCommand(false, "Compaction");
      } finally {
        // Compaction statistics do not prove the provider's remaining context usage.
        this.updateState({ busy: false, stats: undefined });
      }
    });
  }

  public async setModel(provider: string, modelId: string): Promise<void> {
    return this.owned(async () => {
      if (this.state.busy) throw new Error("Wait for Pi before changing the model.");
      await this.ensureStarted(this.resource);
      await this.requireClient().setModel(provider, modelId);
      await this.refreshState(true);
    });
  }

  public async setThinkingLevel(level: string): Promise<void> {
    return this.owned(async () => {
      if (this.state.busy) throw new Error("Wait for Pi before changing thinking level.");
      await this.ensureStarted(this.resource);
      await this.requireClient().setThinkingLevel(level);
      await this.refreshState(false);
    });
  }

  /** Public setters apply now AND request GLOBAL persistence. RPC does not verify durability. */
  public async setNativeRuntimeControl(
    key: "steeringMode" | "followUpMode" | "compaction.enabled" | "retry.enabled",
    value: "all" | "one-at-a-time" | boolean,
  ): Promise<void> {
    await this.configureNativeRuntimeControl(async () => ({ key, value }));
  }

  /** Keep selection/approval and mutation bound to the same foreground generation. */
  public async configureNativeRuntimeControl(
    select: (assertCurrent: () => Promise<void>) => Promise<
      | {
          key: "steeringMode" | "followUpMode" | "compaction.enabled" | "retry.enabled";
          value: "all" | "one-at-a-time" | boolean;
        }
      | undefined
    >,
  ): Promise<boolean> {
    const expectedClient = this.client;
    if (!this.state.connected || !expectedClient?.isRunning)
      throw new Error("Start Pi explicitly before opening native runtime controls.");
    return this.withForegroundOperation("changing native Pi runtime controls", async (client, assertCurrent) => {
      if (client !== expectedClient) throw new Error("Native runtime control origin changed.");
      const selection = await select(assertCurrent);
      if (!selection) return false;
      await assertCurrent();
      const { key, value } = selection;
      if (key === "steeringMode" || key === "followUpMode") {
        if (value !== "all" && value !== "one-at-a-time") throw new Error("Invalid queue mode.");
        if (key === "steeringMode") await client.setSteeringMode(value);
        else await client.setFollowUpMode(value);
      } else {
        if (typeof value !== "boolean") throw new Error("Invalid runtime control value.");
        if (key === "compaction.enabled") await client.setAutoCompaction(value);
        else if (key === "retry.enabled") await client.setAutoRetry(value);
        else throw new Error("Unsupported runtime control.");
      }
      try {
        await assertCurrent();
        await this.refreshStateAfterCommand(false, "Native runtime control (global save requested, not verified)");
      } catch {
        throw new NativeRuntimeControlAppliedError();
      }
      return true;
    });
  }

  public async getMessages(): Promise<unknown[]> {
    await this.ensureStarted(this.resource);
    if (this.state.busy || this.promptActive || this.shellActive)
      throw new Error("Wait for Pi execution before reading history.");
    const client = this.requireClient();
    const sessionId = this.state.sessionId;
    const sessionFile = this.state.sessionFile;
    const messages = await client.getMessages();
    if (
      client !== this.client ||
      !client.isRunning ||
      sessionId !== this.state.sessionId ||
      sessionFile !== this.state.sessionFile ||
      this.state.busy ||
      this.promptActive ||
      this.shellActive
    )
      throw new Error("Pi history belongs to an expired client or session, or active execution.");
    return messages;
  }

  public get hasPendingExtensionDialogs(): boolean {
    return this.extensionDialogs.hasPending;
  }

  public invalidateExtensionDialogs(): void {
    this.dialogGeneration++;
    this.extensionDialogs.invalidate();
  }

  public claimExtensionUiRequest(event: PiRpcEvent): ExtensionDialogRequest | undefined {
    const request = this.dialogOrigins.get(event);
    this.dialogOrigins.delete(event);
    return request?.isActive ? request : undefined;
  }

  public withWorkspaceOperation<T>(
    label: string,
    action: (assertCurrent: () => Promise<void>) => Promise<T>,
  ): Promise<T> {
    return this.control.withWorkspaceOperation(label, action);
  }

  public withForegroundOperation<T>(
    label: string,
    action: (client: PiRpcClient, assertCurrent: () => Promise<void>) => Promise<T>,
  ): Promise<T> {
    return this.control.withForegroundOperation(label, action);
  }

  public reloadResources(): Promise<boolean> {
    return this.control.reloadResources();
  }
  public async restartSessionProcess(): Promise<boolean> {
    if (this.isAdditionalSession)
      throw new Error(
        this.options.editorSession
          ? "Close this editor session and open a new one to restart Pi."
          : "Restart Pi is managed in the primary Pi sidebar session. Close this session and open a new one.",
      );
    const operationId = this.logger.operation();
    const started = Date.now();
    this.logger.record("info", "restart", { operationId, generation: this.generation, result: "started" });
    try {
      const applied = await this.control.restartSessionProcess();
      this.logger.record("info", "restart", {
        operationId,
        generation: this.generation,
        durationMs: Date.now() - started,
        result: applied ? "completed" : "cancelled",
      });
      return applied;
    } catch (error) {
      this.logger.record("error", "restart", {
        operationId,
        generation: this.generation,
        durationMs: Date.now() - started,
        result: "failed",
        category: safeErrorCategory(error),
        errorCode: safeErrorCode(error),
      });
      throw error;
    }
  }
  public chooseSessionBranch(select: Parameters<PiRuntimeControl["chooseSessionBranch"]>[0]) {
    return this.control.chooseSessionBranch(select);
  }
  public returnFromTerminal(): Promise<boolean> {
    if (this.isAdditionalSession)
      return Promise.reject(new Error("Terminal ownership is managed in the primary Pi sidebar session."));
    return this.control.returnFromTerminal();
  }

  /** Read the active store and entry digest without acquiring a second foreground lock. */
  public getSessionTransferSnapshot(
    client: PiRpcClient,
    assertCurrent: () => Promise<void>,
    expectedLeafId?: string | null,
  ) {
    if (!this.ownership.isPending || client !== this.client)
      throw new Error("The session snapshot requires the held foreground operation.");
    return this.control.getSessionTransferSnapshot(client, assertCurrent, expectedLeafId);
  }

  /** Activate a validated retained import while the caller holds withForegroundOperation. Never retries. */
  public async activateImportedSession(client: PiRpcClient, target: string): Promise<void> {
    if (
      !this.ownership.isPending ||
      client !== this.client ||
      !client.isRunning ||
      this.state.busy ||
      !vscode.workspace.isTrusted
    )
      throw new Error("The session import no longer owns the current Pi client.");
    const cwd = this.currentCwd;
    const root = await realpath(cwd);
    await assertSessionWorkspace(target, root);
    if (
      (await realpath(target)) !== target ||
      (await realpath(cwd)) !== root ||
      client !== this.client ||
      !client.isRunning ||
      !vscode.workspace.isTrusted
    )
      throw new Error("The imported session or workspace changed before activation.");
    this.control.invalidate();
    this.resetExtensionUi();
    this.resetQueueTracking();
    try {
      const result = await client.switchSession(target);
      if (isRecord(result) && result.cancelled) throw new Error("Pi cancelled the import activation.");
      await this.refreshState(true, true);
      if (
        client !== this.client ||
        !client.isRunning ||
        this.state.sessionFile !== target ||
        !vscode.workspace.isTrusted ||
        (await realpath(cwd)) !== root
      )
        throw new Error("Pi could not verify the imported session as active.");
      this.eventEmitter.fire({ type: "session_imported", sessionFile: target, sessionId: this.state.sessionId });
    } catch (error) {
      if (client === this.client && client.isRunning)
        await this.refreshState(true).catch((recoveryError) => {
          this.logger.record("warn", "history-refresh", {
            generation: this.generation,
            result: "failed",
            category: safeErrorCategory(recoveryError),
            errorCode: safeErrorCode(recoveryError),
          });
        });
      throw error;
    }
  }

  public openInTerminal(expectedOrigin?: () => Promise<void>): Promise<void> {
    if (this.isAdditionalSession)
      return Promise.reject(new Error("Terminal handoff is available in the primary Pi sidebar session."));
    return this.control.openInTerminal(expectedOrigin);
  }

  /** Clear before replacing resources/session so only newly emitted Pi UI is retained. */
  public resetExtensionUi(): void {
    this.clearAnnotations();
    this.invalidateExtensionDialogs();
    this.eventEmitter.fire({ type: "extension_ui_reset" });
  }

  public dispose(): void {
    void this.shutdown().catch(() => {});
  }

  public get shutdownCompletion(): Promise<void> | undefined {
    return this.shutdownPromise;
  }

  public shutdown(): Promise<void> {
    if (!this.shutdownPromise) {
      this.shutdownPromise = Promise.resolve().then(() => this.finishShutdown());
      this.disposed = true;
      this.resetExtensionUi();
      this.annotations.dispose();
      this.annotationLaunch = undefined;
      this.bridge.dispose();
      this.eventEmitter.fire({ type: "runtime_shutdown" });
    }
    return this.shutdownPromise;
  }

  private async finishShutdown(): Promise<void> {
    try {
      await this.startPromise?.catch(() => {});
      const results = await Promise.allSettled([this.stopClient(), ...this.inFlightClientStops]);
      while (this.inFlightClientStops.size) {
        results.push(...(await Promise.allSettled([...this.inFlightClientStops])));
      }
      const failure = results.find((result) => result.status === "rejected");
      if (failure?.status === "rejected") throw failure.reason;
    } finally {
      this.control.dispose();
      if (!this.isAdditionalSession) this.context.environmentVariableCollection.clear();
      this.eventEmitter.dispose();
      this.stateEmitter.dispose();
    }
  }

  private restoreSession(): string | undefined {
    return (
      this.initialSession?.file ??
      (this.isAdditionalSession ? this.rememberedSession : this.context.workspaceState.get<string>(sessionPathKey))
    );
  }

  private async rememberSession(sessionFile: string | undefined): Promise<void> {
    if (this.isAdditionalSession) this.rememberedSession = sessionFile;
    else await this.context.workspaceState.update(sessionPathKey, sessionFile);
  }

  private async startClient(operationId: OperationId = this.logger.operation()): Promise<void> {
    const savedSession = this.restoreSession();
    const settings = readPiInvocationSettings(this.resource);
    const approveProjectResources = piConfiguration().get<boolean>("approveProjectResources", false);
    let root: string | undefined;
    try {
      root = this.editorWorkspace?.root ?? (await realpath(this.currentCwd));
      await this.createAndStartClient(savedSession, false, root, operationId);
      this.initialSession = undefined;
    } catch (error) {
      if (this.editorWorkspace) await this.assertEditorWorkspace();
      if (
        !savedSession ||
        this.initialSession ||
        error instanceof SessionInUseError ||
        this.disposed ||
        (settings.executablePath === "" && !(error instanceof MissingSessionFileError)) ||
        JSON.stringify(settings) !== JSON.stringify(readPiInvocationSettings(this.resource)) ||
        approveProjectResources !== piConfiguration().get<boolean>("approveProjectResources", false)
      ) {
        throw error;
      }
      const assertRecoveryCurrent = async (expectedSession: string | undefined) => {
        const currentRoot = await realpath(this.currentCwd);
        if (this.editorWorkspace) await this.assertEditorWorkspace();
        this.control.assertSidebarOwnership();
        if (
          this.disposed ||
          !vscode.workspace.isTrusted ||
          this.restoreSession() !== expectedSession ||
          JSON.stringify(settings) !== JSON.stringify(readPiInvocationSettings(this.resource)) ||
          approveProjectResources !== piConfiguration().get<boolean>("approveProjectResources", false) ||
          currentRoot !== root
        )
          throw new Error("Pi session recovery changed. Reconnect before trying again.");
        // Validate the selected runtime before changing the restore pointer or starting Pi.
        this.buildClientOptions(undefined, {});
      };
      if (error instanceof MissingSessionFileError) {
        await assertRecoveryCurrent(savedSession);
        // A file restored during startup must not be forgotten.
        await lstat(savedSession).then(
          () => {
            throw new Error("The Pi session file is available again. Reconnect to restore it.");
          },
          (failure: NodeJS.ErrnoException) => {
            if (failure.code !== "ENOENT") throw failure;
          },
        );
        await assertRecoveryCurrent(savedSession);
      }
      this.logger.record("warn", "restore-fallback", {
        operationId,
        generation: this.generation,
        result: "started",
        category: safeErrorCategory(error),
        errorCode: safeErrorCode(error),
      });
      try {
        await this.rememberSession(undefined);
        this.logger.record("info", "storage-cleanup", {
          operationId,
          generation: this.generation,
          result: "completed",
        });
      } catch (storageError) {
        this.logger.record("warn", "storage-cleanup", {
          operationId,
          generation: this.generation,
          result: "failed",
          category: safeErrorCategory(storageError),
          errorCode: safeErrorCode(storageError),
        });
        throw storageError;
      }
      try {
        if (error instanceof MissingSessionFileError) await assertRecoveryCurrent(undefined);
        await this.createAndStartClient(undefined, false, root, operationId);
        this.logger.record("info", "restore-fallback", { operationId, generation: this.generation, result: "ready" });
      } catch (recoveryError) {
        this.logger.record("error", "restore-fallback", {
          operationId,
          generation: this.generation,
          result: "failed",
          category: safeErrorCategory(recoveryError),
          errorCode: safeErrorCode(recoveryError),
        });
        throw recoveryError;
      }
      this.emitWarning(
        {
          type: "runtime_warning",
          warningCode: "session-replaced",
          message: "The previous Pi session could not be restored, so a new session was started.",
        },
        this.generation,
        operationId,
      );
    }
  }

  private async createAndStartClient(
    sessionPath: string | undefined,
    allowUnsaved = false,
    expectedRoot?: string,
    operationId: OperationId = this.logger.operation(),
  ): Promise<void> {
    const generation = Math.max(this.nextClientGeneration, nextRuntimeGeneration) + 1;
    this.nextClientGeneration = nextRuntimeGeneration = generation;
    const started = Date.now();
    this.logger.record("info", "startup", { operationId, generation, result: "started" });
    try {
      await this.startClientGeneration(sessionPath, allowUnsaved, expectedRoot, operationId, generation);
      this.logger.record("info", "startup", {
        operationId,
        generation,
        durationMs: Date.now() - started,
        result: "ready",
      });
    } catch (error) {
      this.logger.record("error", "startup", {
        operationId,
        generation,
        durationMs: Date.now() - started,
        result: "failed",
        category: safeErrorCategory(error),
        errorCode: safeErrorCode(error),
      });
      this.logger.endGeneration(generation);
      throw error;
    }
  }

  private async startClientGeneration(
    sessionPath: string | undefined,
    allowUnsaved: boolean,
    expectedRoot: string | undefined,
    operationId: OperationId,
    generation: number,
  ): Promise<void> {
    if (this.disposed) throw new Error("Pi startup was disposed.");
    if (this.editorWorkspace) await this.assertEditorWorkspace();
    const launch = JSON.stringify(this.buildClientOptions(sessionPath, {}));
    const root = this.editorWorkspace?.root ?? expectedRoot ?? (await realpath(this.currentCwd));
    if ((await realpath(this.currentCwd)) !== root) throw new Error("Pi workspace changed during startup.");
    const initialTarget =
      this.initialSession && sessionPath === this.initialSession.file
        ? await readSessionSwitchTarget(sessionPath, root)
        : undefined;
    if (
      initialTarget &&
      this.initialSession?.sessionId !== undefined &&
      initialTarget.sessionId !== this.initialSession.sessionId
    )
      throw new Error("The destination session no longer matches the selected session.");
    if (sessionPath && !initialTarget) {
      if (allowUnsaved) await assertAssignedSessionWorkspace(sessionPath, this.currentCwd);
      else await assertSessionWorkspace(sessionPath, this.currentCwd);
    }
    const bridgeEnvironment = await this.bridgeEnvironment();
    if ((await realpath(this.currentCwd)) !== root) throw new Error("Pi workspace changed during startup.");
    if (this.disposed) throw new Error("Pi startup was disposed.");
    if (!vscode.workspace.isTrusted) throw new Error("Pi startup requires a trusted workspace.");
    if (JSON.stringify(this.buildClientOptions(sessionPath, {})) !== launch)
      throw new Error("Pi launch settings changed during startup.");
    const credential = randomBytes(32).toString("hex");
    const baseOptions = this.buildClientOptions(initialTarget?.sessionFile ?? sessionPath, bridgeEnvironment);
    const options = {
      ...baseOptions,
      cwd: root,
      env: {
        ...baseOptions.env,
        [vscodeAnnotationTokenEnvironmentKey]: this.isAdditionalSession ? undefined : credential,
      },
    };
    const runtime = this;
    const client = createPiRpcClient(options, {
      logger: this.logger,
      generation,
      get operationId() {
        return runtime.generation === generation ? runtime.requestLog?.operationId : undefined;
      },
    });
    this.clientGenerations.set(client, generation);
    this.clientRoots.set(client, options.cwd);
    this.invalidateExtensionDialogs();
    this.clientSubscription?.dispose();
    const subscription = client.onEvent((event) => {
      if (this.client !== client) return;
      this.handleEvent(event);
    });
    this.clientSubscription = subscription;
    this.client = client;
    this.annotationLaunch = this.isAdditionalSession ? undefined : { client, credential, cwd: root };
    this.resetExtensionUi();
    this.control.clientStarted();
    try {
      if (this.disposed || this.client !== client) throw new Error("Pi startup was disposed or replaced.");
      if (sessionPath) await this.options.sessionWriters?.reserve(client, initialTarget?.sessionFile ?? sessionPath);
      if (this.editorWorkspace) await this.assertEditorWorkspace();
      if (initialTarget && sessionPath) {
        if ((await realpath(this.currentCwd)) !== root) throw new Error("Pi workspace changed during startup.");
        const currentTarget = await readSessionSwitchTarget(sessionPath, root);
        if (JSON.stringify(currentTarget) !== JSON.stringify(initialTarget))
          throw new Error("The destination session changed before startup.");
        this.assertEditorWorkspaceMembership();
        if (!vscode.workspace.isTrusted) throw new Error("Pi startup requires a trusted workspace.");
        if (JSON.stringify(this.buildClientOptions(sessionPath, {})) !== launch)
          throw new Error("Pi launch settings changed during startup.");
      }
      if (this.disposed || this.client !== client) throw new Error("Pi startup was disposed or replaced.");
      if (this.isAdditionalSession) this.control.assertSidebarOwnership();
      await client.start();
      if (this.disposed || this.client !== client) throw new Error("Pi startup was disposed or replaced.");
      await this.refreshState(true, false, initialTarget);
    } catch (error) {
      subscription.dispose();
      if (this.client === client) {
        this.invalidateExtensionDialogs();
        this.clientSubscription = undefined;
        this.client = undefined;
        this.annotationLaunch = undefined;
        this.resetExtensionUi();
      }
      await this.stopDetachedClient(client, operationId);
      throw error;
    }
  }

  private buildClientOptions(
    sessionPath: string | undefined,
    bridgeEnvironment: NodeJS.ProcessEnv,
  ): PiRpcClientOptions {
    const invocation = readPiInvocationOptions(this.resource);
    const configuration = piConfiguration();
    return {
      ...invocation,
      extensions: [
        this.bridgeExtensionPath,
        path.join(this.context.extensionUri.fsPath, "resources", "pi-read-only-gate.ts"),
        path.join(this.context.extensionUri.fsPath, "resources", "pi-control.ts"),
      ],
      sessionPath,
      approveProjectResources: configuration.get<boolean>("approveProjectResources", false),
      env: {
        ...invocation.env,
        ...bridgeEnvironment,
        [vscodeAnnotationTokenEnvironmentKey]: undefined,
      },
    };
  }

  private async refreshStateAfterCommand(includeCatalogs: boolean, command: string): Promise<void> {
    try {
      await this.refreshState(includeCatalogs);
    } catch (error) {
      this.emitWarning({
        type: "runtime_warning",
        warningCode: "state-refresh",
        message: `${command} completed, but runtime state refresh failed. Reconnect to refresh state. Do not repeat the command. ${formatError(error)}`,
      });
    }
  }

  private async refreshState(
    includeCatalogs: boolean,
    strict = false,
    expectedSession?: { readonly sessionFile: string; readonly sessionId: string },
  ): Promise<void> {
    const client = this.requireClient();
    const revision = ++this.refreshRevision;
    const [rpcState, stats, models, thinkingLevels, commands] = await Promise.all([
      client.getState(),
      client.getSessionStats().catch(() => undefined),
      includeCatalogs
        ? strict
          ? client.getAvailableModels()
          : client.getAvailableModels().catch(() => [])
        : Promise.resolve(this.state.availableModels),
      includeCatalogs
        ? strict
          ? client.getAvailableThinkingLevels()
          : client.getAvailableThinkingLevels().catch(() => [])
        : Promise.resolve(this.state.availableThinkingLevels),
      includeCatalogs
        ? strict
          ? client.getCommands()
          : client.getCommands().catch(() => [])
        : Promise.resolve(this.state.commands),
    ]);
    const assertRefreshCurrent = () => {
      const current = !this.disposed && revision === this.refreshRevision && this.client === client;
      if (!current && expectedSession) throw new Error("Pi session-switch state refresh expired.");
      return current;
    };
    if (!assertRefreshCurrent()) return;
    const sessionFile = stringField(rpcState, "sessionFile");
    if (
      expectedSession &&
      (sessionFile !== expectedSession.sessionFile ||
        stringField(rpcState, "sessionId") !== expectedSession.sessionId ||
        rpcState.isStreaming ||
        rpcState.isCompacting ||
        Number(rpcState.pendingMessageCount ?? 0) > 0)
    )
      throw new Error("Pi reported a different destination session after switching.");
    let savedSession = sessionFile;
    if (sessionFile) {
      try {
        if (expectedSession) {
          const target = await readSessionSwitchTarget(sessionFile, await realpath(this.currentCwd));
          if (target.sessionFile !== expectedSession.sessionFile || target.sessionId !== expectedSession.sessionId)
            throw new Error("The destination session identity changed after switching.");
        } else {
          await assertSessionWorkspace(sessionFile, this.currentCwd);
        }
      } catch (error) {
        if (!(error instanceof MissingSessionFileError)) throw error;
        savedSession = undefined;
      }
    }
    if (expectedSession && !savedSession) throw new Error("The switched session file is no longer available.");
    if (!assertRefreshCurrent()) return;
    try {
      await this.options.sessionWriters?.commit(client, sessionFile, assertRefreshCurrent);
    } catch (error) {
      if (!assertRefreshCurrent()) return;
      await this.stopClient();
      throw error;
    }
    if (!assertRefreshCurrent()) return;
    // Pi assigns a path before its first save. Never restore that path, or an older session, after reload.
    await this.rememberSession(savedSession);
    if (!assertRefreshCurrent()) return;
    if (
      runtimeSessionIdentityChanged(this.state, {
        sessionId: stringField(rpcState, "sessionId"),
        sessionFile,
      })
    ) {
      this.invalidateExtensionDialogs();
      this.clearAnnotations();
    }
    this.state = {
      connected: true,
      busy: Boolean(this.shellActive) || this.promptActive || Boolean(rpcState.isStreaming),
      model: recordField(rpcState, "model"),
      thinkingLevel: stringField(rpcState, "thinkingLevel"),
      steeringMode:
        rpcState.steeringMode === "all" || rpcState.steeringMode === "one-at-a-time"
          ? rpcState.steeringMode
          : undefined,
      followUpMode:
        rpcState.followUpMode === "all" || rpcState.followUpMode === "one-at-a-time"
          ? rpcState.followUpMode
          : undefined,
      autoCompactionEnabled:
        typeof rpcState.autoCompactionEnabled === "boolean" ? rpcState.autoCompactionEnabled : undefined,
      sessionFile,
      sessionId: stringField(rpcState, "sessionId"),
      sessionName: stringField(rpcState, "sessionName"),
      availableModels: models.filter(isRecord),
      availableThinkingLevels: thinkingLevels,
      commands: commands
        .filter(isRecord)
        .filter((command) => typeof command.name !== "string" || !/^vscode-pi-/i.test(command.name)),
      stats,
      queue: this.state.queue,
      pendingQueue: this.state.pendingQueue,
      queueable: this.state.queueable,
      recoveredDrafts: this.state.recoveredDrafts,
    };
    this.stateEmitter.fire(this.state);
  }

  private seedTrackedQueue(queue: PiRpcQueue): void {
    for (const kind of ["steering", "followUp"] as const) {
      const tracked = this.trackedQueue[kind];
      const remote = queue[kind];
      if (!tracked.length) tracked.push(...remote.map((text) => this.textOnlyQueueRecord(kind, text)));
    }
  }

  private reconcileTrackedQueue(queue: PiRpcQueue): TrackedQueueInstruction[] {
    const reconciled: Record<RuntimeQueueKind, TrackedQueueInstruction[]> = { steering: [], followUp: [] };
    const delivered: Record<RuntimeQueueKind, TrackedQueueInstruction[]> = { steering: [], followUp: [] };
    for (const kind of ["steering", "followUp"] as const) {
      const records = [...this.trackedQueue[kind]];
      const remote = queue[kind];
      const pending = this.pendingInstruction;
      const protectedPending = pending?.record.kind === kind && !pending.observed ? pending.record : undefined;
      const protectedIndex = protectedPending ? records.findIndex((record) => record.id === protectedPending.id) : -1;
      if (protectedIndex >= 0) records.splice(protectedIndex, 1);
      if (!records.length) {
        records.push(...remote.map((text) => this.textOnlyQueueRecord(kind, text)));
      } else {
        const texts = records.map((record) => record.message);
        let deliveredCount = -1;
        for (let offset = 0; offset <= texts.length; offset += 1) {
          if (arraysEqual(texts.slice(offset), remote)) {
            deliveredCount = offset;
            break;
          }
        }
        if (deliveredCount >= 0) {
          delivered[kind].push(...records.splice(0, deliveredCount));
        } else if (arraysEqual(remote.slice(0, texts.length), texts)) {
          records.push(...remote.slice(texts.length).map((text) => this.textOnlyQueueRecord(kind, text)));
        } else {
          throw new Error(`Pi reported an inconsistent ${kind === "steering" ? "steering" : "follow-up"} queue.`);
        }
      }
      if (protectedPending && !records.some((record) => record.id === protectedPending.id))
        records.push(protectedPending);
      reconciled[kind] = records;
    }
    this.trackedQueue.steering.splice(0, this.trackedQueue.steering.length, ...reconciled.steering);
    this.trackedQueue.followUp.splice(0, this.trackedQueue.followUp.length, ...reconciled.followUp);
    return [...delivered.steering, ...delivered.followUp];
  }

  private takeClearedInstructions(cleared: PiRpcQueue): TrackedQueueInstruction[] {
    const validated: Record<RuntimeQueueKind, TrackedQueueInstruction[]> = { steering: [], followUp: [] };
    for (const kind of ["steering", "followUp"] as const) {
      const tracked = this.trackedQueue[kind];
      const remote = cleared[kind];
      const records = tracked.length ? [...tracked] : remote.map((text) => this.textOnlyQueueRecord(kind, text));
      if (
        !arraysEqual(
          records.map((record) => record.message),
          remote,
        )
      ) {
        throw new Error(`Pi cleared an unexpected ${kind === "steering" ? "steering" : "follow-up"} queue.`);
      }
      validated[kind] = records;
    }
    this.trackedQueue.steering.splice(0);
    this.trackedQueue.followUp.splice(0);
    return [...validated.steering, ...validated.followUp];
  }

  private textOnlyQueueRecord(kind: RuntimeQueueKind, text: string): TrackedQueueInstruction {
    return { id: randomUUID(), kind, message: text, recoveryText: text, hasAttachments: false, recoveryBytes: 0 };
  }

  private resetQueueTracking(): void {
    this.trackedQueue.steering.splice(0);
    this.trackedQueue.followUp.splice(0);
    this.awaitingQueueStarts.splice(0);
    this.pendingInstruction = undefined;
  }

  private recoverInterruptedQueue(client: PiRpcClient | undefined): void {
    if (!client || this.client !== client) return;
    const queue = this.state.queue ?? { steering: [], followUp: [] };
    const records: TrackedQueueInstruction[] = [...this.awaitingQueueStarts];
    const pending = this.pendingInstruction;
    const unobservedPending = pending && !pending.observed ? pending.record : undefined;
    for (const kind of ["steering", "followUp"] as const) {
      // An unobserved submission cannot identify a record in the last reported queue.
      const tracked = this.trackedQueue[kind].filter((record) => record.id !== unobservedPending?.id);
      const remote = queue[kind];
      let delivered = -1;
      if (remote.length > 0) {
        const texts = tracked.map((record) => record.message);
        for (let offset = 0; offset <= texts.length; offset += 1) {
          if (arraysEqual(texts.slice(offset), remote)) {
            delivered = offset;
            break;
          }
        }
      }
      if (delivered >= 0) {
        records.push(...tracked.slice(delivered));
        continue;
      }
      for (let index = 0; index < remote.length; index += 1) {
        const text = remote[index]!;
        const record = tracked[index];
        records.push(record?.message === text ? record : this.textOnlyQueueRecord(kind, text));
      }
      for (const record of tracked) {
        if (record.id !== pending?.record.id && !records.some((candidate) => candidate.id === record.id))
          records.push(record);
      }
    }
    if (
      pending &&
      !pending.delivered &&
      (!pending.observed || !queue[pending.record.kind].includes(pending.record.message)) &&
      !records.some((record) => record.id === pending.record.id)
    )
      records.push(pending.record);
    this.resetQueueTracking();
    this.recoverQueue(records, true);
    this.updateState({ queue: { steering: [], followUp: [] }, pendingQueue: emptyPendingQueue() });
  }

  private hasQueueInstruction(id: string): boolean {
    return [...this.trackedQueue.steering, ...this.trackedQueue.followUp, ...this.awaitingQueueStarts].some(
      (record) => record.id === id,
    );
  }

  private pendingQueueState(): PiRuntimePendingQueue {
    const awaiting = (kind: RuntimeQueueKind) =>
      this.awaitingQueueStarts.filter((record) => record.kind === kind).map((record) => publicQueueInstruction(record));
    return {
      steering: [
        ...awaiting("steering"),
        ...this.trackedQueue.steering.map((record) => publicQueueInstruction(record)),
      ],
      followUp: [
        ...awaiting("followUp"),
        ...this.trackedQueue.followUp.map((record) => publicQueueInstruction(record)),
      ],
    };
  }

  private confirmQueueStart(event: PiRpcEvent): void {
    const text = userMessageText(event);
    if (text === undefined) return;
    const index = this.awaitingQueueStarts.findIndex((record) => record.message === text);
    if (index < 0) return;
    const [record] = this.awaitingQueueStarts.splice(index, 1);
    if (!record) return;
    if (this.pendingInstruction?.record.id === record.id) this.pendingInstruction.delivered = true;
    const delivered: QueueInstructionDeliveredEvent = {
      type: "queue_instruction_delivered",
      instruction: publicQueueInstruction(record),
    };
    this.eventEmitter.fire(delivered);
    this.updateState({ pendingQueue: this.pendingQueueState() });
  }

  private handleEvent(event: PiRpcEvent): void {
    if (event.type === "runtime_warning") {
      if (event.warningCode === "cleanup-unverified" && this.client) this.markClientCleanupUnverified(this.client);
      this.logWarning(event);
    }
    if (event.type === "protocol_error")
      this.logger.warning("protocol-error", this.generation, {
        operationId: this.requestLog?.operationId,
        category: safeErrorCategory(event.error) === "frame-too-large" ? "frame-too-large" : "invalid-frame",
      });
    if (event.type === "tool_execution_start" && this.requestLog) this.requestLog.sideEffects = true;
    if (event.type === "process_exit") {
      if (this.requestLog?.submitted && event.expected !== true) this.requestLog.exited = true;
      this.logProcessExit(event, this.generation, this.requestLog?.operationId);
      const cleanupVerified = !this.client || !this.unverifiedCleanupClients.has(this.client);
      if (cleanupVerified && this.client) this.options.sessionWriters?.release(this.client);
      this.logger.record(cleanupVerified ? "info" : "warn", "cleanup", {
        generation: this.generation,
        operationId: this.requestLog?.operationId,
        cleanupVerified,
        result: cleanupVerified ? "verified" : "unverified",
      });
      this.logger.endGeneration(this.generation);
    }
    if (
      event.type === "extension_ui_request" &&
      event.method === "notify" &&
      typeof event.message === "string" &&
      event.message.startsWith("PI_VSCODE_CONTROL_RESULT:")
    )
      return;
    if (event.type === "process_exit") {
      this.annotationLaunch = undefined;
      this.clearAnnotations();
      this.invalidateExtensionDialogs();
    }
    if (event.type === "extension_ui_request") {
      const client = this.client;
      const generation = this.dialogGeneration;
      if (client) {
        const request = this.extensionDialogs.accept(event, (response) => {
          if (this.client === client && client.isRunning && generation === this.dialogGeneration)
            client.sendExtensionUiResponse(event.id as string, response);
        });
        if (request) {
          this.dialogOrigins.set(event, request);
          request.onDidEnd(() => this.stateEmitter.fire(this.currentState));
        }
      }
    }
    this.eventEmitter.fire(event);
    if (event.type === "queue_update") {
      const queue = parseRpcQueue(event);
      if (this.requestLog && (queue.steering.length || queue.followUp.length)) this.requestLog.sideEffects = true;
      const pending = this.pendingInstruction;
      if (pending) {
        const occurrences = queue[pending.record.kind].filter((text) => text === pending.record.message).length;
        if (occurrences > pending.minimumOccurrences) pending.observed = true;
        else pending.minimumOccurrences = Math.min(pending.minimumOccurrences, occurrences);
      }
      this.queueRevision++;
      if (!this.queueStopping) {
        try {
          const awaitingStarts = this.reconcileTrackedQueue(queue);
          for (const record of awaitingStarts) {
            if (!this.awaitingQueueStarts.some((candidate) => candidate.id === record.id))
              this.awaitingQueueStarts.push(record);
          }
        } catch (error) {
          this.emitWarning({
            type: "runtime_warning",
            warningCode: "queue-uncertain",
            message: `${formatError(error)} Pi disconnected without replay.`,
          });
          void this.client?.stop();
          return;
        }
      }
      this.updateState({ queue, pendingQueue: this.pendingQueueState() });
      if (this.queueStopping && (queue.steering.length || queue.followUp.length)) {
        void this.client?.stop();
        this.emitWarning({
          type: "runtime_warning",
          warningCode: "queue-uncertain",
          message: "Queue changed during cancellation; disconnected to prevent hidden continuation.",
        });
      }
    } else if (event.type === "message_start") {
      this.confirmQueueStart(event);
    } else if (event.type === "agent_start") {
      this.updateState({ busy: true });
    } else if (event.type === "agent_settled") {
      this.promptActive = false;
      this.trackedQueue.steering.splice(0);
      this.trackedQueue.followUp.splice(0);
      if (this.awaitingQueueStarts.length) {
        const uncertain = this.awaitingQueueStarts.splice(0);
        this.recoverQueue(uncertain, true);
        this.emitWarning({
          type: "runtime_warning",
          warningCode: "queue-uncertain",
          message:
            "Pi settled after removing queued instructions without matching user-message delivery events. Review recovered drafts before resending.",
        });
      }
      this.updateState({
        busy: false,
        queueable: false,
        queue: { steering: [], followUp: [] },
        pendingQueue: emptyPendingQueue(),
      });
      const client = this.client;
      const generation = this.generation;
      const operationId = this.requestLog?.operationId ?? this.logger.operation();
      const refresh = this.refreshState(false);
      const revision = this.refreshRevision;
      void refresh.catch((error) => {
        if (client !== this.client || revision !== this.refreshRevision) {
          this.logger.record("debug", "history-stale", { generation, operationId, result: "discarded" });
          return;
        }
        this.emitWarning(
          { type: "runtime_warning", warningCode: "state-refresh", message: formatError(error) },
          generation,
          operationId,
        );
      });
    } else if (event.type === "process_exit") {
      this.promptActive = false;
      this.recoverInterruptedQueue(this.client);
      this.clientSubscription?.dispose();
      this.clientSubscription = undefined;
      this.client = undefined;
      this.updateState({
        connected: false,
        busy: false,
        queueable: false,
        queue: { steering: [], followUp: [] },
        pendingQueue: emptyPendingQueue(),
      });
    }
  }

  private createSettledWaiter(timeoutMs = 30 * 60 * 1_000): {
    promise: Promise<string | undefined>;
    dispose: () => void;
  } {
    const response = new ConversationResponseCapture();
    let finish: (() => void) | undefined;
    let subscription: vscode.Disposable | undefined;
    let timeout: NodeJS.Timeout | undefined;
    const promise = new Promise<string | undefined>((resolve, reject) => {
      finish = () => resolve(undefined);
      timeout = setTimeout(() => {
        subscription?.dispose();
        reject(new Error("Timed out waiting for Pi to settle."));
      }, timeoutMs);
      subscription = this.onEvent((event) => {
        response.accept(event);
        if (event.type === "agent_settled") {
          if (timeout) {
            clearTimeout(timeout);
          }
          subscription?.dispose();
          resolve(response.response);
        } else if (event.type === "process_exit" || event.type === "runtime_shutdown") {
          if (timeout) {
            clearTimeout(timeout);
          }
          subscription?.dispose();
          reject(new Error("Pi exited before completing the request."));
        }
      });
    });
    return {
      promise,
      dispose: () => {
        if (timeout) {
          clearTimeout(timeout);
          timeout = undefined;
        }
        subscription?.dispose();
        subscription = undefined;
        finish?.();
        finish = undefined;
      },
    };
  }

  private updateState(changes: Partial<PiRuntimeState>): void {
    if (changes.connected === false || runtimeSessionIdentityChanged(this.state, changes)) this.clearAnnotations();
    this.state = { ...this.state, ...changes };
    this.stateEmitter.fire(this.state);
  }

  private requireClient(): PiRpcClient {
    if (!this.client?.isRunning) {
      throw new Error("Pi RPC is not running.");
    }
    return this.client;
  }

  private stopDetachedClient(
    client: PiRpcClient | undefined,
    operationId: OperationId = this.logger.operation(),
  ): Promise<void> {
    if (!client) return Promise.resolve();
    const existing = this.clientStops.get(client);
    if (existing) return existing;
    this.options.sessionWriters?.retire(client);
    const stopping = this.finishDetachedStop(client, operationId);
    this.clientStops.set(client, stopping);
    this.inFlightClientStops.add(stopping);
    void stopping.then(
      () => this.inFlightClientStops.delete(stopping),
      () => this.inFlightClientStops.delete(stopping),
    );
    return stopping;
  }

  private async finishDetachedStop(client: PiRpcClient, operationId: OperationId): Promise<void> {
    const generation = this.clientGenerations.get(client) ?? this.generation;
    const started = Date.now();
    let cleanupVerified = !this.unverifiedCleanupClients.has(client);
    this.logger.record("info", "stop", { operationId, generation, result: "started" });
    // The old session is detached. Forward cleanup warnings, not late state events.
    const subscription = client.onEvent((event) => {
      if (event.type === "runtime_warning" && event.warningCode === "cleanup-unverified") {
        cleanupVerified = false;
        this.markClientCleanupUnverified(client);
        this.emitWarning(event, generation, operationId);
      } else if (event.type === "process_exit") {
        this.logProcessExit(event, generation, operationId);
      }
    });
    try {
      // Register the stop before calling the transport, which can emit synchronous events.
      await Promise.resolve();
      await client.stop();
      this.logger.record("info", "stop", {
        operationId,
        generation,
        durationMs: Date.now() - started,
        result: "completed",
      });
      this.logger.record(cleanupVerified ? "info" : "warn", "cleanup", {
        operationId,
        generation,
        cleanupVerified,
        result: cleanupVerified ? "verified" : "unverified",
      });
    } catch (error) {
      const reportWarning = cleanupVerified;
      cleanupVerified = false;
      this.markClientCleanupUnverified(client);
      this.logger.record("error", "stop", {
        operationId,
        generation,
        durationMs: Date.now() - started,
        result: "failed",
        category: safeErrorCategory(error),
        errorCode: safeErrorCode(error),
      });
      this.logger.record("warn", "cleanup", { operationId, generation, cleanupVerified: false, result: "unverified" });
      if (reportWarning)
        this.emitWarning(
          {
            type: "runtime_warning",
            warningCode: "cleanup-unverified",
            message: "Pi process cleanup failed. Inspect remaining processes before conflicting work.",
          },
          generation,
          operationId,
        );
      throw error;
    } finally {
      subscription.dispose();
      if (cleanupVerified) this.options.sessionWriters?.release(client);
      this.logger.endGeneration(generation);
    }
  }

  private async stopClient(operationId?: OperationId): Promise<void> {
    this.invalidateExtensionDialogs();
    this.resetExtensionUi();
    const client = this.client;
    this.recoverInterruptedQueue(client);
    this.clientSubscription?.dispose();
    this.clientSubscription = undefined;
    this.client = undefined;
    this.annotationLaunch = undefined;
    const stopping = this.stopDetachedClient(client, operationId);
    this.updateState({
      connected: false,
      busy: false,
      queueable: false,
      queue: { steering: [], followUp: [] },
      pendingQueue: emptyPendingQueue(),
    });
    await stopping;
  }
}

/** A bounded header and file snapshot; no transcript content enters switch validation. */
async function readSessionSwitchTarget(sessionPath: string, root: string) {
  if (!path.isAbsolute(sessionPath) || sessionPath.includes("\0")) throw new Error("Invalid Pi session path.");
  const sessionFile = await realpath(sessionPath);
  const handle = await open(sessionPath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = await handle.stat({ bigint: true });
    if (!before.isFile()) throw new Error("Pi session is not a regular file.");
    const bytes = Buffer.alloc(16_384);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    const newline = bytes.subarray(0, bytesRead).indexOf(10);
    if (newline < 0) throw new Error("Pi session header is missing or oversized.");
    const header: unknown = JSON.parse(bytes.subarray(0, newline).toString("utf8"));
    if (
      !isRecord(header) ||
      header.type !== "session" ||
      typeof header.id !== "string" ||
      !header.id ||
      typeof header.cwd !== "string" ||
      !path.isAbsolute(header.cwd) ||
      (await realpath(header.cwd)) !== root
    )
      throw new Error("Pi session identity is invalid or belongs to another working directory.");
    const fingerprint = (stat: typeof before) => [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(":");
    const revision = fingerprint(before);
    if (
      revision !== fingerprint(await handle.stat({ bigint: true })) ||
      revision !== fingerprint(await lstat(sessionPath, { bigint: true })) ||
      sessionFile !== (await realpath(sessionPath))
    )
      throw new Error("The destination session changed during validation.");
    return { sessionFile, sessionId: header.id, revision };
  } finally {
    await handle.close();
  }
}

function publicQueueInstruction(record: TrackedQueueInstruction): PendingQueueInstruction {
  const text =
    record.recoveryText.length > maxPendingQueueDisplayCharacters
      ? `${record.recoveryText.slice(0, maxPendingQueueDisplayCharacters - 1)}…`
      : record.recoveryText;
  return {
    id: record.id,
    kind: record.kind,
    text,
    hasAttachments: record.hasAttachments,
  };
}

function emptyPendingQueue(): PiRuntimePendingQueue {
  return { steering: [], followUp: [] };
}

function userMessageText(event: PiRpcEvent): string | undefined {
  if (event.type !== "message_start" || !isRecord(event.message) || event.message.role !== "user") return undefined;
  const content = event.message.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return undefined;
  return content
    .filter((part) => isRecord(part) && part.type === "text" && typeof part.text === "string")
    .map((part) => String(part.text))
    .join("");
}

function emptyState(): PiRuntimeState {
  return {
    connected: false,
    busy: false,
    availableModels: [],
    availableThinkingLevels: [],
    commands: [],
    pendingQueue: emptyPendingQueue(),
  };
}

function stringField(record: Record<string, unknown>, key: string): string | undefined {
  return typeof record[key] === "string" ? record[key] : undefined;
}

function recordField(record: Record<string, unknown>, key: string): Record<string, unknown> | undefined {
  return isRecord(record[key]) ? record[key] : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function arraysEqual(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function annotationTokenMatches(value: unknown, expected: string): boolean {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) return false;
  return timingSafeEqual(Buffer.from(value, "hex"), Buffer.from(expected, "hex"));
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function withDeadline<T>(operation: Promise<T>, milliseconds: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(message)), milliseconds);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
