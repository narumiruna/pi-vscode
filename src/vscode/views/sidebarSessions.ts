import { randomBytes, randomUUID } from "node:crypto";
import * as vscode from "vscode";
import type { Logger } from "../../logging";
import { externalOwnershipKey } from "../../pi/runtime";
import {
  emptySessionTitle,
  type InteractiveSessionSlots,
  type PiSessionSummary,
  SessionActivity,
  SessionAdmission,
  SessionNavigation,
  type SessionWriters,
  verifySessionWorkspace,
} from "../../pi/sessions";
import type { VscodeRuntime } from "../../runtimeHost";
import { parseSidebarSlashCommand } from "../../slashCommands";
import { requireTrustedFile } from "../../workspaceAccess";
import type { WorkspaceChangeTracker } from "./changeTracker";
import type { ExtensionUiDialogs } from "./extensionUiDialogs";
import type { SessionWindow } from "./sessionWindow";
import type { PiChatViewProvider } from "./sidebar";
import { isRecord } from "./sidebarHelpers";
import { patchRetainedTranscript } from "./sidebarTranscript";

interface ConversationView {
  readonly webview: vscode.Webview;
  readonly onDidDispose: vscode.Event<void>;
  readonly visible?: boolean;
  readonly onDidChangeVisibility?: vscode.Event<void>;
}

interface Entry {
  readonly id: string;
  readonly label: string;
  readonly runtime: VscodeRuntime;
  readonly controller: PiChatViewProvider;
  readonly tracker: WorkspaceChangeTracker;
  readonly activity: SessionActivity;
  readonly subscriptions: vscode.Disposable[];
  readonly admission: SessionAdmission;
  transport?: vscode.EventEmitter<unknown>;
  disposeView?: vscode.EventEmitter<void>;
  state?: Record<string, unknown>;
  composer: { text: string; revision: number };
  contextBlocked: boolean;
  composerContext: number;
  lastSessionFile: string | undefined;
  readonly pendingComposerUpdates: Record<string, unknown>[];
  readonly notices: Record<string, unknown>[];
  followingLatest: boolean;
  detailVisible: boolean;
  readonly cleanupUnverified: boolean;
  attempted: boolean;
  updatedAt: number;
  readonly closing?: Promise<void>;
}

export interface SidebarSessionServices {
  readonly context: vscode.ExtensionContext;
  readonly window: SessionWindow;
  readonly dialogs: ExtensionUiDialogs;
  readonly writers: SessionWriters;
  readonly slots: InteractiveSessionSlots;
  readonly logger: Logger;
  readonly revealEditorSession?: (sessionFile: string) => boolean;
  readonly createConversation: (runtime: VscodeRuntime, resource: vscode.Uri, label: string) => PiChatViewProvider;
}

