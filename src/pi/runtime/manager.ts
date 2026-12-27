import { randomBytes, timingSafeEqual } from "node:crypto";
import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
import type { BashResultView } from "../../directShell";
import { type Logger, nullLogger, type OperationId, safeErrorCategory, safeErrorCode } from "../../logging";
import { markWorkspaceCleanupUnverified } from "../../workspace/operations";
import { type Bridge, vscodeAnnotationTokenEnvironmentKey, vscodeBridgeExtensionEnvironmentKey } from "../bridge";
import { type PiRpcClient, type PiRpcClientOptions, type PiRpcEvent, type PiRpcImage, parseRpcQueue } from "../rpc";
import {
  assertAssignedSessionWorkspace,
  assertSessionWorkspace,
  createSessionQueue,
  createSessionShell,
  ExclusiveOperationGate,
  type ExtensionDialogRequest,
  ExtensionDialogRequests,
  emptyPendingQueue,
  isTrashUnavailableError,
  MissingSessionFileError,
  type QueueInstructionOptions,
  readSessionSwitchTarget,
  SessionInUseError,
  SessionTrashUnavailableError,
  type SessionWriters,
  selectModel,
  switchSession,
  waitForSessionSettlement,
} from "../sessions";
import { PiRuntimeControl, type PiSessionTransferSnapshot } from "./control";
import { type Annotations, type Disposable, type RuntimeEmitter, type RuntimeHost, sessionPathKey } from "./host";
import { emptyState, type PiRuntimeState, runtimeSessionIdentityChanged } from "./state";

let nextRuntimeGeneration = 0;

export interface PiRuntimeOptions<Resource> {
  readonly editorSession?: boolean;
  readonly sidebarSession?: boolean;
  /** An empty Sessions composer cannot launch Pi until it owns a runtime slot. */
  readonly isAdmitted?: () => boolean;
  /** Annotation authority follows the current conversation, including editor tabs. */
  readonly isCurrent?: () => boolean;
  /** Sidebar selection is independent of editor focus. */
  readonly isSelectedSidebar?: () => boolean;
  /** Only the first Sidebar runtime imports the previous window's restore reference. */
  readonly restoreOnStartup?: boolean;
  /** A handed-off terminal can outlive the runtime's private RPC bridge. */
  readonly terminalBridgeEnvironment?: NodeJS.ProcessEnv;
  /** Original workspace binding for a managed session. */
  readonly editorWorkspace?: { readonly uri: Resource; readonly root: string };
  /** Cold-start saved target; failure must not substitute a fresh session. */
  readonly initialSession?: { readonly file: string; readonly sessionId?: string };
  readonly sessionWriters?: Pick<SessionWriters, "reserve" | "commit" | "retire" | "release" | "cancelReservation">;
}

export class NativeRuntimeControlAppliedError extends Error {
  public constructor() {
    super(
      "Pi acknowledged a runtime change, but current-state verification failed. Global persistence remains unverified. Check the active runtime and file before retrying.",
    );
    this.name = "NativeRuntimeControlAppliedError";
  }
}

interface RuntimeRequestLog {
  readonly operationId: OperationId;
  generation: number;
  cancelled: boolean;
  sideEffects: boolean;
  submitted: boolean;
  exited: boolean;
}

export type RuntimeLifecycle<Resource> = Pick<
  Runtime<Resource>,
  | "clientGeneration"
  | "currentCwd"
  | "currentState"
  | "onEvent"
  | "onDidChangeState"
  | "ensureStarted"
  | "dispose"
  | "shutdown"
  | "shutdownCompletion"
>;

export type RuntimeWindow<Resource> = Pick<
  Runtime<Resource>,
  | "initializeControlOwnership"
  | "ownsTerminal"
  | "terminalBlocksStartup"
  | "saveRestoreReference"
  | "initializeBridge"
  | "broadcastToPi"
  | "clearAnnotations"
  | "hasPendingExtensionDialogs"
  | "invalidateExtensionDialogs"
  | "claimExtensionUiRequest"
  | "resetExtensionUi"
>;

export type RuntimeRequests<Resource> = Pick<
  Runtime<Resource>,
  | "prompt"
  | "abort"
  | "executeBash"
  | "queueInstruction"
  | "clearInstructions"
  | "restoreRecoveredDraftAttachments"
  | "getMessages"
  | "compact"
  | "setModel"
  | "setThinkingLevel"
  | "newSession"
  | "setSessionName"
  | "switchSession"
  | "deleteSession"
  | "deleteSessionPermanently"
  | "chooseSessionBranch"
>;

export type RuntimeControls<Resource> = Pick<
  Runtime<Resource>,
  | "reloadResources"
  | "restartSessionProcess"
  | "openInTerminal"
  | "returnFromTerminal"
  | "withWorkspaceOperation"
  | "withSessionTransfer"
  | "configureNativeRuntimeControl"
  | "setNativeRuntimeControl"
>;

/** These operations expire when the foreground transfer callback settles. */
export interface SessionTransferOperations {
  assertCurrent(signal?: AbortSignal): Promise<void>;
  snapshot(expectedLeafId?: string | null, signal?: AbortSignal): Promise<PiSessionTransferSnapshot>;
  exportHtml(output: string, signal?: AbortSignal): Promise<string>;
  activate(target: string, signal?: AbortSignal): Promise<void>;
}

export function createRuntime<Resource>(
  host: RuntimeHost<Resource>,
  logger: Logger = nullLogger,
  options: PiRuntimeOptions<Resource> = {},
): RuntimeLifecycle<Resource> & RuntimeWindow<Resource> & RuntimeRequests<Resource> & RuntimeControls<Resource> {
  return new Runtime(host, logger, options);
}

/** Owns the client generation, verified shutdown, bridge and foreground control lifecycle. */
export class Runtime<Resource> {
  private readonly extensionDialogs = new ExtensionDialogRequests();
  private readonly dialogOrigins = new WeakMap<PiRpcEvent, ExtensionDialogRequest>();
  private dialogGeneration = 0;
  private readonly eventEmitter: RuntimeEmitter<PiRpcEvent>;
  private readonly stateEmitter: RuntimeEmitter<PiRuntimeState>;
  private readonly annotations: Annotations;
  private readonly bridge: Bridge;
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
  private startupSession: string | undefined;
  private rememberedSession: string | undefined;
  private initialSession: PiRuntimeOptions<Resource>["initialSession"];
  private clientSubscription: Disposable | undefined;
  private startPromise: Promise<void> | undefined;
  private resource: Resource | undefined;
  private readonly editorWorkspace:
    | { readonly uri: Resource; readonly identity: string; readonly root: string }
    | undefined;
  private state: PiRuntimeState;
  private readonly queue: ReturnType<typeof createSessionQueue<Resource, PiRpcImage>>;
  private readonly shell = createSessionShell();
  private readonly ownership = new ExclusiveOperationGate("Wait for the current Pi request or session operation.");
  private refreshRevision = 0;
  private readonly control: PiRuntimeControl<Resource>;
  private promptActive = false;
  public readonly onEvent: RuntimeEmitter<PiRpcEvent>["event"];
  public readonly onDidChangeState: RuntimeEmitter<PiRuntimeState>["event"];