/** Selection changes presentation, never the owner of an accepted operation. */
export class SidebarSessions
  extends SessionNavigation<Entry, { uri: vscode.Uri; root: string }>
  implements vscode.Disposable
{
  protected readonly entries = new Map<string, Entry>();
  protected selected: Entry;
  protected displayed: Entry;
  protected launcher: Entry | undefined;
  private launcherPromise: Promise<Entry> | undefined;
  private shutdownPromise: Promise<void> | undefined;
  private view: ConversationView | undefined;
  private viewSubscriptions: vscode.Disposable[] = [];
  protected generation = 0;
  private ready = false;
  protected disposed = false;
  private sequence = 0;
  private readonly recent: Entry[] = [];
  private autoRefreshPending = false;
  private autoRefreshRunning = false;
  private listSignature = "";

  public constructor(private readonly services: SidebarSessionServices) {
    super();
    const { runtime, controller } = services.window.sidebar;
    const admission = new SessionAdmission();
    admission.reserve(services.slots);
    this.selected = this.displayed = this.entry(runtime, controller, admission);
    services.window.navigation = this;
    this.selected.subscriptions.push(
      services.dialogs.addRuntime(runtime, this.selected.label),
      services.window.retain(this.selected),
    );
    this.recent.push(this.selected);
    services.context.subscriptions.push(
      vscode.workspace.onDidChangeWorkspaceFolders(() => this.checkLauncherWorkspace()),
    );
  }

  private entry(runtime: VscodeRuntime, controller: PiChatViewProvider, admission = new SessionAdmission()): Entry {
    const entry: Entry = {
      id: randomBytes(12).toString("hex"),
      label: `Sidebar session ${++this.sequence}`,
      runtime,
      controller,
      tracker: controller.changeTracker,
      activity: new SessionActivity(),
      subscriptions: [],
      admission,
      get closing() {
        return admission.closing;
      },
      get cleanupUnverified() {
        return admission.cleanupUnverified;
      },
      composer: { text: "", revision: 0 },
      contextBlocked: false,
      composerContext: 0,
      lastSessionFile: runtime.currentState.sessionFile,
      pendingComposerUpdates: [],
      notices: [],
      followingLatest: true,
      detailVisible: false,
      attempted: false,
      updatedAt: Date.now(),
    };
    controller.setSidebarSessions(this);
    controller.setSessionWindow(this.services.window);
    this.entries.set(entry.id, entry);
    entry.subscriptions.push(
      runtime.onDidChangeState(() => {
        this.reconcileComposerContext(entry);
        entry.activity.updateRuntime({
          busy: runtime.currentState.busy,
          pendingDialogs: runtime.hasPendingExtensionDialogs,
        });
        this.publishList();
      }),
      runtime.onEvent((event) => {
        admission.observe(event);
        entry.activity.updateRuntime({
          busy: runtime.currentState.busy,
          pendingDialogs: runtime.hasPendingExtensionDialogs,
        });
        this.publishList();
      }),
    );
    return entry;
  }

  public resolveWebviewView(view: ConversationView): void {
    for (const subscription of this.viewSubscriptions.splice(0)) subscription.dispose();
    for (const entry of this.entries.values()) this.detach(entry);
    this.view = view;
    this.ready = false;
    this.generation++;
    let htmlSet = false;
    for (const entry of this.entries.values()) {
      this.attach(entry, (html) => {
        if (!htmlSet) {
          htmlSet = true;
          view.webview.html = html;
        }
      });
    }
    this.viewSubscriptions.push(
      view.webview.onDidReceiveMessage((message) => {
        void this.receive(message).catch(() =>
          this.notice("The session action failed. Check the current session before trying again."),
        );
      }),
    );
    this.viewSubscriptions.push(
      view.onDidDispose(() => {
        if (this.view !== view) return;
        this.view = undefined;
        this.ready = false;
        for (const entry of this.entries.values()) this.detach(entry);
      }),
    );
    if (view.onDidChangeVisibility) this.viewSubscriptions.push(view.onDidChangeVisibility(() => this.publish()));
  }

  private detach(entry: Entry): void {
    entry.disposeView?.fire();
    entry.disposeView?.dispose();
    entry.transport?.dispose();
    entry.disposeView = undefined;
    entry.transport = undefined;
  }

  private attach(entry: Entry, setHtml?: (html: string) => void): void {
    const view = this.view;
    if (!view || entry.closing || entry.transport) return;
    entry.transport = new vscode.EventEmitter<unknown>();
    entry.disposeView = new vscode.EventEmitter<void>();
    const webview: vscode.Webview = {
      get options() {
        return view.webview.options;
      },
      set options(value) {
        view.webview.options = value;
      },
      get html() {
        return "";
      },
      set html(value: string) {
        setHtml?.(value);
      },
      cspSource: view.webview.cspSource,
      asWebviewUri: (uri) => view.webview.asWebviewUri(uri),
      onDidReceiveMessage: entry.transport.event,
      postMessage: async (message: unknown) => this.fromController(entry, message),
    };
    entry.controller.resolveConversationView({ webview, onDidDispose: entry.disposeView.event }, false);
    entry.transport.fire({ type: "ready" });
    entry.transport.fire({ type: "draftSelect", scope: entry === this.launcher ? "sessions" : "session" });
  }

  private fromController(entry: Entry, message: unknown): boolean {
    if (!isRecord(message) || this.disposed) return false;
    // Draft identity updates can arrive before the controller publishes its runtime state.
    this.reconcileComposerContext(entry);
    if (message.type === "state") {
      entry.state = message;
      this.publishList();
      if (entry === this.displayed) this.publish();
      return entry === this.displayed && this.ready;
    }
    if (message.type === "transcriptTailPatch") {
      const state = patchRetainedTranscript(entry.state, message);
      if (!state) return false;
      entry.state = state;
      if (entry !== this.displayed || !this.ready || !this.view) return false;
      const sidebar = { entryId: entry.id, bindingGeneration: this.generation };
      void this.view.webview.postMessage({ ...message, sidebar });
      return true;
    }
    if (
      message.type === "clearInput" &&
      !entry.contextBlocked &&
      message.expectedRevision === entry.composer.revision &&
      message.expectedText === entry.composer.text
    ) {
      entry.composer = { text: "", revision: entry.composer.revision + 1 };
      entry.contextBlocked = false;
    }
    if (entry !== this.displayed || !this.ready || !this.view) {
      if (message.type === "notice") {
        entry.notices.push(message);
        if (entry.notices.length > 8) entry.notices.shift();
      } else this.updateInactiveComposer(entry, message);
      return false;
    }
    void this.view.webview.postMessage({ ...message, sidebar: this.binding(entry) });
    return true;
  }

  private updateInactiveComposer(entry: Entry, message: Record<string, unknown>): void {
    if (
      !["setInput", "appendDraft", "restoreBranchDraft"].includes(String(message.type)) ||
      typeof message.text !== "string" ||
      message.text.length > 100_000
    )
      return;
    const { text, revision } = entry.composer;
    const unchanged =
      message.expectedRevision === undefined
        ? message.type === "setInput" || !text
        : message.expectedRevision === revision &&
          (message.expectedText === undefined || message.expectedText === text);
    if (!unchanged) return;
    if (message.type === "appendDraft" && message.recoveredDraftId) {
      // Attachment recovery still needs the renderer's guarded two-step handshake.
      if (entry.pendingComposerUpdates.length < 10) entry.pendingComposerUpdates.push(message);
      else {
        entry.notices.push({
          type: "notice",
          level: "warning",
          message: "Recovered text is still available under Restore drafts. Review it before resending.",
        });
        if (entry.notices.length > 8) entry.notices.shift();
      }
      return;
    }
    const next = message.type === "setInput" ? message.text : text + (text ? "\n\n" : "") + message.text;
    if (next.length <= 100_000) entry.composer = { text: next, revision: revision + 1 };
  }

  private flushPending(entry: Entry): void {
    if (!this.view || !this.ready || entry !== this.displayed) return;
    for (const message of [...entry.notices.splice(0), ...entry.pendingComposerUpdates.splice(0)])
      void this.view.webview.postMessage({ ...message, sidebar: this.binding(entry) });
  }

  private reconcileComposerContext(entry: Entry): void {
    const file = entry.runtime.currentState.sessionFile;
    // Keep the last actual file through disconnect; first startup/promotion is not replacement.
    if (!file || file === entry.lastSessionFile) return;
    if (entry.lastSessionFile) {
      entry.composerContext += 1;
      if (entry.composer.text) entry.contextBlocked = true;
    }
    entry.lastSessionFile = file;
  }

  private binding(entry: Entry) {
    this.reconcileComposerContext(entry);
    return {
      entryId: entry.id,
      bindingGeneration: this.generation,
      composerContext: entry.composerContext,
      view: entry === this.launcher ? "sessions" : "session",
      resultRevision: entry.activity.resultRevision,
      composer: { ...entry.composer, contextBlocked: entry.contextBlocked },
      canClose: entry !== this.launcher && !entry.runtime.ownsTerminal,
      canStart: !entry.attempted || entry === this.launcher,
    };
  }

  private liveTitle(entry: Entry): string {
    const { sessionFile, sessionId } = entry.runtime.currentState;
    const saved = this.summaries.find((summary) => summary.path === sessionFile && summary.sessionId === sessionId);
    return entry.controller.sessionTitle(saved?.title);
  }

  protected rows() {
    const live = [...this.entries.values()].filter((entry) => entry !== this.launcher && !entry.closing);
    const files = new Set(live.map((entry) => entry.runtime.currentState.sessionFile).filter(Boolean));
    return [
      ...live.map((entry) => ({
        id: entry.id,
        title: this.liveTitle(entry),
        updatedAt: entry.updatedAt,
        current: entry === this.selected,
        activity: entry.activity.status,
        unread: entry.activity.unread,
        sessionId: entry.runtime.currentState.sessionId ?? entry.id,
      })),
      ...this.summaries
        .filter((summary) => !files.has(summary.path))
        .map((summary) => ({
          id: summary.key,
          title: summary.title ?? emptySessionTitle,
          updatedAt: summary.updatedAt,
          current: false,
          activity: "idle",
          unread: false,
          sessionId: summary.sessionId,
        })),
    ];
  }

  protected publishList(): void {
    if (!this.ready || !this.view || this.disposed) return;
    const sessions = this.rows();
    const sidebar = { entryId: this.displayed.id, bindingGeneration: this.generation };
    const signature = JSON.stringify([sidebar, sessions]);
    if (signature === this.listSignature) return;
    this.listSignature = signature;
    // Background token deltas neither resend the same rows nor copy the active draft.
    void this.view.webview.postMessage({ type: "sidebarSessions", sessions, sidebar });
  }

  private publish(): void {
    const entry = this.displayed;
    if (!this.ready || !this.view || !entry.state || this.disposed) return;
    void this.view.webview.postMessage({ ...entry.state, sessions: this.rows(), sidebar: this.binding(entry) });
  }

  private async receive(input: unknown): Promise<void> {
    if (!isRecord(input) || this.disposed || !this.view) return;
    if (input.type === "ready") {
      const initialize = !this.ready;
      this.ready = true;
      // Synthetic controller readiness can run before the renderer can receive image payloads.
      this.displayed.controller.refreshView(true);
      this.displayed.controller.refreshSidebarDraft();
      this.flushPending(this.displayed);
      const entry = this.selected;
      if (
        initialize &&
        entry !== this.launcher &&
        !entry.runtime.currentState.connected &&
        !entry.runtime.currentState.busy
      )
        void this.connect(entry);
      return;
    }
    const entry = this.displayed;
    if (input.entryId !== entry.id || input.bindingGeneration !== this.generation) return;
    const { entryId: _entryId, bindingGeneration: _generation, composerContext, ...message } = input;
    this.reconcileComposerContext(entry);
    if (message.type === "focusSession") {
      if (this.view.visible !== false) this.selectedInSidebar();
      return;
    }
    if (message.type === "sidebarViewState") {
      if (
        typeof composerContext !== "number" ||
        !Number.isSafeInteger(composerContext) ||
        composerContext < 0 ||
        composerContext > entry.composerContext ||
        typeof message.text !== "string" ||
        message.text.length > 100_000 ||
        !Number.isSafeInteger(message.revision) ||
        (message.revision as number) < entry.composer.revision ||
        typeof message.followingLatest !== "boolean" ||
        typeof message.detailVisible !== "boolean"
      )
        return;
      // A late old-context report can retain text, but cannot authorize sending or clear a guard.
      if (composerContext !== entry.composerContext && !message.text) return;
      const wasBlocked = entry.contextBlocked;
      entry.composer = { text: message.text, revision: message.revision as number };
      if (composerContext !== entry.composerContext) entry.contextBlocked = true;
      else if (!message.text) entry.contextBlocked = false;
      entry.followingLatest = message.followingLatest;
      entry.detailVisible = message.detailVisible;
      if (wasBlocked !== entry.contextBlocked) this.publish();
      if (!message.text && entry === this.launcher) this.checkLauncherWorkspace();
      return;
    }
    if (message.type === "acknowledgeResult") {
      const history = entry.state?.history;
      if (
        entry !== this.launcher &&
        this.view.visible !== false &&
        entry.detailVisible &&
        entry.followingLatest &&
        isRecord(history) &&
        history.mode === "latest" &&
        !history.loading &&
        typeof message.revision === "number" &&
        entry.activity.acknowledge(message.revision)
      )
        this.publishList();
      return;
    }
    if (message.type === "draftSelect") {
      if (message.scope === "sessions") await this.showSessions();
      else if (message.scope === "session" && entry === this.launcher) this.display(this.selected);
      else entry.transport?.fire(message);
      return;
    }
    if (message.type === "switchRecentSession" && typeof message.id === "string") {
      const generation = this.generation;
      try {
        await this.select(message.id);
      } finally {
        // Rejected admission and editor reveal can leave this binding unchanged.
        if (this.displayed === entry && this.generation === generation)
          this.fromController(entry, { type: "sessionSwitchRejected" });
      }
      return;
    }
    if (message.type === "newSession") {
      await this.create();
      return;
    }
    if (message.type === "resumeSession") {
      await this.resume();
      return;
    }
    if (message.type === "refreshSessions") {
      await this.refresh();
      return;
    }
    if (message.type === "closeSidebarSession") {
      await this.close(entry);
      return;
    }
    if (
      ["send", "sendNewSession", "queueInstruction", "runBackground"].includes(String(message.type)) &&
      (entry.contextBlocked || composerContext !== entry.composerContext)
    ) {
      this.fromController(entry, { type: "sendRejected" });
      this.fromController(entry, {
        type: "notice",
        level: "warning",
        message: "Text was kept after the session changed. Verify the session, then clear the composer before sending.",
      });
      return;
    }
    if (message.type === "sendNewSession") {
      if (entry !== this.launcher || typeof message.text !== "string" || !Number.isSafeInteger(message.revision))
        return;
      let delegated = false;
      try {
        if (/^!!?/.test(message.text)) throw new Error("Open a session before running direct shell.");
        const command = parseSidebarSlashCommand(message.text);
        if (command && ["new", "resume", "settings", "extension-settings", "session"].includes(command.name)) {
          delegated = true;
          await entry.controller.receiveSidebarMessage({ ...message, type: "send" });
          return;
        }
        await this.admitLauncher(entry);
        // Capture the Sessions draft submission before selecting its new session-file owner.
        const submission = entry.controller.receiveSidebarMessage({ ...message, type: "send" });
        delegated = true;
        entry.transport?.fire({ type: "draftSelect", scope: "session" });
        this.display(entry);
        await submission;
      } finally {
        if (!delegated) this.fromController(entry, { type: "sendRejected" });
      }
      return;
    }
    if (
      entry === this.launcher &&
      ["reconnect", "pickModel", "pickComposerSettings", "setModel", "setThinking", "pickCommand", "compact"].includes(
        String(message.type),
      )
    ) {
      await this.admitLauncher(entry);
      entry.transport?.fire({ type: "draftSelect", scope: "session" });
      this.display(entry);
    }
    if (
      ["pickModel", "pickComposerSettings", "setModel", "setThinking", "pickCommand", "compact"].includes(
        String(message.type),
      ) &&
      !entry.runtime.currentState.connected
    )
      await this.connect(entry);
    if (
      entry === this.launcher &&
      !String(message.type).startsWith("draft") &&
      !String(message.type).startsWith("fileCompletion") &&
      ![
        "copyText",
        "showOutput",
        "inspectContext",
        "pickContext",
        "showMoreActions",
        "attachSelection",
        "attachFile",
        "attachCurrentFile",
        "attachDiagnostics",
        "attachImage",
        "pasteImage",
        "imageAssetEvicted",
        "imageAssetRejected",
        "attachTerminal",
        "clearAttachments",
        "removeAttachment",
      ].includes(String(message.type))
    ) {
      this.notice("Open a session before using this action.");
      return;
    }
    await entry.controller.receiveSidebarMessage(message);
    if (entry === this.launcher && (message.type === "clearAttachments" || message.type === "removeAttachment"))
      this.checkLauncherWorkspace();
  }

  public navigateFromComposer(command: "new" | "resume"): Promise<boolean> {
    return command === "new" ? this.create() : this.resume();
  }

  public acceptComposerSubmission(
    controller: PiChatViewProvider,
    expectedRevision: number,
    expectedText: string,
  ): void {
    const entry = this.find(controller);
    if (!entry || entry.closing) return;
    this.fromController(entry, { type: "clearInput", expectedRevision, expectedText });
  }

  public assertComposerContext(controller: PiChatViewProvider): void {
    const entry = this.find(controller);
    if (!entry) return;
    this.reconcileComposerContext(entry);
    if (entry.contextBlocked)
      throw new Error(
        "Text was kept after the session changed. Verify the session, then clear the composer before sending.",
      );
  }

  public revealConversation(controller: PiChatViewProvider): void {
    const entry = this.find(controller);
    if (entry && entry !== this.displayed) this.display(entry);
  }

  protected async connect(entry: Entry): Promise<void> {
    entry.attempted = true;
    await entry.controller.connectSidebarSession();
    if (!entry.runtime.currentState.connected) {
      const requestId = randomUUID();
      entry.activity.begin(requestId);
      entry.activity.finish(requestId, "failed", true);
      this.publishList();
      this.publish();
    }
  }

  protected override selectedInSidebar(): void {
    super.selectedInSidebar();
    this.services.window.selectSidebar(this.selected);
  }

  protected display(entry: Entry): void {
    if (this.disposed || entry.closing) return;
    this.displayed = entry;
    super.selectedInSidebar();
    if (entry !== this.launcher) {
      const index = this.recent.indexOf(entry);
      if (index >= 0) this.recent.splice(index, 1);
      this.recent.push(entry);
    }
    const previous = this.selected;
    if (entry !== this.launcher || previous.closing) this.selected = entry;
    this.services.window.selectSidebar(this.selected);
    if (this.selected !== previous || (entry === previous && entry.admission.admitted && !entry.attempted)) {
      void this.selected.runtime
        .saveRestoreReference()
        .catch(() => this.services.logger.record("warn", "cache-save", { result: "failed", category: "storage" }));
      void this.selected.controller.persistMessages();
    }
    this.generation++;
    this.publish();
    // Other entries can evict this controller's images from the shared renderer cache.
    entry.controller.refreshView(true);
    entry.controller.refreshSidebarDraft();
    this.flushPending(entry);
  }

  protected hasWorkspace(entry: Entry): boolean {
    const cwd = entry.runtime.currentCwd;
    return vscode.workspace.getWorkspaceFolder(vscode.Uri.file(cwd))?.uri.fsPath === cwd;
  }

  protected async workspace(entry = this.selected) {
    const selected = this.selected;
    const cwd = entry.runtime.currentCwd;
    const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(cwd));
    if (folder?.uri.scheme !== "file") throw new Error("A file-backed workspace is required.");
    requireTrustedFile(folder.uri);
    const root = await verifySessionWorkspace(cwd, folder.uri.fsPath, () => {
      requireTrustedFile(folder.uri);
      if (
        this.disposed ||
        this.selected !== selected ||
        entry.runtime.currentCwd !== cwd ||
        vscode.workspace.getWorkspaceFolder(folder.uri)?.uri.toString() !== folder.uri.toString()
      )
        throw new Error("Pi workspace changed.");
    });
    return { uri: folder.uri, root };
  }

  // Only a new, context-free conversation may fall back after its predecessor's folder was removed.
  private async freshWorkspace() {
    if (this.hasWorkspace(this.selected)) return this.workspace();
    const uri = vscode.workspace.workspaceFolders?.find((folder) => folder.uri.scheme === "file")?.uri;
    if (!uri) throw new Error("A file-backed workspace is required.");
    requireTrustedFile(uri);
    const root = await verifySessionWorkspace(uri.fsPath, uri.fsPath, () => {
      requireTrustedFile(uri);
      if (this.disposed || vscode.workspace.getWorkspaceFolder(uri)?.uri.toString() !== uri.toString())
        throw new Error("Pi workspace changed.");
    });
    return { uri, root };
  }

  private async make(
    summary?: PiSessionSummary,
    admission = new SessionAdmission(),
    binding?: { uri: vscode.Uri; root: string },
  ): Promise<Entry> {
    let runtime: VscodeRuntime | undefined;
    let controller: PiChatViewProvider | undefined;
    let entry: Entry | undefined;
    let warningSubscription: vscode.Disposable | undefined;
    try {
      const workspace = binding ?? (await this.freshWorkspace());
      if (this.disposed) throw new Error("Sidebar sessions are closing.");
      runtime = this.services.window.createRuntime(this.services.context, this.services.logger, {
        sidebarSession: true,
        isAdmitted: () => admission.admitted,
        editorWorkspace: workspace,
        sessionWriters: this.services.writers,
        ...(summary ? { initialSession: { file: summary.path, sessionId: summary.sessionId || undefined } } : {}),
      });
      // Observe cleanup before any factory or registration can fail, through the end of shutdown.
      warningSubscription = runtime.onEvent((event) => admission.observe(event));
      controller = this.services.createConversation(runtime, workspace.uri, "Sidebar session");
      entry = this.entry(runtime, controller, admission);
      entry.subscriptions.push(this.services.dialogs.addRuntime(runtime, entry.label));
      if (admission.admitted) entry.subscriptions.push(this.services.window.retain(entry, workspace.root));
      this.attach(entry);
      return entry;
    } catch (error) {
      // entry() can fail after inserting its partially initialized entry.
      entry ??= [...this.entries.values()].find((candidate) => candidate.runtime === runtime);
      if (entry) await this.stop(entry);
      else
        await admission.close({
          shutdown: () => runtime?.shutdown(),
          dispose: () => {
            controller?.dispose();
            controller?.changeTracker.dispose();
          },
          warn: () => this.warnCleanupUnverified(),
        });
      throw error;
    } finally {
      warningSubscription?.dispose();
    }
  }

  protected async openSession(summary?: PiSessionSummary): Promise<Entry> {
    const admission = new SessionAdmission();
    const workspace = await admission.admit(
      this.services.slots,
      () => (summary ? this.workspace() : this.freshWorkspace()),
      {
        generation: () => this.generation,
      },
    );
    return this.make(summary, admission, workspace);
  }

  private async admitLauncher(entry: Entry): Promise<void> {
    await entry.admission.admit(this.services.slots, () => this.workspace(entry), {
      generation: () => this.generation,
      activate: (workspace) => this.activateLauncher(entry, workspace.root),
    });
  }

  private activateLauncher(entry: Entry, root: string): void {
    if (this.launcher !== entry || this.disposed) throw new Error("The session composer changed.");
    entry.subscriptions.push(this.services.window.retain(entry, root));
    this.launcher = undefined;
  }

  public isLauncher(controller: PiChatViewProvider): boolean {
    return this.launcher?.controller === controller;
  }

  public isSelected(controller: PiChatViewProvider): boolean {
    return this.selected.controller === controller && !this.selected.closing;
  }

  /** After the last close, a command can use the empty composer without starting a spare process. */
  public ensureSelection(): void {
    if (this.disposed || this.selected.closing) throw new Error("The Pi session is closing.");
    if (this.selected !== this.launcher) return;
    const entry = this.selected;
    const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(entry.runtime.currentCwd));
    requireTrustedFile(folder?.uri);
    if (folder?.uri.fsPath !== entry.runtime.currentCwd)
      throw new Error("Restore the original workspace folder or clear the Sessions composer.");
    entry.admission.reserve(this.services.slots, () => this.activateLauncher(entry, entry.runtime.currentCwd));
    entry.transport?.fire({ type: "draftSelect", scope: "session" });
    this.display(entry);
  }

  public async recoverTerminal(): Promise<void> {
    if (this.services.context.workspaceState.get(externalOwnershipKey) === undefined) return;
    const admission = new SessionAdmission();
    const workspace = await admission.admit(
      this.services.slots,
      async () => (await this.services.window.terminalWorkspace(this.services.context)) ?? this.workspace(),
      { generation: () => this.generation },
    );
    const entry = await this.make(undefined, admission, workspace);
    try {
      await entry.runtime.initializeControlOwnership();
      if (!entry.runtime.ownsTerminal) throw new Error("Wait for the terminal session to finish closing.");
    } catch (error) {
      await this.stop(entry);
      throw error;
    }
    this.display(entry);
    await entry.controller.returnFromTerminal();
  }

  private checkLauncherWorkspace(): void {
    void this.replaceOrphanedLauncher().catch(() => this.notice("Open a trusted folder to start a Pi session."));
  }

  private async replaceOrphanedLauncher(): Promise<void> {
    const previous = this.launcher;
    if (!previous) return;
    const canReplace = () =>
      !this.disposed &&
      previous === this.launcher &&
      !previous.closing &&
      !previous.composer.text &&
      !previous.controller.hasPendingContext &&
      !this.hasWorkspace(previous);
    if (!canReplace()) return;
    const workspace = await this.freshWorkspace();
    if (!canReplace()) return;
    const replacement = await this.make(undefined, new SessionAdmission(), workspace);
    if (!canReplace()) return this.stop(replacement);

    // Never move drafts, attachments or accepted work between roots, or take focus from an editor tab.
    this.launcher = replacement;
    const selected = this.selected === previous;
    if (selected) {
      this.selected = this.services.window.sidebar = replacement;
      this.summaries = [];
    }
    replacement.transport?.fire({ type: "draftSelect", scope: "sessions" });
    if (this.displayed === previous) {
      this.displayed = replacement;
      this.generation++;
      this.publish();
    }
    await this.stop(previous);
    if (selected) await this.refresh();
    else this.publishList();
  }

  private async ensureLauncher(): Promise<Entry> {
    if (this.launcher && !this.hasWorkspace(this.launcher)) await this.replaceOrphanedLauncher();
    if (!this.launcher) {
      this.launcherPromise ??= this.make();
      try {
        this.launcher = await this.launcherPromise;
        this.launcher.transport?.fire({ type: "draftSelect", scope: "sessions" });
      } finally {
        this.launcherPromise = undefined;
      }
    }
    return this.launcher;
  }

  public async showSessions(): Promise<void> {
    const launcher = await this.ensureLauncher();
    this.display(launcher);
    await this.refresh();
  }

  protected async startSelected(workspace: { uri: vscode.Uri }): Promise<void> {
    await this.selected.runtime.ensureStarted(workspace.uri);
  }

  protected revealEditorSession(file: string): boolean {
    return this.services.revealEditorSession?.(file) ?? false;
  }

  protected focusSidebar(): Thenable<unknown> {
    return vscode.commands.executeCommand("pi.chatView.focus");
  }

  protected async pickSession(): Promise<string | undefined> {
    const text = (value: string) =>
      value
        .replace(/[\p{Cc}\p{Cf}]/gu, " ")
        .replace(/\$\(/g, "＄(")
        .slice(0, 256);
    const choices = this.rows().map((row) => ({
      label: text(row.title),
      description: text(
        `${row.current ? "Current · " : ""}${row.activity}${row.unread ? " · Unread result" : ""} · ${row.sessionId}`,
      ),
      id: row.id,
    }));
    const choice = await vscode.window.showQuickPick(choices, {
      title: "Switch Pi Session",
      matchOnDescription: true,
    });
    return choice && choices.includes(choice) ? choice.id : undefined;
  }

  protected async pickFile(): Promise<string | undefined> {
    const selection = await vscode.window.showOpenDialog({
      title: "Resume Pi Session",
      canSelectFiles: true,
      canSelectFolders: false,
      canSelectMany: false,
      filters: { "Pi sessions": ["jsonl"] },
    });
    return selection?.[0]?.fsPath;
  }

  public requestStarted(controller: PiChatViewProvider, requestId: string): void {
    const entry = this.find(controller);
    if (entry) {
      entry.attempted = true;
      entry.updatedAt = Date.now();
      entry.activity.begin(requestId);
    }
    this.publishList();
  }

  public requestFinished(
    controller: PiChatViewProvider,
    requestId: string,
    outcome: "completed" | "failed" | "stopped",
    result: boolean,
  ): void {
    const entry = this.find(controller);
    if (entry) {
      entry.updatedAt = Date.now();
      entry.activity.finish(requestId, outcome, result);
    }
    this.publishList();
    this.publish();
    this.scheduleSavedSessionRefresh();
  }

  private scheduleSavedSessionRefresh(): void {
    if (this.disposed) return;
    this.autoRefreshPending = true;
    if (this.autoRefreshRunning) return;
    this.autoRefreshRunning = true;
    setImmediate(() => {
      void this.runSavedSessionRefresh();
    });
  }

  private async runSavedSessionRefresh(): Promise<void> {
    try {
      while (this.autoRefreshPending && !this.disposed) {
        this.autoRefreshPending = false;
        try {
          await this.refresh();
        } catch {
          this.services.logger.record("warn", "history-refresh", { result: "failed" });
        }
      }
    } finally {
      this.autoRefreshRunning = false;
    }
  }

  private find(controller: PiChatViewProvider): Entry | undefined {
    return [...this.entries.values()].find((entry) => entry.controller === controller);
  }

  private close(entry: Entry): Promise<void> {
    return entry.admission.requestClose({
      isCurrent: () =>
        !this.disposed &&
        !entry.runtime.ownsTerminal &&
        this.displayed === entry &&
        this.entries.get(entry.id) === entry,
      hasRecovery: () => entry.controller.hasProtectedSidebarRecovery,
      confirm: async () => {
        const answer = await vscode.window.showWarningMessage(
          "Close this Sidebar session? Its work stops and unsent memory-only text and attachments are discarded. Saved Pi history remains. Inspect remaining processes if cleanup is uncertain.",
          { modal: true },
          "Close Session",
        );
        if (answer !== "Close Session") return false;
        if (this.recent.length === 1) {
          const launcher = await this.ensureLauncher();
          if (launcher.runtime.currentCwd === entry.runtime.currentCwd) await this.refresh();
          else this.summaries = [];
        }
        return true;
      },
      stop: async () => {
        const closing = this.stop(entry);
        this.recent.splice(this.recent.indexOf(entry), 1);
        const next = this.recent.at(-1) ?? this.launcher;
        if (next) this.display(next);
        if (next === this.launcher) this.checkLauncherWorkspace();
        await closing;
        this.publish();
      },
    });
  }

  private stop(entry: Entry): Promise<void> {
    return entry.admission.close({
      shutdown: () => entry.runtime.shutdown(),
      dispose: () => {
        this.detach(entry);
        entry.controller.dispose();
        entry.tracker.dispose();
        for (const subscription of entry.subscriptions) subscription.dispose();
      },
      forget: () => this.entries.delete(entry.id),
      warn: () => this.warnCleanupUnverified(),
    });
  }

  private warnCleanupUnverified(): void {
    this.notice(
      "Session cleanup is unverified. Inspect residual processes, then reload before conflicting work. Its slot and session file remain reserved.",
    );
  }

  private notice(message: string): void {
    if (this.view && this.ready)
      void this.view.webview.postMessage({
        type: "notice",
        message,
        level: "warning",
        sidebar: this.binding(this.displayed),
      });
  }

  public shutdown(): Promise<void> {
    if (!this.shutdownPromise) this.shutdownPromise = this.stopAll();
    return this.shutdownPromise;
  }

  private async stopAll(): Promise<void> {
    this.disposed = true;
    await this.launcherPromise?.catch(() => {});
    await Promise.allSettled([...this.entries.values()].map((entry) => this.stop(entry)));
    for (const subscription of this.viewSubscriptions.splice(0)) subscription.dispose();
  }

  public dispose(): void {
    void this.shutdown();
  }
}