  public constructor(
    private readonly context: RuntimeHost<Resource>,
    private readonly logger: Logger,
    private readonly options: PiRuntimeOptions<Resource>,
  ) {
    this.eventEmitter = context.createEmitter<PiRpcEvent>();
    this.stateEmitter = context.createEmitter<PiRuntimeState>();
    this.onEvent = this.eventEmitter.event;
    this.onDidChangeState = this.stateEmitter.event;
    this.annotations = context.createAnnotations();
    this.bridge = context.createBridge((method, params, isCancelled) =>
      this.annotationRequest(method, params, isCancelled),
    );
    this.initialSession = options.initialSession ? { ...options.initialSession } : undefined;
    if (options.sidebarSession && !options.editorSession && options.restoreOnStartup && !this.initialSession)
      this.startupSession = context.workspaceState.get<string>(sessionPathKey);
    if (this.isManagedSession && options.editorWorkspace) {
      this.editorWorkspace = {
        ...options.editorWorkspace,
        identity: context.describe(options.editorWorkspace.uri).identity,
      };
      this.resource = this.editorWorkspace.uri;
    }
    this.state = emptyState();
    const runtime = this;
    this.queue = createSessionQueue<Resource, PiRpcImage>({
      get state() {
        return runtime.state;
      },
      update: (changes) => this.updateState(changes),
      validate: parseRpcQueue,
      markSideEffects: () => {
        if (this.requestLog) this.requestLog.sideEffects = true;
      },
      checkResource: async (resource) => {
        const client = this.client;
        const request = this.requestLog;
        const cwd = this.currentCwd;
        const { sessionFile, sessionId } = this.state;
        await this.assertResourceMatchesActiveWorkspace(resource);
        return () => {
          if (
            this.disposed ||
            !context.isTrusted() ||
            client !== this.client ||
            request !== this.requestLog ||
            request?.cancelled ||
            cwd !== this.currentCwd ||
            sessionFile !== this.state.sessionFile ||
            sessionId !== this.state.sessionId ||
            !this.state.busy ||
            !this.state.queueable
          )
            throw new Error("Pi queue origin changed before submission.");
        };
      },
      bind: () => {
        const client = this.requireClient();
        return {
          send: (kind, text, images) => client[kind](text, images),
          clear: () => client.clearQueue(),
          disconnect: () => client.stop(),
        };
      },
      disconnect: () => {
        void this.client?.stop();
      },
      delivered: (instruction) => this.eventEmitter.fire({ type: "queue_instruction_delivered", instruction }),
      warn: (warning) => this.emitWarning(warning),
    });
    this.control = new PiRuntimeControl({
      context,
      managed: this.isManagedSession,
      boundWorkspace: this.editorWorkspace,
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
      // Controls already resolved their workspace. A later focus change cannot select another root.
      start: () => runtime.ensureStarted(runtime.resource, undefined, false),
      startSession: (sessionFile, allowUnsaved, root, assertOwnership) =>
        runtime.createAndStartClient(sessionFile, allowUnsaved, root, undefined, assertOwnership),
      stop: () => runtime.stopClient(),
      refresh: () => runtime.refreshState(true, true),
      emit: (event) => {
        if (event.type === "runtime_warning") runtime.emitWarning(event);
        else runtime.eventEmitter.fire(event);
      },
      resetUi: () => runtime.resetExtensionUi(),
      terminalOptions: async () =>
        runtime.buildClientOptions(
          runtime.state.sessionFile,
          options.terminalBridgeEnvironment ?? (await runtime.bridgeEnvironment()),
        ),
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
    return this.queue.hasPendingQueueWork;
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
    return this.editorWorkspace
      ? this.context.describe(this.editorWorkspace.uri).path
      : this.context.settings(this.resource).cwd;
  }

  private get isManagedSession(): boolean {
    return Boolean(this.options.editorSession || this.options.sidebarSession);
  }

  private get bridgeExtensionPath(): string {
    return path.join(this.context.extensionRoot, "resources", "pi-bridge.ts");
  }

  private async bridgeEnvironment(): Promise<NodeJS.ProcessEnv> {
    return {
      ...(await this.bridge.start()),
      [vscodeBridgeExtensionEnvironmentKey]: this.bridgeExtensionPath,
    };
  }

  private assertAdmitted(): void {
    if (this.options.isAdmitted && !this.options.isAdmitted())
      throw new Error("Select or start a Pi session before launching Pi.");
  }

  public get terminalBlocksStartup(): boolean {
    return this.control.terminalBlocksStartup;
  }

  public get ownsTerminal(): boolean {
    return this.control.ownsTerminal;
  }

  public initializeControlOwnership(): Promise<void> {
    // Only a cold runtime can adopt a surviving terminal. Never replace a peer's existing session.
    if (
      this.disposed ||
      this.options.isAdmitted?.() === false ||
      (this.isManagedSession &&
        (this.client ||
          this.startPromise ||
          this.nextClientGeneration ||
          this.ownership.isPending ||
          this.initialSession))
    )
      return Promise.resolve();
    return this.control.initializeOwnership();
  }

  public async initializeBridge(): Promise<void> {
    if (this.isManagedSession) return;
    const environment = await this.bridgeEnvironment();
    this.context.publishBridgeEnvironment(environment);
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
    const launch = this.annotationLaunch;
    const scope = this.annotationScope;
    const sessionId = this.state.sessionId;
    const sessionFile = this.state.sessionFile;
    const cwd = this.currentCwd;
    if (!launch) throw new Error("Annotations require the current foreground session.");
    const assertCurrent = () => {
      if (
        this.disposed ||
        isCancelled() ||
        (this.isManagedSession && !this.options.isCurrent?.()) ||
        !this.context.isTrusted() ||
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
        this.shell.isActive
      )
        throw new Error("Annotations require the current foreground session.");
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

  public async ensureStarted(resource?: Resource, operationId?: OperationId, useActiveResource = true): Promise<void> {
    if (this.disposed) throw new Error("Pi runtime is closing.");
    this.assertAdmitted();
    if (!this.isManagedSession) await this.control.initializeOwnership();
    if (this.disposed) throw new Error("Pi runtime is closing.");
    this.control.assertSidebarOwnership();
    if (!this.context.isTrusted()) throw new Error("Pi requires a trusted workspace.");
    if (resource && !["file", "untitled"].includes(this.context.describe(resource).scheme))
      throw new Error("Pi requires file-backed resources (or an untitled editor in a file-backed workspace).");
    const folder = this.context.workspace(resource);
    if (folder && folder.scheme !== "file") throw new Error("Pi does not support virtual workspaces.");
    if (this.editorWorkspace) await this.assertEditorWorkspace();
    if (this.disposed) throw new Error("Pi runtime is closing.");
    this.assertAdmitted();
    this.control.assertSidebarOwnership();
    if (this.startPromise) {
      return this.startPromise;
    }
    if (this.client?.isRunning) {
      return;
    }
    this.resource =
      this.editorWorkspace?.uri ??
      resource ??
      this.resource ??
      (useActiveResource ? this.context.activeResource() : undefined);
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
    const root = await realpath(this.context.describe(binding.uri).path);
    this.assertEditorWorkspaceMembership();
    if (root !== binding.root) throw new Error("Pi session workspace changed. Close this session and open a new one.");
    if (!this.context.isTrusted()) throw new Error("Pi requires a trusted workspace.");
  }

  private assertEditorWorkspaceMembership(): void {
    const binding = this.editorWorkspace;
    if (binding && this.context.workspace(binding.uri)?.identity !== binding.identity)
      throw new Error("Pi session workspace changed. Close this session and open a new one.");
  }

  private async assertResourceMatchesActiveWorkspace(resource: Resource): Promise<void> {
    if (!["file", "untitled"].includes(this.context.describe(resource).scheme))
      throw new Error("Pi requests require file-backed resources.");
    const target = this.context.settings(resource).cwd;
    if ((await realpath(target)) !== (await realpath(this.currentCwd)))
      throw new Error(
        "The target workspace differs from Pi's active working directory. Switch workspace/session explicitly.",
      );
  }

  public async prompt(
    message: string,
    resource?: Resource,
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
    resource?: Resource,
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
      if (!this.context.isTrusted()) throw new Error("Pi requires a trusted workspace.");
      const current = [this.generation, this.state.sessionId, this.state.sessionFile, this.currentCwd];
      if (
        this.disposed ||
        this.client !== client ||
        !client.isRunning ||
        this.state.busy ||
        captureOrigin.some((value, index) => value !== current[index])
      )
        throw new Error("Pi request was disposed or replaced before submission.");
      this.assertAdmitted();
      this.control.assertSidebarOwnership();
      commit?.();

      const settled = this.createSettledWaiter();
      void settled.promise.catch(() => undefined);
      this.promptActive = true;
      this.queue.resetQueueTracking();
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
      const runtime = this;
      return this.shell.execute(
        {
          get sessionId() {
            return runtime.state.sessionId;
          },
          get sessionFile() {
            return runtime.state.sessionFile;
          },
          get cwd() {
            return runtime.currentCwd;
          },
          get workspacePath() {
            const folder = runtime.context.workspace(runtime.resource);
            return folder?.scheme === "file" ? folder.path : undefined;
          },
          get idle() {
            return !runtime.state.busy && !runtime.hasPendingQueueWork;
          },
          get trusted() {
            return runtime.context.isTrusted() && !runtime.disposed;
          },
          get running() {
            return client.isRunning;
          },
          get binding(): "current" | "disconnected" | "replaced" {
            return runtime.client === client ? "current" : runtime.client ? "replaced" : "disconnected";
          },
          assertCurrent,
          verifyPolicy: () => this.verifyShellPolicy(client),
          run: (update) => {
            request.submitted = true;
            request.generation = this.generation;
            return client.bash(command, excludeFromContext, update);
          },
          abort: () => client.abortBash(),
          disconnect: () => (this.client === client ? this.stopClient() : this.stopDetachedClient(client)),
          quarantine: () => this.markClientCleanupUnverified(client),
          warn: (message) =>
            this.emitWarning(
              { type: "runtime_warning", warningCode: "cleanup-unverified", message },
              this.clientGenerations.get(client),
            ),
          readIdentity: async () => {
            const actual = await client.getState();
            return { sessionId: stringField(actual, "sessionId"), sessionFile: stringField(actual, "sessionFile") };
          },
          readHistory: () => client.getMessages(),
          refresh: () => this.refreshStateAfterCommand(false, "Direct shell"),
          update: (changes) => this.updateState(changes),
          progress: (id, state, result) =>
            this.eventEmitter.fire({ type: "shell_execution", id, command, excludeFromContext, result, state }),
        },
        command,
        onAccepted,
        onHistory,
      );
    });
  }

  private async verifyShellPolicy(client: PiRpcClient): Promise<void> {
    const commands = await client.getCommands();
    const readOnlyPath = path.join(this.context.extensionRoot, "resources", "pi-read-only-gate.ts");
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
  }

  public queueInstruction(
    kind: "steer" | "followUp",
    text: string,
    options?: QueueInstructionOptions<Resource, PiRpcImage>,
  ): Promise<void> {
    return this.queue.queueInstruction(kind, text, options);
  }

  public clearInstructions(): Promise<void> {
    return this.queue.clearInstructions();
  }

  public restoreRecoveredDraftAttachments(id: string): void {
    this.queue.restoreRecoveredDraftAttachments(id);
  }

  public async abort(): Promise<void> {
    if (this.requestLog) this.requestLog.cancelled = true;
    if (this.shell.isActive) return this.shell.stop();
    const client = this.client;
    if (!client) return;
    try {
      this.extensionDialogs.cancelPending();
    } catch (error) {
      await client.stop();
      throw new Error(`Pi disconnected after a dialog cancellation write failed. ${formatError(error)}`);
    }
    return this.queue.abort({
      clear: () => client.clearQueue(),
      abort: () => client.abort(),
      disconnect: () => client.stop(),
    });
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
      this.queue.resetQueueTracking();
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
        this.control.assertSidebarOwnership();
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
      if (this.disposed || !this.context.isTrusted()) throw new Error("Pi session deletion is no longer available.");
      this.control.assertSidebarOwnership();
      await this.context.deleteSessionFile(sessionFile, useTrash);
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
    this.queue.clearRecovery();
    this.queue.resetQueueTracking();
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
    if (this.shell.isActive) throw new Error("Wait for direct shell before renaming the session.");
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
          ...this.context.settings(this.resource),
          approveProjectResources: this.context.projectResourcesApproved(),
        });
      const launchPolicy = policy();
      const assertSwitchOrigin = (checkSession = false) => {
        this.control.assertSidebarOwnership();
        const folder = this.context.workspace(resource) ?? this.context.workspace();
        if (
          this.disposed ||
          !this.context.isTrusted() ||
          !folder ||
          folder.scheme !== "file" ||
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
      await switchSession(cwd, sessionPath, expectedSessionId, {
        checkOrigin: assertSwitchOrigin,
        validateSource: assertCurrent,
        reserve: async (file) => {
          this.refreshRevision++;
          await this.options.sessionWriters?.reserve(client, file);
        },
        prepare: () => {
          this.control.invalidate();
          this.resetExtensionUi();
        },
        send: (file) => client.switchSession(file),
        cancelReservation: async (file) => this.options.sessionWriters?.cancelReservation(client, file),
        refresh: (target) => this.refreshState(true, true, target),
        current: () => this.state,
        clearQueue: () => {
          this.queue.resetQueueTracking();
          this.updateState({
            queue: { steering: [], followUp: [] },
            pendingQueue: emptyPendingQueue(),
            queueable: false,
          });
        },
        disconnect: async () => {
          if (this.client === client) {
            try {
              await this.stopClient();
            } finally {
              if (!this.client) this.updateState({ connected: false, busy: false, queueable: false });
            }
          } else await this.stopDetachedClient(client);
        },
      });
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

  public setModel(provider: string, modelId: string): Promise<void> {
    return this.changeModel({ provider, modelId });
  }

  public setThinkingLevel(level: string): Promise<void> {
    return this.changeModel({ level });
  }

  private changeModel(choice: Parameters<typeof selectModel>[0]): Promise<void> {
    return this.owned(() =>
      selectModel(choice, {
        busy: this.state.busy,
        start: () => this.ensureStarted(this.resource),
        setModel: (provider, id) => this.requireClient().setModel(provider, id),
        setThinkingLevel: (level) => this.requireClient().setThinkingLevel(level),
        refresh: (includeCatalogs) => this.refreshState(includeCatalogs),
      }),
    );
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
    if (this.state.busy || this.promptActive || this.shell.isActive)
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
      this.shell.isActive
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

  private withForegroundOperation<T>(
    label: string,
    action: (client: PiRpcClient, assertCurrent: () => Promise<void>) => Promise<T>,
  ): Promise<T> {
    return this.control.withForegroundOperation(label, action);
  }

  public reloadResources(): Promise<boolean> {
    return this.control.reloadResources();
  }
  public async restartSessionProcess(): Promise<boolean> {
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
    return this.control.returnFromTerminal();
  }

  public async withSessionTransfer<T>(
    label: string,
    action: (transfer: SessionTransferOperations) => Promise<T>,
  ): Promise<T> {
    return this.withForegroundOperation(label, async (client, assertCurrent) => {
      // A later operation may own the same client. Its lock cannot extend this callback's lifetime.
      let active = true;
      const assertScope = (signal?: AbortSignal): void => {
        if (!active || this.disposed || !this.ownership.isPending || client !== this.client || !client.isRunning)
          throw new Error("The Pi session transfer has expired.");
        if (signal?.aborted) throw new Error("Session transfer cancelled.");
      };
      const check = async (signal?: AbortSignal): Promise<void> => {
        assertScope(signal);
        await assertCurrent();
        assertScope(signal);
      };
      try {
        return await action({
          assertCurrent: check,
          snapshot: (expectedLeafId, signal) =>
            this.control.getSessionTransferSnapshot(client, () => check(signal), expectedLeafId),
          exportHtml: async (output, signal) => {
            await check(signal);
            return client.exportHtml(output);
          },
          activate: async (target, signal) => {
            assertScope(signal);
            await this.activateImportedSession(client, target, () => check(signal));
          },
        });
      } finally {
        active = false;
      }
    });
  }

  /** Activate a validated retained import under the original foreground operation. Never retries. */
  private async activateImportedSession(
    client: PiRpcClient,
    target: string,
    assertCurrent: () => Promise<void>,
  ): Promise<void> {
    if (
      !this.ownership.isPending ||
      client !== this.client ||
      !client.isRunning ||
      this.state.busy ||
      !this.context.isTrusted()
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
      !this.context.isTrusted()
    )
      throw new Error("The imported session or workspace changed before activation.");
    // An imported copy may already be open in a peer by the time activation is approved.
    this.refreshRevision++;
    const writers = this.options.sessionWriters;
    await writers?.reserve(client, target);
    let submitted = false;
    try {
      await assertCurrent();
      this.control.invalidate();
      this.resetExtensionUi();
      this.queue.resetQueueTracking();
      this.control.assertSidebarOwnership();
      if (this.disposed || !this.context.isTrusted() || client !== this.client || !client.isRunning)
        throw new Error("The session import no longer owns the current Pi client.");
      submitted = true;
      const result = await client.switchSession(target);
      if (isRecord(result) && result.cancelled) {
        submitted = false;
        throw new Error("Pi cancelled the import activation.");
      }
      await this.refreshState(true, true);
      if (
        client !== this.client ||
        !client.isRunning ||
        this.state.sessionFile !== target ||
        !this.context.isTrusted() ||
        (await realpath(cwd)) !== root
      )
        throw new Error("Pi could not verify the imported session as active.");
      this.eventEmitter.fire({ type: "session_imported", sessionFile: target, sessionId: this.state.sessionId });
    } catch (error) {
      if (!submitted) await writers?.cancelReservation(client, target);
      if (writers && submitted) {
        // An uncertain switch may have changed the writer. Keep both claims until verified cleanup.
        if (client === this.client) await this.stopClient();
        else await this.stopDetachedClient(client);
      } else if (client === this.client && client.isRunning)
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
      if (!this.isManagedSession) this.context.clearBridgeEnvironment();
      this.eventEmitter.dispose();
      this.stateEmitter.dispose();
    }
  }

  private get isSelectedSidebar(): boolean {
    const { sidebarSession, editorSession, isSelectedSidebar, isCurrent } = this.options;
    return Boolean(sidebarSession && !editorSession && (isSelectedSidebar ?? isCurrent)?.());
  }

  private restoreSession(): string | undefined {
    return (
      this.initialSession?.file ??
      (this.isManagedSession
        ? (this.startupSession ?? this.rememberedSession)
        : this.context.workspaceState.get<string>(sessionPathKey))
    );
  }

  /** Selection may precede startup. Never publish an unverified cold-open target. */
  public async saveRestoreReference(): Promise<void> {
    if (this.disposed || !this.isSelectedSidebar || this.initialSession || !this.context.isTrusted()) return;
    const file = this.restoreSession();
    if (file !== undefined) {
      const cwd = this.currentCwd;
      try {
        await assertSessionWorkspace(file, cwd);
        if (this.editorWorkspace) await this.assertEditorWorkspace();
      } catch {
        // Leave a failed restore intact for the normal startup and recovery checks.
        return;
      }
      if (
        this.disposed ||
        !this.isSelectedSidebar ||
        !this.context.isTrusted() ||
        this.currentCwd !== cwd ||
        this.restoreSession() !== file
      )
        return;
    }
    await this.context.workspaceState.update(sessionPathKey, file);
  }

  private async rememberSession(sessionFile: string | undefined): Promise<void> {
    if (this.isManagedSession) this.rememberedSession = sessionFile;
    if (!this.isManagedSession || (!this.disposed && this.isSelectedSidebar))
      await this.context.workspaceState.update(sessionPathKey, sessionFile);
    this.startupSession = undefined;
  }

  private async startClient(operationId: OperationId = this.logger.operation()): Promise<void> {
    const savedSession = this.restoreSession();
    const restoringStartup = this.startupSession !== undefined;
    const settings = this.context.settings(this.resource);
    const approveProjectResources = this.context.projectResourcesApproved();
    const workspaceIdentity = this.context.workspace(this.resource)?.identity;
    const launchUnchanged = () =>
      this.context.workspace(this.resource)?.identity === workspaceIdentity &&
      JSON.stringify(settings) === JSON.stringify(this.context.settings(this.resource)) &&
      approveProjectResources === this.context.projectResourcesApproved();
    let root: string | undefined;
    try {
      root = this.editorWorkspace?.root ?? (await realpath(this.currentCwd));
      if (!launchUnchanged()) throw new Error("Pi launch settings changed during startup.");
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
        !this.context.isTrusted() ||
        !launchUnchanged()
      ) {
        throw error;
      }
      const assertRecoveryCurrent = async (expectedSession: string | undefined) => {
        const currentRoot = await realpath(this.currentCwd);
        if (this.editorWorkspace) await this.assertEditorWorkspace();
        this.assertAdmitted();
        this.control.assertSidebarOwnership();
        if (
          this.disposed ||
          !this.context.isTrusted() ||
          this.restoreSession() !== expectedSession ||
          (restoringStartup &&
            this.isSelectedSidebar &&
            this.context.workspaceState.get<string>(sessionPathKey) !== expectedSession) ||
          !launchUnchanged() ||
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
      } else if (this.isManagedSession) await assertRecoveryCurrent(savedSession);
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
        if (this.isManagedSession || error instanceof MissingSessionFileError) await assertRecoveryCurrent(undefined);
        if (!launchUnchanged()) throw new Error("Pi launch settings changed during session recovery.");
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
    assertOwnership = () => this.control.assertSidebarOwnership(),
  ): Promise<void> {
    const generation = Math.max(this.nextClientGeneration, nextRuntimeGeneration) + 1;
    this.nextClientGeneration = nextRuntimeGeneration = generation;
    const started = Date.now();
    this.logger.record("info", "startup", { operationId, generation, result: "started" });
    try {
      await this.startClientGeneration(
        sessionPath,
        allowUnsaved,
        expectedRoot,
        operationId,
        generation,
        assertOwnership,
      );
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
    assertOwnership: () => void,
  ): Promise<void> {
    if (this.disposed) throw new Error("Pi startup was disposed.");
    if (this.editorWorkspace) await this.assertEditorWorkspace();
    const workspaceIdentity = this.context.workspace(this.resource)?.identity;
    const launch = JSON.stringify(this.buildClientOptions(sessionPath, {}));
    const assertLaunchCurrent = () => {
      if (this.disposed) throw new Error("Pi startup was disposed.");
      if (!this.context.isTrusted()) throw new Error("Pi startup requires a trusted workspace.");
      this.assertAdmitted();
      assertOwnership();
      this.assertEditorWorkspaceMembership();
      if (this.context.workspace(this.resource)?.identity !== workspaceIdentity)
        throw new Error("Pi workspace changed during startup.");
      if (JSON.stringify(this.buildClientOptions(sessionPath, {})) !== launch)
        throw new Error("Pi launch settings changed during startup.");
    };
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
    assertLaunchCurrent();
    const credential = randomBytes(32).toString("hex");
    const baseOptions = this.buildClientOptions(initialTarget?.sessionFile ?? sessionPath, bridgeEnvironment);
    const options = {
      ...baseOptions,
      cwd: root,
      env: {
        ...baseOptions.env,
        [vscodeAnnotationTokenEnvironmentKey]: credential,
      },
    };
    const runtime = this;
    const client = this.context.createClient(options, {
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
    this.annotationLaunch = { client, credential, cwd: root };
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
      }
      // Writer reservation and synchronous reset listeners can invalidate the selected launch.
      if ((await realpath(this.currentCwd)) !== root) throw new Error("Pi workspace changed during startup.");
      assertLaunchCurrent();
      if (this.disposed || this.client !== client) throw new Error("Pi startup was disposed or replaced.");
      await client.start();
      if (this.disposed || this.client !== client) throw new Error("Pi startup was disposed or replaced.");
      this.assertAdmitted();
      assertOwnership();
      await this.refreshState(true, false, initialTarget);
      assertOwnership();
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
    const invocation = this.context.resolveLaunch(this.resource);
    return {
      ...invocation,
      extensions: [
        this.bridgeExtensionPath,
        path.join(this.context.extensionRoot, "resources", "pi-read-only-gate.ts"),
        path.join(this.context.extensionRoot, "resources", "pi-control.ts"),
      ],
      sessionPath,
      approveProjectResources: this.context.projectResourcesApproved(),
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
      busy: Boolean(this.shell.isActive) || this.promptActive || Boolean(rpcState.isStreaming),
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
      this.queue.observe(queue);
    } else if (event.type === "message_start") {
      this.queue.confirmQueueStart(userMessageText(event));
    } else if (event.type === "agent_start") {
      this.updateState({ busy: true });
    } else if (event.type === "agent_settled") {
      this.promptActive = false;
      this.queue.settle();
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
      if (this.client) this.queue.recoverInterruptedQueue();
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

  private createSettledWaiter(timeoutMs?: number) {
    return waitForSessionSettlement(this.onEvent, timeoutMs);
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
    if (client) this.queue.recoverInterruptedQueue();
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

function stringField(record: Record<string, unknown>, key: string): string | undefined {
  return typeof record[key] === "string" ? record[key] : undefined;
}

function recordField(record: Record<string, unknown>, key: string): Record<string, unknown> | undefined {
  return isRecord(record[key]) ? record[key] : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function annotationTokenMatches(value: unknown, expected: string): boolean {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) return false;
  return timingSafeEqual(Buffer.from(value, "hex"), Buffer.from(expected, "hex"));
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
