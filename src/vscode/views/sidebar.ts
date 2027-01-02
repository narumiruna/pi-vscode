import { randomUUID } from "node:crypto";
import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import * as vscode from "vscode";
import { formatBashExecutionText, parseBashResultView, parseComposerInput } from "../../directShell";
import { ImageAssetCache, ImageAssetDeliveryTracker } from "../../imageAssets";
import {
  type LogEvent,
  type Logger,
  type LogMetadata,
  nullLogger,
  safeErrorCategory,
  safeErrorCode,
} from "../../logging";
import { escapeHtml, MarkdownRenderer } from "../../markdown";
import type { PiRpcEvent, PiRpcImage } from "../../pi/rpc";
import { runtimeSessionIdentityChanged } from "../../pi/runtime";
import {
  ConversationRequestGate,
  ConversationRequestLifecycle,
  type ConversationRequestOrigin,
  ConversationSideEffectTracker,
  conversationRequestBehavior,
  deleteConversationWithTrashFallback,
  ExclusiveOperationGate,
  emptySessionTitle,
  listRecentPiSessions,
  normalizeSessionTitle,
  type PiSessionSummary,
  piSessionKey,
  type RequestFailure,
  SessionDispatch,
  shouldTrackConversationChanges,
  userMessageTitle,
} from "../../pi/sessions";
import { type AgentRequestPolicy, buildAgentPrompt, type ChatReferenceContext } from "../../prompts";
import type { VscodeRuntime } from "../../runtimeHost";
import { discoverSlashCommands, parseSidebarSlashCommand } from "../../slashCommands";
import { type EditProposalInput, EditProposalWorkflow } from "../../workflows/editProposals";
import type { CheckpointStatus, TrackedFileChange } from "../../workspace/checkpoints";
import { BackgroundAgentManager } from "./backgroundAgents";
import { WorkspaceChangeTracker } from "./changeTracker";
import type {
  ConversationRequestOptions,
  PiEditorConversationController,
  PreparedEditorRequestOptions,
} from "./conversationController";
import {
  type ConversationHistoryPage,
  ConversationHistoryPages,
  type ConversationHistoryWindow,
  emptyConversationHistory,
  historyRequestIsCurrent,
} from "./conversationHistory";
import { isSessionDraftMessage, SessionDraftController } from "./sessionDraftController";
import { SessionDraftStore } from "./sessionDraftStore";
import { SessionWindow } from "./sessionWindow";
import { SidebarAssistantStream } from "./sidebarAssistantStream";
import {
  resolveSidebarQueueSubmission,
  resolveSidebarSubmissionText,
  SidebarAttachmentManager,
} from "./sidebarAttachments";
import { SidebarExtensionUi } from "./sidebarExtensionUi";
import { SidebarFileCompletion } from "./sidebarFileCompletion";
import {
  boundToolText,
  convertPiMessages,
  extractToolText,
  formatError,
  indexTextHistory,
  isRecord,
  isWebviewMessage,
  modelSupportsImages,
  restoreMessages,
  safeJson,
  shouldPostActionErrorNotice,
  stringValue,
  type TextHistoryIndex,
  toolOperationSummary,
  type WebviewMessage,
} from "./sidebarHelpers";
import { getSidebarHtml } from "./sidebarHtml";
import type { SidebarSessions } from "./sidebarSessions";
import {
  contextTranscriptAttachment,
  historySyncFailureState,
  limitSidebarMessages,
  maxToolOutputCharacters,
  persistableSidebarMessages,
  runtimeNoticeSummary,
  type SidebarMessage,
  shortTranscriptLabel,
  sidebarMessagesForWebview,
  type ToolActivity,
  type TranscriptAttachment,
} from "./sidebarState";
import { assistantTextTail, type TranscriptTailPatch } from "./sidebarTranscript";
import { WorkflowDocuments } from "./workflowUi";

const viewId = "pi.chatView";
const storageKey = "pi.sidebar.messages.v1";
const maxMessages = 100;
const maxStoredCharacters = 250_000;
const maxInputCharacters = 100_000;
const maxAttachedCharacters = 200_000;
const maxTotalContextCharacters = 400_000;
const maxAttachments = 8;
const maxImageAttachments = 5;
const maxImageBytes = 5 * 1024 * 1024;
const maxImageAssetCacheBytes = 25 * 1024 * 1024;
const maxImageAssets = 100;
interface ConversationView {
  readonly webview: vscode.Webview;
  title?: string;
  readonly onDidDispose: vscode.Event<void>;
}

interface ConversationSurface {
  readonly reveal: () => void | Promise<void>;
  readonly resource: vscode.Uri;
  readonly label?: string;
}

interface QueuedTranscriptPresentation {
  readonly id: string;
  readonly message: SidebarMessage;
}

export function registerPiSidebar(
  context: vscode.ExtensionContext,
  runtime: VscodeRuntime,
  logger: Logger = nullLogger,
  sessions?: SessionWindow,
): PiChatViewProvider {
  const window = sessions ?? new SessionWindow();
  const backgroundAgents = new BackgroundAgentManager(context);
  const changeTracker = new WorkspaceChangeTracker();
  const drafts = new SessionDraftStore(context.workspaceState, () => window.current.controller.reportDraftFailure());
  const provider = new PiChatViewProvider(context, runtime, changeTracker, backgroundAgents, logger, undefined, drafts);
  window.selectSidebar({ runtime, controller: provider });
  if (!sessions) context.subscriptions.push(changeTracker, provider, window.retain(window.sidebar));
  const current = () => window.forCommand().controller;
  context.subscriptions.push(
    backgroundAgents,
    vscode.workspace.registerTextDocumentContentProvider("pi-checkpoint", {
      provideTextDocumentContent: (uri) => window.checkpointContent(uri),
    }),
    vscode.window.registerWebviewViewProvider(
      viewId,
      {
        resolveWebviewView: (view) => window.sidebar.controller.resolveWebviewView(view),
      },
      {
        webviewOptions: { retainContextWhenHidden: true },
      },
    ),
    vscode.commands.registerCommand("pi.openChat", () => window.sidebar.controller.showSessions()),
    vscode.commands.registerCommand("pi.askSelection", () => current().attachSelection()),
    vscode.commands.registerCommand("pi.switchSession", () => window.sidebar.controller.quickSwitchSession()),
    vscode.commands.registerCommand("pi.previousSession", () => window.sidebar.controller.cycleSession(-1)),
    vscode.commands.registerCommand("pi.nextSession", () => window.sidebar.controller.cycleSession(1)),
    vscode.commands.registerCommand("pi.reloadResources", () => current().reloadResources()),
    vscode.commands.registerCommand("pi.restartResources", () => current().restartSessionProcess()),
    vscode.commands.registerCommand("pi.browseSessionTree", () => current().browseSessionTree()),
    vscode.commands.registerCommand("pi.returnFromTerminal", () => window.returnFromTerminal()),
  );
  return provider;
}

export class PiChatViewProvider
  implements vscode.WebviewViewProvider, vscode.Disposable, PiEditorConversationController
{
  private readonly disposables: vscode.Disposable[] = [];
  private readonly markdownRenderer = new MarkdownRenderer();
  private view: ConversationView | undefined;
  public readonly draftStore: SessionDraftStore;
  private sessionWindow?: SessionWindow;
  private webviewReady = false;
  private disposed = false;
  private pendingNavigation: "showSessionDetail" | "showSessionsLayer" | undefined;
  private readonly pendingNotices: {
    readonly message: string;
    readonly level: "info" | "warning" | "error";
    readonly outputAvailable: boolean;
  }[] = [];
  private messages: SidebarMessage[];
  private tools: ToolActivity[] = [];
  private readonly extensionUi = new SidebarExtensionUi();
  private changes: TrackedFileChange[] = [];
  private readonly proposals: EditProposalWorkflow;
  private readonly imageAssets = new ImageAssetCache({
    maxImageBytes,
    maxTotalBytes: maxImageAssetCacheBytes,
    maxAssets: maxImageAssets,
  });
  private readonly imageAssetDelivery = new ImageAssetDeliveryTracker();
  private readonly attachments: SidebarAttachmentManager;
  private readonly fileCompletion: SidebarFileCompletion;
  private readonly drafts: SessionDraftController;
  private preparedEditorRequest:
    | {
        readonly id: string;
        readonly request: string;
        readonly referenceIds: readonly string[];
        readonly options: PreparedEditorRequestOptions;
        session: { sessionId?: string; sessionFile?: string };
      }
    | undefined;
  private readonly requestGate = new ConversationRequestGate();
  private readonly backgroundSubmissionGate = new ExclusiveOperationGate(
    "A background or worktree agent is already starting. Wait for it to finish starting before submitting another one.",
  );
  private readonly requestLifecycle = new ConversationRequestLifecycle();
  private status = "Ready";
  private trackCurrentRequestChanges = false;
  private checkpointSettlement: Promise<void> | undefined;
  private checkpointOwner: (() => boolean) | undefined;
  private readonly currentRequestSideEffects = new ConversationSideEffectTracker(this.requestLifecycle);
  private historyRecoveryAvailable = false;
  private retryRequest:
    | {
        readonly request: string;
        readonly contexts: readonly ChatReferenceContext[];
        readonly images: readonly PiRpcImage[];
        readonly resource?: vscode.Uri;
        readonly instructions?: string;
        readonly policy?: AgentRequestPolicy;
        readonly transcriptAttachments: readonly TranscriptAttachment[];
      }
    | undefined;
  private assistantStream: SidebarAssistantStream | undefined;
  private streamSessionIdentity: string;
  private firstMessageTitle?: string;
  private historySyncRevision = 0;
  private readonly historyPages = new ConversationHistoryPages();
  private historyWindow: ConversationHistoryWindow = emptyConversationHistory();
  private historyAvailable = false;
  private historyLoading = false;
  private characterBudgetDeferred = false;
  private readonly queuedTranscriptPresentations = new Map<string, QueuedTranscriptPresentation>();
  private renderTimer: NodeJS.Timeout | undefined;
  private fullStatePending = false;
  private transcriptRevision = 0;
  private lastTranscript: { messages: readonly SidebarMessage[]; tailHtml: string } | undefined;
  private foregroundCancellable = false;
  private readonly dispatch = new SessionDispatch(this.requestLifecycle);
  private noticeRevision = 0;
  private recentSessions: PiSessionSummary[] = [];
  private sessionRefreshRevision = 0;
  private readonly sessionNavigationGate = new ExclusiveOperationGate("A session switch is already pending.");
  private sessionCycle: readonly PiSessionSummary[] = [];
  private sessionCycleOrigin = "";
  private sessionCycleIdentity = "";
  private cyclingSession = false;
  private sidebarSessions: SidebarSessions | undefined;

  public constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly runtime: VscodeRuntime,
    public readonly changeTracker: WorkspaceChangeTracker,
    public readonly backgroundAgents: BackgroundAgentManager,
    private readonly logger: Logger = nullLogger,
    private readonly surface?: ConversationSurface,
    draftStore?: SessionDraftStore,
  ) {
    this.proposals = new EditProposalWorkflow(
      () => this.postState(),
      (message, level) => this.postNotice(message, level),
    );
    this.attachments = new SidebarAttachmentManager({
      maxAttachments,
      maxImageAttachments,
      maxImageBytes,
      maxAttachedCharacters,
      maxTotalContextCharacters,
      imageAssets: this.imageAssets,
      onChange: () => {
        const prepared = this.preparedEditorRequest;
        if (prepared && !prepared.referenceIds.every((id) => this.attachments.values.some((item) => item.id === id)))
          this.preparedEditorRequest = undefined;
        this.postState();
      },
      onNotice: (message, level) => this.postNotice(message, level),
    });
    this.fileCompletion = new SidebarFileCompletion({
      cwd: () => this.runtime.currentCwd,
      session: () => `${this.runtime.currentState.sessionId ?? ""}:${this.runtime.currentState.sessionFile ?? ""}`,
      attachments: this.attachments,
      post: (message) => this.postMessage(message),
      onSupportChange: () => this.postState(),
    });
    this.draftStore = draftStore ?? new SessionDraftStore(context.workspaceState, () => this.reportDraftFailure());
    this.drafts = new SessionDraftController(
      this.draftStore,
      () => this.runtime.currentState.sessionFile,
      (message) => this.postMessage(message),
      async () =>
        (await vscode.window.showWarningMessage(
          "Enable text draft recovery for this workspace? VS Code workspaceState will retain non-secret composer text for this workspace, without Settings Sync. VS Code manages its storage location. Limits: 50,000 characters per draft, 20 drafts, 250,000 total characters, seven days. Attachments and extension dialogs are not saved. Remote draft updates pass through the workspace Extension Host; they are not model requests. Checked desktop builds use local profile storage; checked web-remote builds use browser workspace storage. Other remote layouts remain unverified. Discard cannot securely erase backups. Do not enter credentials.",
          { modal: true },
          "Enable Draft Recovery",
        )) === "Enable Draft Recovery",
    );
    this.messages = this.surface
      ? []
      : restoreMessages(context.workspaceState.get<unknown>(storageKey), maxMessages, maxStoredCharacters);
    this.streamSessionIdentity = JSON.stringify([runtime.currentState.sessionFile, runtime.currentState.sessionId]);
    this.disposables.push(
      changeTracker.onDidInvalidateCheckpoints(() => {
        this.changes = changeTracker.changes;
        this.scheduleState();
      }),
      runtime.onEvent((event) => this.handleRuntimeEvent(event)),
      runtime.onDidChangeState(() => {
        this.drafts.refresh();
        const prepared = this.preparedEditorRequest;
        if (prepared) {
          const state = this.runtime.currentState;
          if (runtimeSessionIdentityChanged(prepared.session, state)) this.preparedEditorRequest = undefined;
          else
            prepared.session = {
              sessionId: state.sessionId ?? prepared.session.sessionId,
              sessionFile: state.sessionFile ?? prepared.session.sessionFile,
            };
        }
        const identity = JSON.stringify([runtime.currentState.sessionFile, runtime.currentState.sessionId]);
        if (identity !== this.streamSessionIdentity) {
          if (!this.cyclingSession) this.sessionCycle = [];
          if (this.assistantStream)
            this.messages = this.messages.filter((message) => message.id !== this.assistantStream?.id);
          this.assistantStream = undefined;
          this.clearToolMessages();
          this.invalidateHistory();
          this.historyWindow = emptyConversationHistory();
          this.historyAvailable = false;
          this.historyLoading = false;
          this.streamSessionIdentity = identity;
          this.firstMessageTitle = undefined;
          // Deferral belongs to the old session's turn, not the new one.
          this.characterBudgetDeferred = false;
        }
        if (!this.runtime.currentState.connected) {
          // A timeout-driven disconnect does not forward process_exit.
          this.characterBudgetDeferred = false;
          this.messages = limitSidebarMessages(this.messages, maxMessages, maxStoredCharacters);
        }
        this.scheduleState();
      }),
      backgroundAgents.onDidChange(() => this.scheduleState()),
    );
  }

  public setSidebarSessions(sessions: SidebarSessions): void {
    this.sidebarSessions = sessions;
  }

  public receiveSidebarMessage(message: unknown): Promise<void> {
    return this.drafts.runMessage(message, () => this.handleMessage(message));
  }

  public refreshSidebarDraft(): void {
    this.drafts.ready();
  }

  public sessionTitle(savedTitle?: string): string {
    const name = normalizeSessionTitle(this.runtime.currentState.sessionName);
    return name ?? savedTitle ?? this.firstMessageTitle ?? emptySessionTitle;
  }

  public get hasProtectedSidebarRecovery(): boolean {
    return this.changeTracker.hasProtectedRecovery;
  }

  public get hasPendingContext(): boolean {
    return !!this.attachments.values.length || !!this.preparedEditorRequest;
  }

  public connectSidebarSession(): Promise<void> {
    return this.initializeRuntime();
  }

  public resolveWebviewView(webviewView: ConversationView): void {
    if (this.sidebarSessions) this.sidebarSessions.resolveWebviewView(webviewView);
    else this.resolveConversationView(webviewView);
  }

  public resolveConversationView(webviewView: ConversationView, initialize = true): void {
    this.view = webviewView;
    this.webviewReady = false;
    this.drafts.beginView();
    this.imageAssetDelivery.reset();
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, "out", "rich-content")],
    };
    const assets = vscode.Uri.joinPath(this.context.extensionUri, "out", "rich-content");
    webviewView.webview.html = getSidebarHtml(
      maxInputCharacters,
      maxImageBytes,
      {
        source: webviewView.webview.cspSource,
        script: webviewView.webview.asWebviewUri(vscode.Uri.joinPath(assets, "rich-content.js")).toString(),
        mermaidScript: webviewView.webview.asWebviewUri(vscode.Uri.joinPath(assets, "mermaid.js")).toString(),
        style: webviewView.webview.asWebviewUri(vscode.Uri.joinPath(assets, "rich-content.css")).toString(),
      },
      Boolean(this.surface && !this.sidebarSessions),
    );
    if (this.surface && !this.sidebarSessions) this.pendingNavigation = "showSessionDetail";

    const messageListener = webviewView.webview.onDidReceiveMessage((message) => {
      if (this.view === webviewView) void this.drafts.runMessage(message, () => this.handleMessage(message));
    });
    const viewListener = webviewView.onDidDispose(() => {
      messageListener.dispose();
      viewListener.dispose();
      if (this.view === webviewView) {
        this.fileCompletion.cancel();
        this.drafts.endView();
        this.view = undefined;
        this.webviewReady = false;
        this.lastTranscript = undefined;
        this.pendingNavigation = undefined;
      }
    });
    this.disposables.push(messageListener, viewListener);
    this.postState();
    if (initialize) void this.initializeRuntime();
  }

  public dispose(): void {
    this.disposed = true;
    this.dispatch.invalidate();
    this.changeTracker.cancelPendingSettlement();
    this.invalidateHistory();
    this.sessionRefreshRevision += 1;
    this.sessionCycle = [];
    this.clearToolMessages();
    this.webviewReady = false;
    this.pendingNavigation = undefined;
    this.pendingNotices.splice(0);
    this.preparedEditorRequest = undefined;
    if (this.renderTimer) {
      clearTimeout(this.renderTimer);
      this.renderTimer = undefined;
    }
    for (const disposable of this.disposables.splice(0)) {
      disposable.dispose();
    }
    this.proposals.clear();
    this.queuedTranscriptPresentations.clear();
    this.extensionUi.clear();
    this.fileCompletion.dispose();
    this.drafts.endView();
    this.attachments.dispose();
    this.imageAssets.clear();
  }

  public refreshView(resetImageDelivery = false): void {
    if (this.disposed) return;
    if (resetImageDelivery) this.imageAssetDelivery.reset();
    this.postState();
  }

  public setSessionWindow(window: SessionWindow): void {
    this.sessionWindow = window;
  }

  public reportDraftFailure(): void {
    this.logger.record("warn", "cache-save", { result: "failed", category: "storage" });
    this.postNotice(
      "Draft storage failed. Recent text or discard actions may not survive reload. Do not rely on recovery.",
      "warning",
      true,
    );
  }

  private async reveal(): Promise<void> {
    if (this.sessionWindow && this.sessionWindow.current.controller !== this) return;
    this.sidebarSessions?.revealConversation(this);
    if (this.surface) await this.surface.reveal();
    else await vscode.commands.executeCommand(`${viewId}.focus`);
  }

  public async showSessions(): Promise<void> {
    if (this.sidebarSessions) {
      await vscode.commands.executeCommand(`${viewId}.focus`);
      await this.sidebarSessions.showSessions();
      return;
    }
    await this.reveal();
    this.navigate(this.surface ? "showSessionDetail" : "showSessionsLayer");
  }

  public async attachSelection(): Promise<void> {
    if (this.disposed) return;
    this.fileCompletion.cancel();
    // Capture the editor snapshot before view focus can change the active editor.
    this.attachments.attachSelection();
    await this.reveal();
    if (!this.disposed) this.navigate("showSessionDetail");
  }

  public async prepareEditorRequest(
    request: string,
    contexts: readonly ChatReferenceContext[],
    options: PreparedEditorRequestOptions,
  ): Promise<void> {
    if (this.disposed) return;
    if (options.policy !== "read-only" || !contexts.length)
      throw new Error("Editor actions require a read-only request and a selection reference.");
    this.fileCompletion.cancel();
    this.preparedEditorRequest = undefined;
    const ids = contexts.map((context) => this.attachments.attachReference(context, options.resource));
    if (ids.every((id): id is string => typeof id === "string")) {
      this.preparedEditorRequest = {
        id: randomUUID(),
        request,
        referenceIds: ids,
        options: { ...options },
        session: {
          sessionId: this.runtime.currentState.sessionId,
          sessionFile: this.runtime.currentState.sessionFile,
        },
      };
    }
    this.postState();
    await this.reveal();
    if (!this.disposed) this.navigate("showSessionDetail");
  }

  public async sendRequest(
    request: string,
    contexts: readonly ChatReferenceContext[],
    options: ConversationRequestOptions = {},
  ): Promise<string> {
    await this.reveal();
    this.navigate("showSessionDetail");
    return this.runRequest(
      request,
      contexts,
      [],
      options.resource,
      options.instructions,
      options.policy,
      "editor",
      options.onResponse,
      undefined,
      options,
      contexts.flatMap((context) => contextTranscriptAttachment(context.label) ?? []),
    );
  }

  public addEditProposal(input: EditProposalInput): string {
    return this.proposals.add(input);
  }

  private async initializeRuntime(): Promise<void> {
    this.status = "Connecting to Pi…";
    this.postState();
    try {
      await this.runtime.ensureStarted(this.surface?.resource ?? vscode.window.activeTextEditor?.document.uri);
      await this.syncMessagesFromPi(false, undefined, "history-load");
      await this.refreshRecentSessions(false);
      this.status = "Ready";
    } catch (error) {
      const failure = historySyncFailureState(this.runtime.currentState.connected);
      this.status = failure.status;
      this.historyRecoveryAvailable = failure.historyRecoveryAvailable;
      this.postNotice(
        safeErrorCategory(error) === "frame-too-large"
          ? runtimeNoticeSummary({ type: "protocol_error", error })
          : failure.historyRecoveryAvailable
            ? "Pi connected, but conversation history could not be loaded. Use Refresh history to retry."
            : "Pi could not connect. Use Reconnect after resolving the problem.",
        "error",
        true,
      );
    }
    this.postState();
  }

  private async handleMessage(message: unknown): Promise<void> {
    if (this.disposed) return;
    if (
      this.surface &&
      !this.sidebarSessions &&
      isRecord(message) &&
      message.type === "draftSelect" &&
      message.scope === "sessions"
    )
      return;
    if (!isWebviewMessage(message, maxImageBytes)) {
      return;
    }

    if (message.type === "copyText") {
      const view = this.view;
      if (this.disposed || !view) return;
      let ok = false;
      try {
        await vscode.env.clipboard.writeText(message.text);
        ok = true;
      } catch {
        // Do not expose clipboard diagnostics or copied content to the transcript.
      }
      if (!this.disposed && this.view === view) {
        void view.webview.postMessage({ type: "copyTextResult", requestId: message.requestId, ok });
      }
      return;
    }

    if (
      message.type === "fileCompletionQuery" ||
      message.type === "fileCompletionSelect" ||
      message.type === "fileCompletionCancel"
    ) {
      await this.fileCompletion.handle(message);
      return;
    }
    if (isSessionDraftMessage(message)) {
      await this.drafts.handle(message);
      return;
    }
    if (message.type === "refreshTranscript") {
      if (this.webviewReady) this.scheduleState();
      return;
    }
    // Opening read-only details or settings must not change an in-progress draft capture.
    if (!["showMoreActions", "pickComposerSettings", "pickModel"].includes(message.type)) this.fileCompletion.cancel();
    const noticeRevision = this.noticeRevision;
    try {
      if (this.surface && message.type === "sendNewSession") throw new Error("Use the Pi sidebar for this action.");
      switch (message.type) {
        case "ready":
          this.webviewReady = true;
          this.drafts.ready();
          this.postState();
          if (this.pendingNavigation) this.navigate(this.pendingNavigation);
          if (this.pendingNotices.length) {
            const notices = this.pendingNotices.splice(0);
            this.postNotice(
              notices.map((notice) => notice.message).join(" "),
              notices.some((notice) => notice.level === "error")
                ? "error"
                : notices.some((notice) => notice.level === "warning")
                  ? "warning"
                  : "info",
              notices.some((notice) => notice.outputAvailable),
            );
          }
          break;
        case "send":
          await this.send(message.text, message.revision, message.editorRequestId);
          break;
        case "cancelEditorRequest":
          if (message.id !== this.preparedEditorRequest?.id)
            throw new Error("The prepared editor action changed. Review the current action.");
          this.preparedEditorRequest = undefined;
          this.postState();
          break;
        case "sendNewSession":
          await this.sendInNewSession(message.text, message.revision);
          break;
        case "queueInstruction":
          await this.queue(message.kind, message.text, message.revision);
          break;
        case "clearQueue":
          await this.runtime.clearInstructions();
          this.queuedTranscriptPresentations.clear();
          break;
        case "inspectQueue": {
          const documents = new WorkflowDocuments();
          const state = this.runtime.currentState;
          try {
            await documents.inspect(
              "Pi pending queue snapshot",
              `Session ${state.sessionId ?? "unknown"}; captured ${new Date().toISOString()}. Pending state can change while inspecting; not delivery evidence.\n\n${JSON.stringify(state.queue ?? { steering: [], followUp: [] }, null, 2)}`,
            );
          } finally {
            documents.dispose();
          }
          break;
        }
        case "recoverQueue": {
          const picked = await vscode.window.showQuickPick(
            (this.runtime.currentState.recoveredDrafts ?? []).map((draft) => ({
              label: draft.text.slice(0, 150),
              description: `${draft.uncertain ? "Delivery uncertain — inspect history before resending" : "Cleared before delivery"}${draft.hasAttachments ? " · attachments available" : ""}`,
              draft,
            })),
            { title: "Recovered queue drafts (never replayed automatically)" },
          );
          if (picked) {
            this.postMessage({
              type: "appendDraft",
              text: picked.draft.text,
              expectedRevision: message.revision,
              ...(picked.draft.hasAttachments ? { recoveredDraftId: picked.draft.id } : {}),
            });
          }
          break;
        }
        case "restoreQueueAttachments":
          try {
            this.runtime.restoreRecoveredDraftAttachments(message.id);
            this.postMessage({ type: "commitRecoveredDraft", id: message.id });
          } catch (error) {
            this.postMessage({ type: "rejectRecoveredDraft", id: message.id });
            throw error;
          }
          break;
        case "cancel":
          await this.dispatch.stop(() => this.runtime.abort());
          this.queuedTranscriptPresentations.clear();
          this.status = "Stopped · Check history and effects before sending again";
          this.postState();
          break;
        case "reconnect":
          await this.reconnect();
          break;
        case "historyWindow":
          if (message.generation !== this.historySyncRevision || !this.canBrowseHistory()) return;
          await this.syncMessagesFromPi(
            false,
            message.direction === "earlier" ? this.historyWindow.start : undefined,
            "history-refresh",
            false,
            true,
          );
          break;
        case "refreshHistory":
          await this.refreshHistory();
          break;
        case "refreshSessions":
          await this.refreshRecentSessions();
          break;
        case "switchRecentSession":
          await this.switchRecentSession(message.id);
          break;
        case "retry":
          await this.retryLastRequest();
          break;
        case "inspectContext":
          await this.attachments.inspect();
          break;
        case "pickContext":
          await this.attachments.pickContext();
          break;
        case "showMoreActions":
          await this.showMoreActions(message.text, message.revision, message.codeWrapping);
          break;
        case "pickModel":
          await this.pickModel();
          break;
        case "pickComposerSettings":
          await this.pickComposerSettings();
          break;
        case "newSession":
          await this.newSession();
          break;
        case "deleteSession":
          await this.deleteSession();
          break;
        case "showOutput":
          this.logger.show();
          break;
        case "attachSelection":
          this.attachments.attachSelection();
          break;
        case "attachFile":
          await this.attachments.attachFile();
          break;
        case "attachCurrentFile":
          await this.attachments.attachCurrentFile();
          break;
        case "attachDiagnostics":
          this.attachments.attachDiagnostics();
          break;
        case "attachImage":
          await this.attachments.attachImage();
          break;
        case "pasteImage":
          this.attachments.attachPastedImage(message);
          break;
        case "imageAssetEvicted":
          this.imageAssetDelivery.retry(message.id);
          this.postState();
          break;
        case "imageAssetRejected":
          this.imageAssets.reject(message.id);
          this.imageAssetDelivery.retry(message.id);
          this.postState();
          break;
        case "attachTerminal":
          await this.attachments.attachTerminalSelection();
          break;
        case "pickCommand":
          await this.pickPiCommand();
          break;
        case "exportSession":
          await this.exportSession();
          break;
        case "clearAttachments":
          this.attachments.clear();
          break;
        case "removeAttachment":
          this.attachments.remove(message.id);
          break;
        case "setModel":
          this.assertSettingsIdle();
          if (
            !this.runtime.currentState.availableModels.some(
              (model) => model.provider === message.provider && model.id === message.modelId,
            )
          )
            return;
          await this.runtime.setModel(message.provider, message.modelId);
          break;
        case "setThinking":
          this.assertSettingsIdle();
          if (!this.runtime.currentState.availableThinkingLevels.includes(message.level)) return;
          await this.runtime.setThinkingLevel(message.level);
          break;
        case "compact":
          await this.compact();
          break;
        case "nameSession":
          await this.nameSession();
          break;
        case "resumeSession":
          await this.resumeSession();
          break;
        case "openTerminal":
          if (this.sessionWindow && this.sessionWindow.current.controller !== this)
            throw new Error("Select this session before handing it off to the terminal.");
          await this.runtime.openInTerminal();
          break;
        case "reviewChange":
          await this.changeTracker.review(message.id);
          break;
        case "openChange":
          await this.changeTracker.open(message.id);
          break;
        case "revertChange":
          await this.revertChange(message.id);
          break;
        case "openSourceControl":
          await vscode.commands.executeCommand("workbench.view.scm");
          break;
        case "proposalAction":
          if (this.isForegroundRequestActive()) throw new Error("Wait for Pi before changing or applying proposals.");
          if (message.action === "select") {
            const choices = await vscode.window.showQuickPick(this.proposals.hunkChoices(message.id), {
              title: "Choose edit hunks · changing selection invalidates Preview",
              canPickMany: true,
            });
            if (choices)
              this.proposals.select(
                message.id,
                choices.map((choice) => choice.id),
              );
          } else {
            await this.proposals.handleLockedAction(
              message.id,
              message.action,
              await realpath(this.runtime.currentCwd),
            );
          }
          break;
        case "runBackground":
          await this.runBackground(message.text, message.isolated, message.revision);
          break;
        case "reviewBackground":
          await this.backgroundAgents.reviewResults(message.id);
          break;
        case "applyBackground":
          await this.backgroundAgents.applySelected(message.id, this.runtime.currentCwd);
          break;
        case "cancelBackground":
          await this.backgroundAgents.cancel(message.id);
          break;
        case "resumeBackground":
          await this.resumeBackground(message.id);
          break;
        case "openWorktree":
          await this.backgroundAgents.openWorktree(message.id);
          break;
        case "cleanupWorktree":
          await this.cleanupBackgroundWorktree(message.id);
          break;
      }
    } catch (error) {
      // A request notice or history synchronization already has its own diagnostic record.
      if (
        noticeRevision === this.noticeRevision &&
        message.type !== "refreshHistory" &&
        message.type !== "historyWindow"
      )
        this.logFailure("sidebar-action", error);
      if (message.type === "send" || message.type === "sendNewSession" || message.type === "queueInstruction") {
        this.postMessage({ type: "sendRejected" });
      } else if (message.type === "switchRecentSession") {
        this.postMessage({ type: "sessionSwitchRejected" });
      } else if (message.type === "newSession") {
        this.postMessage({ type: "newSessionRejected" });
      }
      if (shouldPostActionErrorNotice(message.type, noticeRevision, this.noticeRevision)) {
        this.postNotice(actionErrorSummary(message.type), "error", true);
      }
      this.postState();
    }
  }

  private async reconnect(): Promise<void> {
    this.status = "Connecting to Pi…";
    this.postState();
    try {
      await this.runtime.ensureStarted(this.surface?.resource ?? vscode.window.activeTextEditor?.document.uri);
      await this.syncMessagesFromPi();
      await this.refreshRecentSessions(false);
      this.historyRecoveryAvailable = false;
      this.status = "Ready";
    } catch (error) {
      const failure = historySyncFailureState(this.runtime.currentState.connected);
      this.status = failure.status;
      this.historyRecoveryAvailable = failure.historyRecoveryAvailable;
      this.postState();
      throw error;
    }
    this.postState();
  }

  private async refreshHistory(): Promise<void> {
    await this.syncMessagesFromPi();
    await this.refreshRecentSessions(false);
    this.historyRecoveryAvailable = false;
    this.status = "Ready";
    this.postState();
  }

  private async showMoreActions(composerText: string, composerRevision: number, codeWrapping = false): Promise<void> {
    const items = [
      { label: "Session management", kind: vscode.QuickPickItemKind.Separator },
      { label: "$(history) Resume Session", description: "Open a Pi session JSONL file", action: "resume" },
      { label: "$(edit) Rename Session", description: "Name the current session", action: "rename" },
      { label: "$(fold) Compact Context", description: "Reduce current conversation context", action: "compact" },
      {
        label: "$(git-branch) Browse Session Tree / Fork / Clone",
        description: "Navigate conversation branches; workspace files stay unchanged",
        action: "branches",
      },
      { label: "$(export) Export Session", description: "Save HTML or active-branch JSONL locally", action: "export" },
      { label: "$(import) Import Session Copy", description: "Validate and open a JSONL copy", action: "import" },
      { label: "$(share) Share Session", description: "Inspect and approve an external upload", action: "share" },
      { label: "$(terminal) Open in Terminal", description: "Hand foreground ownership to Pi TUI", action: "terminal" },
      {
        label: "$(debug-disconnect) Return Pi from Terminal",
        description: "Recover ownership after checking terminal processes",
        action: "returnTerminal",
      },
      { label: "Conversation display", kind: vscode.QuickPickItemKind.Separator },
      {
        label: "Conversation details",
        description: "Submission help, text draft recovery, session, context usage, and extension status",
        action: "details",
      },
      {
        label: "Word wrap",
        description: `${codeWrapping ? "On" : "Off"} · Wrap long code lines for display only`,
        action: "wordWrap",
      },
      { label: "Review and repair", kind: vscode.QuickPickItemKind.Separator },
      {
        label: "$(history) Request Checkpoints",
        description: "Inspect and restore covered file changes",
        action: "checkpoints",
      },
      { label: "$(git-pull-request) Review Changes…", description: "Choose a Git review scope", action: "review" },
      {
        label: "$(list-unordered) Show Review Findings",
        description: "Navigate captured review results",
        action: "findings",
      },
      {
        label: "$(wrench) Fix Workspace Diagnostics (Preview)",
        description: "Review a multi-file diagnostic repair before Apply",
        action: "diagnostics",
      },
      { label: "$(git-pull-request) Review Staged Changes", description: "Review the Git index", action: "staged" },
      {
        label: "$(beaker) Repair Failed Test",
        description: "Inspect test evidence and preview a repair",
        action: "repair",
      },
      {
        label: "$(debug) Ask Debug Context",
        description: "Inspect paused Node.js values before asking",
        action: "debug",
      },
      { label: "Background work", kind: vscode.QuickPickItemKind.Separator },
      {
        label: "$(run) Run Message in Background",
        description: "Confirm an agent in this workspace",
        action: "background",
      },
      {
        label: "$(workspace-trusted) Run Message in Worktree",
        description: "Confirm an isolated Git worktree agent",
        action: "worktree",
      },
      { label: "Pi configuration", kind: vscode.QuickPickItemKind.Separator },
      { label: "$(symbol-method) Change Model", description: "Choose the current session model", action: "model" },
      {
        label: "$(lightbulb) Change Thinking Level",
        description: "Choose the model thinking level",
        action: "thinking",
      },
      {
        label: "$(list-selection) Commands and Skills",
        description: "Insert a command, prompt template, or skill",
        action: "commands",
      },
      {
        label: "$(refresh) Reload Pi Resources",
        description: "Reload approved resources without a model request",
        action: "reload",
      },
      {
        label: "$(debug-restart) Restart Pi (Current Launch Policy)",
        description: "Confirm current executable, launch settings, and project-resource approval",
        action: "restart",
      },
      {
        label: "$(question) Extension UI Compatibility",
        description: "Explain RPC and terminal-only UI",
        action: "compatibility",
      },
      {
        label: "$(sign-in) Sign In to Provider",
        description: "Confirm provider authentication on this host",
        action: "login",
      },
      {
        label: "$(sign-out) Sign Out of Provider",
        description: "Confirm removal of a stored Pi credential",
        action: "logout",
      },
    ];
    const availableItems = this.sidebarSessions?.isLauncher(this)
      ? items.filter((item) => item.action && ["resume", "returnTerminal", "details", "wordWrap"].includes(item.action))
      : items;
    const selected = await this.chooseCurrent(
      () =>
        vscode.window.showQuickPick(availableItems, {
          title: "Pi Session Actions",
          placeHolder: "Search session, display, review, background, or configuration actions",
          matchOnDescription: true,
        }),
      false,
    );
    if (
      !selected ||
      !availableItems.includes(selected) ||
      selected.kind === vscode.QuickPickItemKind.Separator ||
      !selected.action
    )
      return;
    if (this.sessionWindow && !this.sidebarSessions?.isLauncher(this) && this.sessionWindow.current.controller !== this)
      throw new Error("Pi session changed while choosing an action. Open the picker again.");
    // More stays available for read-only display and terminal recovery, not for locked mutations.
    if (
      !["details", "wordWrap", "returnTerminal"].includes(selected.action) &&
      !(this.sidebarSessions && selected.action === "resume")
    )
      this.assertSettingsIdle();
    if (selected.action === "details") this.postMessage({ type: "showConversationDetails" });
    else if (selected.action === "checkpoints") {
      if (this.isForegroundRequestActive()) throw new Error("Wait for Pi before restoring checkpoints.");
      const release = this.requestGate.acquire();
      this.postState();
      try {
        await this.changeTracker.selectCheckpoint(this.runtime.currentCwd, this.runtime.currentState.sessionId);
      } finally {
        // Even partial restore failures invalidate dependent previews.
        this.proposals.clear();
        this.backgroundAgents.invalidateResults();
        this.changes = this.changeTracker.changes;
        release();
        this.postState();
      }
    } else if (selected.action === "wordWrap") this.postMessage({ type: "toggleCodeWrapping" });
    else if (selected.action === "review") await vscode.commands.executeCommand("pi.reviewChanges");
    else if (selected.action === "findings") await vscode.commands.executeCommand("pi.showReviewFindings");
    else if (selected.action === "diagnostics") await vscode.commands.executeCommand("pi.fixWorkspaceDiagnostics");
    else if (selected.action === "staged") await vscode.commands.executeCommand("pi.reviewStagedChanges");
    else if (selected.action === "repair") await vscode.commands.executeCommand("pi.repairFailedTest");
    else if (selected.action === "debug") await vscode.commands.executeCommand("pi.askDebugContext");
    else if (selected.action === "resume") await this.resumeSession();
    else if (selected.action === "rename") await this.nameSession();
    else if (selected.action === "model") await this.pickModel();
    else if (selected.action === "thinking") await this.pickThinkingLevel();
    else if (selected.action === "commands") await this.pickPiCommand();
    else if (selected.action === "compact") await this.compact();
    else if (selected.action === "reload") await this.reloadResources();
    else if (selected.action === "restart") await this.restartSessionProcess();
    else if (selected.action === "branches") await this.browseSessionTree(composerRevision);
    else if (selected.action === "compatibility") await vscode.commands.executeCommand("pi.extensionUiCompatibility");
    else if (selected.action === "returnTerminal") {
      if (this.sessionWindow) await this.sessionWindow.returnFromTerminal();
      else await this.returnFromTerminal();
    } else if (selected.action === "export") await this.exportSession();
    else if (selected.action === "import") await vscode.commands.executeCommand("pi.importSession");
    else if (selected.action === "share") await vscode.commands.executeCommand("pi.shareSession");
    else if (selected.action === "login") await vscode.commands.executeCommand("pi.signInProvider");
    else if (selected.action === "logout") await vscode.commands.executeCommand("pi.signOutProvider");
    else if (selected.action === "terminal") await this.runtime.openInTerminal();
    else if (selected.action === "background") await this.runBackground(composerText, false, composerRevision);
    else if (selected.action === "worktree") await this.runBackground(composerText, true, composerRevision);
  }

  private assertSettingsIdle(requireConnection = true): void {
    if (this.disposed) throw new Error("Pi session changed while choosing an action. Open the picker again.");
    if (requireConnection && !this.runtime.currentState.connected)
      throw new Error("Reconnect to Pi before changing the session.");
    const state = this.runtime.currentState;
    if (
      this.isForegroundRequestActive() ||
      this.backgroundSubmissionGate.isPending ||
      this.runtime.hasPendingExtensionDialogs ||
      (state.pendingQueue?.steering.length ?? 0) > 0 ||
      (state.pendingQueue?.followUp.length ?? 0) > 0 ||
      (state.queue?.steering.length ?? 0) > 0 ||
      (state.queue?.followUp.length ?? 0) > 0
    ) {
      throw new Error("Wait for Pi before changing the session.");
    }
  }

  private async chooseCurrent<T>(
    choose: (assertCurrent: () => void) => Thenable<T | undefined>,
    idle = true,
  ): Promise<T | undefined> {
    if (idle) this.assertSettingsIdle();
    const origin = () => {
      const state = this.runtime.currentState;
      return JSON.stringify([
        this.runtime.currentCwd,
        this.runtime.clientGeneration,
        state.sessionId,
        state.sessionFile,
        state.connected,
      ]);
    };
    const expectedOrigin = origin();
    const expectedView = this.view;
    let stale = this.disposed;
    const subscription = this.runtime.onDidChangeState(() => {
      if (origin() !== expectedOrigin) stale = true;
    });
    const lifecycleSubscription = this.runtime.onEvent((event) => {
      // Client replacement and same-session branch/resource controls reset extension UI.
      if (event.type === "extension_ui_reset" || event.type === "process_exit") stale = true;
    });
    const assertCurrent = () => {
      if (stale || this.disposed || origin() !== expectedOrigin || this.view !== expectedView)
        throw new Error("Pi session changed while choosing an action. Open the picker again.");
      if (idle) this.assertSettingsIdle();
    };
    try {
      const selected = await choose(assertCurrent);
      if (selected === undefined) return undefined;
      assertCurrent();
      return selected;
    } finally {
      subscription.dispose();
      lifecycleSubscription.dispose();
    }
  }

  private async pickComposerSettings(): Promise<void> {
    const state = this.runtime.currentState;
    const model = state.model;
    const items = [
      {
        label: "Change Model",
        description: stringValue(model?.name) ?? stringValue(model?.id) ?? "Unknown",
        action: "model",
      },
      { label: "Change Thinking Level", description: state.thinkingLevel ?? "Unknown", action: "thinking" },
    ];
    const selected = await this.chooseCurrent(() =>
      vscode.window.showQuickPick(items, { title: "Pi Model and Thinking", matchOnDescription: true }),
    );
    if (!selected || !items.includes(selected)) return;
    if (selected.action === "model") await this.pickModel();
    else if (selected.action === "thinking") await this.pickThinkingLevel();
  }

  private async pickModel(): Promise<void> {
    const items = this.runtime.currentState.availableModels.flatMap((model) => {
      const provider = stringValue(model.provider);
      const id = stringValue(model.id);
      if (!provider || !id) return [];
      return [
        { label: stringValue(model.name) ?? `${provider}/${id}`, description: `${provider}/${id}`, provider, id },
      ];
    });
    const selected = await this.chooseCurrent(() =>
      vscode.window.showQuickPick(items, { title: "Choose Pi Model", matchOnDescription: true }),
    );
    if (
      selected &&
      items.includes(selected) &&
      this.runtime.currentState.availableModels.some(
        (model) => model.provider === selected.provider && model.id === selected.id,
      )
    )
      await this.runtime.setModel(selected.provider, selected.id);
  }

  private async pickThinkingLevel(): Promise<void> {
    const levels = [...this.runtime.currentState.availableThinkingLevels];
    const selected = await this.chooseCurrent(() =>
      vscode.window.showQuickPick(levels, { title: "Choose Pi Thinking Level" }),
    );
    if (
      selected !== undefined &&
      levels.includes(selected) &&
      this.runtime.currentState.availableThinkingLevels.includes(selected)
    ) {
      await this.runtime.setThinkingLevel(selected);
    }
  }

  private async retryLastRequest(): Promise<void> {
    const retry = this.retryRequest;
    if (!retry) {
      throw new Error("There is no failed or cancelled Pi request to retry.");
    }
    if (retry.images.length > 0 && !modelSupportsImages(this.runtime.currentState.model)) {
      throw new Error(
        "The current model does not support the images in this request. Change the model before retrying.",
      );
    }
    for (const image of retry.images) this.imageAssets.store(image.mimeType, image.data);
    await this.runRequest(
      retry.request,
      retry.contexts,
      retry.images,
      retry.resource,
      retry.instructions,
      retry.policy,
      "retry",
      undefined,
      undefined,
      undefined,
      retry.transcriptAttachments,
    );
  }

  private async queue(kind: "steer" | "followUp", rawText: string, revision: number): Promise<void> {
    if (this.preparedEditorRequest)
      throw new Error("Wait for Pi to finish before sending this read-only editor action.");
    const input = parseComposerInput(rawText);
    if (input.kind === "shell") throw new Error("Direct shell cannot be queued. Wait for an idle session.");
    const submission = this.attachments.captureSubmission();
    const resolved = resolveSidebarQueueSubmission(input.text, submission);
    if (!resolved) {
      this.postMessage({ type: "sendRejected" });
      return;
    }
    if (submission.images.length > 0 && !modelSupportsImages(this.runtime.currentState.model)) {
      throw new Error(
        "The current model does not support images. Change the model or remove image attachments before sending.",
      );
    }
    const instructionId = randomUUID();
    this.queuedTranscriptPresentations.set(instructionId, {
      id: instructionId,
      message: {
        id: `pi-queued-${instructionId}`,
        role: "user",
        content: resolved.text,
        ...(submission.transcriptAttachments.length ? { attachments: [...submission.transcriptAttachments] } : {}),
      },
    });
    try {
      await this.runtime.queueInstruction(kind, resolved.message, {
        instructionId,
        images: submission.images,
        resource: submission.resource,
        recoveryText: resolved.text,
        restoreAttachments: submission.transcriptAttachments.length ? submission.restoreConsumed : undefined,
        hasAttachments: submission.transcriptAttachments.length > 0,
        recoveryBytes: submission.recoveryBytes,
      });
    } catch (error) {
      this.queuedTranscriptPresentations.delete(instructionId);
      throw error;
    }
    submission.consumeAccepted();
    this.postMessage({ type: "clearInput", expectedText: rawText, expectedRevision: revision });
  }

  private async sendInNewSession(rawText: string, revision: number): Promise<void> {
    if (this.preparedEditorRequest) throw new Error("Cancel the prepared editor action before starting a new session.");
    const input = parseComposerInput(rawText);
    if (input.kind === "shell") throw new Error("Open a session before running direct shell from its idle composer.");
    if (await this.sendSlashCommand(rawText, revision)) return;
    if (this.preparedEditorRequest) throw new Error("The prepared editor action changed. Review the current action.");
    const submission = this.attachments.captureSubmission();
    const text = resolveSidebarSubmissionText(input.text, submission);
    if (text.startsWith("/") && (submission.textContexts.length || submission.images.length)) {
      throw new Error("Remove attachments before running a slash command.");
    }
    if (!text) {
      this.postMessage({ type: "sendRejected" });
      return;
    }
    if (text.length > maxInputCharacters)
      throw new Error(`Messages are limited to ${maxInputCharacters.toLocaleString()} characters.`);
    if (submission.images.length > 0 && !modelSupportsImages(this.runtime.currentState.model)) {
      throw new Error(
        "The current model does not support images. Change the model or remove image attachments before sending.",
      );
    }
    if (this.isForegroundRequestActive())
      throw new Error("Cancel or wait for the active request before starting a new session.");
    if (this.backgroundSubmissionGate.isPending)
      throw new Error("Wait for the background or worktree agent to finish starting before starting a new session.");

    const releaseRequest = this.requestGate.acquire();
    this.postState();
    try {
      await this.runtime.newSession();
      await this.resetConversation("New Pi session", true);
      await this.refreshRecentSessions();
      this.navigate("showSessionDetail");
      await this.runRequest(
        text,
        submission.textContexts,
        submission.images,
        submission.resource,
        undefined,
        undefined,
        "composer",
        undefined,
        () => {
          submission.consumeAccepted();
          this.postMessage({ type: "clearInput", expectedText: rawText, expectedRevision: revision });
        },
        undefined,
        submission.transcriptAttachments,
        true,
      );
    } finally {
      releaseRequest();
      this.postState();
    }
  }

  private async sendSlashCommand(rawText: string, revision: number): Promise<boolean> {
    if (/^\/vscode-pi-/i.test(rawText.trim())) throw new Error("Internal Pi controls must use their host action.");
    const command = parseSidebarSlashCommand(rawText);
    if (!command) return false;
    if (this.sidebarSessions && !command.arguments && ["new", "resume"].includes(command.name)) {
      if (this.attachments.summaries.length || this.preparedEditorRequest)
        throw new Error("Remove attachments and cancel the prepared action before navigation.");
      const navigated = await this.sidebarSessions.navigateFromComposer(command.name as "new" | "resume");
      if (navigated) this.postMessage({ type: "clearInput", expectedText: rawText, expectedRevision: revision });
      else this.postMessage({ type: "sendRejected" });
      return true;
    }
    if (command.arguments && command.name !== "compact")
      throw new Error(`/${command.name} does not accept arguments. Run it without arguments to open its controls.`);
    if (this.attachments.summaries.length) throw new Error("Remove attachments before running a slash command.");
    this.assertSettingsIdle(false);
    this.assertEditorRequestIdentity();
    const view = this.view;
    const cwd = this.runtime.currentCwd;
    if (!["settings", "extension-settings", "session"].includes(command.name)) {
      if (!this.runtime.currentState.connected) await this.runtime.ensureStarted();
      if (this.view !== view || this.runtime.currentCwd !== cwd)
        throw new Error("Pi changed while preparing the command. Run the command again.");
      this.assertSettingsIdle();
    }
    this.assertEditorRequestIdentity();
    const accepted = () => {
      this.postMessage({ type: "clearInput", expectedText: rawText, expectedRevision: revision });
    };
    switch (command.name) {
      case "new":
        await this.newSession();
        this.navigate("showSessionDetail");
        break;
      case "model":
        await this.pickModel();
        break;
      case "thinking":
        await this.pickThinkingLevel();
        break;
      case "settings":
        await vscode.commands.executeCommand("pi.openPiConfiguration");
        break;
      case "extension-settings":
        await vscode.commands.executeCommand("pi.openSettings");
        break;
      case "session":
        this.postMessage({ type: "showConversationDetails" });
        break;
      case "skills":
      case "commands":
        await this.pickPiCommand(command.name === "skills", rawText, revision);
        this.postMessage({ type: "sendRejected" });
        return true;
      case "resume":
        await this.quickSwitchSession();
        break;
      case "reconnect":
        await this.reconnect();
        break;
      case "compact":
        await this.compact(command.arguments || undefined, accepted);
        return true;
      case "reload":
        if (!(await this.reloadResources())) {
          this.postMessage({ type: "sendRejected" });
          return true;
        }
        break;
    }
    accepted();
    return true;
  }

  private assertEditorRequestIdentity(editorRequestId?: string): void {
    if (editorRequestId !== this.preparedEditorRequest?.id)
      throw new Error("The prepared editor action changed. Review the current action before sending.");
  }

  private async send(rawText: string, revision: number, editorRequestId?: string): Promise<void> {
    this.assertEditorRequestIdentity(editorRequestId);
    if (this.preparedEditorRequest) {
      await this.sendPreparedEditorRequest(rawText, revision, this.preparedEditorRequest);
      return;
    }
    const input = parseComposerInput(rawText);
    if (input.kind === "shell") {
      await this.sendShell(input.command, input.excludeFromContext, rawText, revision);
      return;
    }
    if (await this.sendSlashCommand(rawText, revision)) return;
    this.assertEditorRequestIdentity(editorRequestId);
    const submission = this.attachments.captureSubmission();
    const text = resolveSidebarSubmissionText(input.text, submission);
    if (!text) {
      this.postMessage({ type: "sendRejected" });
      return;
    }
    if (submission.images.length > 0 && !modelSupportsImages(this.runtime.currentState.model)) {
      throw new Error(
        "The current model does not support images. Change the model or remove image attachments before sending.",
      );
    }
    await this.runRequest(
      text,
      submission.textContexts,
      submission.images,
      submission.resource,
      undefined,
      undefined,
      "composer",
      undefined,
      () => {
        submission.consumeAccepted();
        this.postMessage({ type: "clearInput", expectedText: rawText, expectedRevision: revision });
      },
      undefined,
      submission.transcriptAttachments,
    );
  }

  private async sendPreparedEditorRequest(
    rawText: string,
    revision: number,
    prepared: NonNullable<PiChatViewProvider["preparedEditorRequest"]>,
  ): Promise<void> {
    const details = rawText.trim();
    if (prepared.options.requiresInput && !details) throw new Error("Describe the requested changes before sending.");
    if (/^[!/]/.test(details)) throw new Error("Use a plain description for the prepared editor action.");
    const submission = this.attachments.captureSubmission();
    const validate = () => {
      if (
        this.preparedEditorRequest !== prepared ||
        !prepared.referenceIds.every((id) => this.attachments.values.some((item) => item.id === id)) ||
        runtimeSessionIdentityChanged(prepared.session, this.runtime.currentState)
      )
        throw new Error("The prepared editor action or its selection reference changed. Run the action again.");
      prepared.options.validate?.();
    };
    validate();
    if (submission.images.length && !modelSupportsImages(this.runtime.currentState.model))
      throw new Error("The current model does not support images. Remove the images or change the model.");
    const text = [prepared.request.trim(), details].filter(Boolean).join("\n\n");
    await this.runRequest(
      text,
      submission.textContexts,
      submission.images,
      prepared.options.resource,
      prepared.options.instructions,
      "read-only",
      "prepared-editor",
      prepared.options.onResponse,
      () => {
        if (this.preparedEditorRequest === prepared) this.preparedEditorRequest = undefined;
        submission.consumeAccepted();
        this.postMessage({ type: "clearInput", expectedText: rawText, expectedRevision: revision });
      },
      { validate },
      submission.transcriptAttachments,
    );
  }

  private async sendShell(
    command: string,
    excludeFromContext: boolean,
    rawText: string,
    revision: number,
  ): Promise<void> {
    if (this.attachments.summaries.length) throw new Error("Remove all attachments before running direct shell.");
    if (this.isForegroundRequestActive() || this.backgroundSubmissionGate.isPending)
      throw new Error("Direct shell requires an idle composer with no conflicting work.");
    const historyOrigin = this.historyWindow.mode === "earlier" ? this.submissionSessionIdentity() : undefined;
    const release = this.requestGate.acquire();
    const sidebarRequestId = randomUUID();
    let sidebarOutcome: "completed" | "failed" | "stopped" = "failed";
    this.sidebarSessions?.requestStarted(this, sidebarRequestId);
    this.invalidateHistory();
    this.historyAvailable = false;
    this.retryRequest = undefined;
    this.foregroundCancellable = true;
    this.status = "Preparing shell command…";
    this.postState();
    let submitted = false;
    let checkpointCwd = this.runtime.currentCwd;
    let checkpointSessionId: string | undefined;
    let status: "completed" | "cancelled" | "process-exit" = "process-exit";
    try {
      checkpointCwd = await realpath(checkpointCwd);
      if (historyOrigin !== undefined) await this.restoreLatestHistoryForSubmission(historyOrigin);
      const result = await this.runtime.executeBash(
        command,
        excludeFromContext,
        () => {
          submitted = true;
          checkpointSessionId = this.runtime.currentState.sessionId;
          this.postMessage({ type: "clearInput", expectedText: rawText, expectedRevision: revision });
        },
        async (history) => {
          this.messages = limitSidebarMessages(
            convertPiMessages(history, {
              imageAssets: this.imageAssets,
              knownMessages: this.messages,
              maxMessages,
              maxCharacters: maxStoredCharacters,
              onHistoryWindow: (window, firstUserTitle) => {
                this.firstMessageTitle ??= firstUserTitle;
                this.historyWindow = window;
                this.historyAvailable = true;
              },
            }),
            maxMessages,
            maxStoredCharacters,
          );
          await this.persistMessages();
        },
      );
      if (!result) {
        sidebarOutcome = "stopped";
        this.status = "Shell not started";
        this.postMessage({ type: "sendRejected" });
        return;
      }
      status = result.cancelled ? "cancelled" : "completed";
      sidebarOutcome = result.cancelled ? "stopped" : "completed";
      this.status = result.cancelled
        ? "Shell cancelled · Inspect effects"
        : `Shell finished · Exit ${result.exitCode ?? "unknown"}`;
      await this.persistMessages();
    } catch (error) {
      sidebarOutcome = "failed";
      this.status = "Shell execution uncertain · Inspect effects; no automatic retry";
      await this.persistMessages();
      this.postNotice(
        "Shell did not complete reliably. Check history and effects; do not repeat it automatically.",
        "error",
        true,
      );
      throw error;
    } finally {
      try {
        if (submitted) {
          this.changeTracker.recordShellRequest(checkpointCwd, checkpointSessionId, status);
          this.changes = this.changeTracker.changes;
        }
      } finally {
        this.foregroundCancellable = false;
        release();
        this.postState();
        this.sidebarSessions?.requestFinished(
          this,
          sidebarRequestId,
          sidebarOutcome,
          submitted || sidebarOutcome === "failed",
        );
      }
    }
  }

  private async runRequest(
    request: string,
    contexts: readonly ChatReferenceContext[],
    images: readonly PiRpcImage[],
    resource?: vscode.Uri,
    instructions?: string,
    policy?: AgentRequestPolicy,
    origin: ConversationRequestOrigin = "editor",
    onResponse?: (response: string) => Promise<void> | void,
    onAccepted?: () => void,
    checks?: Pick<ConversationRequestOptions, "validate" | "preflight">,
    transcriptAttachments?: readonly TranscriptAttachment[],
    requestGateAlreadyHeld = false,
  ): Promise<string> {
    if (this.disposed) throw new Error("Pi request was cancelled.");
    const text = request.trim();
    const slashCommand = (origin === "composer" || origin === "retry") && text.startsWith("/");
    if (slashCommand && (contexts.length || images.length)) {
      throw new Error("Remove attachments before running a slash command.");
    }
    if (!text) {
      throw new Error("Enter a message for Pi.");
    }
    if (!requestGateAlreadyHeld && this.isForegroundRequestActive()) {
      throw new Error("Pi is already working. Cancel or wait for the active request before starting another one.");
    }
    if (this.backgroundSubmissionGate.isPending) {
      throw new Error("Wait for the background or worktree agent to finish starting before sending another request.");
    }
    if (text.length > maxInputCharacters) {
      throw new Error(`Messages are limited to ${maxInputCharacters.toLocaleString()} characters.`);
    }

    const historyOrigin = this.historyWindow.mode === "earlier" ? this.submissionSessionIdentity() : undefined;
    const behavior = conversationRequestBehavior(origin);
    const retryable = behavior.retryable;
    const releaseRequest = requestGateAlreadyHeld ? () => {} : this.requestGate.acquire();
    this.invalidateHistory();
    this.historyAvailable = false;
    this.historyLoading = false;
    this.requestLifecycle.begin();
    const sidebarRequestId = randomUUID();
    let sidebarOutcome: "completed" | "failed" | "stopped" = "failed";
    this.sidebarSessions?.requestStarted(this, sidebarRequestId);
    this.foregroundCancellable = true;
    this.postState();
    this.trackCurrentRequestChanges = false;
    this.currentRequestSideEffects.reset();
    this.historyRecoveryAvailable = false;
    let responseCaptured = false;
    let failure: RequestFailure | undefined;
    try {
      const response = await this.dispatch.run({
        start: () => this.runtime.ensureStarted(resource ?? this.surface?.resource),
        origin: () => ({
          identity: this.submissionSessionIdentity(),
          generation: this.runtime.clientGeneration,
          cwd: this.runtime.currentCwd,
        }),
        watchSession: (check) => this.runtime.onDidChangeState(check),
        watchWorkspace: (invalidate) => vscode.workspace.onDidChangeWorkspaceFolders(invalidate),
        owner: this.changeTracker,
        overlap: () => this.changeTracker.invalidateConcurrentRequest(),
        present: async () => {
          if (historyOrigin !== undefined) await this.restoreLatestHistoryForSubmission(historyOrigin);
          const submittedTranscriptAttachments = transcriptAttachments ?? [
            ...contexts.flatMap((context) => contextTranscriptAttachment(context.label) ?? []),
            ...images.flatMap((image, index) => {
              const asset = this.imageAssets.store(image.mimeType, image.data);
              if (!asset) return [];
              const fullLabel = `Image ${index + 1}`;
              return [
                {
                  type: "image" as const,
                  assetId: asset.id,
                  label: shortTranscriptLabel(fullLabel),
                  fullLabel,
                  mimeType: asset.mimeType,
                  width: asset.width,
                  height: asset.height,
                  availability: "available" as const,
                },
              ];
            }),
          ];
          this.retryRequest = retryable
            ? {
                request: text,
                contexts: [...contexts],
                images: [...images],
                resource,
                instructions,
                policy,
                transcriptAttachments: submittedTranscriptAttachments,
              }
            : undefined;
          this.messages = limitSidebarMessages(
            [
              ...this.messages,
              {
                id: randomUUID(),
                role: "user",
                content: text,
                ...(submittedTranscriptAttachments.length ? { attachments: submittedTranscriptAttachments } : {}),
              },
            ],
            maxMessages,
            maxStoredCharacters,
          );
          this.assistantStream = undefined;
          this.status = "Sending to Pi…";
          await this.persistMessages();
          if (shouldTrackConversationChanges(policy)) this.changes = [];
          this.postState();
        },
        checks,
        accepted: behavior.clearComposerOnAccepted ? onAccepted : undefined,
        submit: (prepare, accepted) =>
          this.runtime.prompt(
            slashCommand ? text : buildAgentPrompt(text, contexts, instructions, policy),
            resource,
            images,
            accepted,
            prepare,
            origin === "composer" && !onResponse && policy === undefined && !text.startsWith("/"),
            retryable,
          ),
        capture: shouldTrackConversationChanges(policy)
          ? (root, signal) =>
              this.changeTracker.prepareRequest(root, this.runtime.currentState.sessionId ?? "unknown", signal)
          : undefined,
        track: (isCurrent) => {
          this.trackCurrentRequestChanges = true;
          const capturedSession = this.runtime.currentState;
          this.checkpointOwner = () => {
            try {
              return (
                !this.disposed &&
                vscode.workspace.isTrusted &&
                this.requestGate.isPending &&
                !runtimeSessionIdentityChanged(capturedSession, this.runtime.currentState) &&
                isCurrent()
              );
            } catch {
              return false;
            }
          };
        },
        settled: () => {
          this.foregroundCancellable = false;
        },
        finishCheckpoint: (status) => this.finishCheckpoint(status),
        refreshHistory: async () => {
          responseCaptured = true;
          this.retryRequest = undefined;
          await this.syncMessagesFromPi(false, undefined, "history-refresh", true);
        },
        onResponse,
        failed: (stage) => {
          failure = stage;
        },
        drain: async () => {
          this.foregroundCancellable = false;
          await this.runtime.shutdownCompletion?.catch(() => {});
          await this.checkpointSettlement;
          this.checkpointSettlement = undefined;
          this.checkpointOwner = undefined;
        },
      });
      this.status = "Ready";
      sidebarOutcome = "completed";
      this.postState();
      return response;
    } catch (error) {
      sidebarOutcome = this.requestLifecycle.wasCancelled ? "stopped" : "failed";
      const message = formatError(error);
      if (!this.requestLifecycle.canRetry) {
        this.retryRequest = undefined;
        if (!responseCaptured) {
          this.historyRecoveryAvailable = false;
          this.status = "Pi stopped after tool execution · Retry unavailable";
          this.postNotice(
            "Pi stopped after tool execution. Retry is disabled because a mutating tool may already have run.",
            "warning",
            true,
          );
        } else if (failure === "history") {
          const failure = historySyncFailureState(this.runtime.currentState.connected);
          this.historyRecoveryAvailable = failure.historyRecoveryAvailable;
          this.status = failure.historyRecoveryAvailable ? "Pi completed · History refresh failed" : failure.status;
          this.postNotice(
            failure.historyRecoveryAvailable
              ? "Pi completed the request, but history refresh failed. Use Refresh history after resolving the problem."
              : "Pi completed the request, but disconnected before history refresh. Reconnect to restore the conversation.",
            "warning",
            true,
          );
        } else {
          this.logFailure("sidebar-action", error, true);
          this.historyRecoveryAvailable = false;
          this.status = "Pi completed · Follow-up action failed";
          this.postNotice(
            "Pi completed the request, but the follow-up action failed. The request will not be retried.",
            "warning",
            true,
          );
        }
      } else if (this.requestLifecycle.wasCancelled || /cancelled/i.test(message)) {
        this.status = retryable ? "Cancelled · Ready to retry" : "Cancelled · Run the action again to retry";
        this.postNotice(
          retryable
            ? "Pi request cancelled. The message remains in the conversation and can be retried."
            : "Pi request cancelled. Run the editor action again to retry with a fresh document snapshot.",
          "info",
        );
      } else {
        this.status = retryable ? "Request failed · Retry available" : "Request failed · Run the action again";
        this.postNotice(
          retryable
            ? "Pi request failed. Retry the message after resolving the problem."
            : "Pi request failed. Run the editor action again to retry.",
          "error",
          true,
        );
      }
      this.postState();
      throw error;
    } finally {
      this.foregroundCancellable = false;
      releaseRequest();
      if (this.sidebarSessions) {
        this.sidebarSessions.requestFinished(
          this,
          sidebarRequestId,
          sidebarOutcome,
          responseCaptured || sidebarOutcome === "failed",
        );
      } else if (sidebarOutcome === "completed" && !this.disposed) {
        void this.refreshRecentSessions();
      }
      this.postState();
    }
  }

  private async finishCheckpoint(status: CheckpointStatus): Promise<void> {
    if (status === "process-exit" && this.checkpointSettlement) {
      await this.changeTracker.finishRequest(status).catch(() => {});
    }
    if (this.trackCurrentRequestChanges && !this.checkpointSettlement) {
      const owner = this.checkpointOwner;
      this.trackCurrentRequestChanges = false;
      const current = () => this.checkpointOwner === owner && owner?.() === true;
      this.checkpointSettlement = this.changeTracker
        .finishRequest(status, current)
        .then((changes) => {
          if (changes && current()) this.changes = changes;
        })
        .catch((error) => {
          this.logFailure("sidebar-action", error, true);
        });
    }
    await this.checkpointSettlement;
  }

  private isForegroundRequestActive(): boolean {
    return this.requestGate.isPending || this.runtime.currentState.busy || this.proposals.isBusy;
  }

  private async runBackground(rawText: string, isolated: boolean, composerRevision: number): Promise<void> {
    this.sidebarSessions?.assertComposerContext(this);
    if (this.preparedEditorRequest)
      throw new Error("Cancel the prepared editor action before starting background work.");
    const input = parseComposerInput(rawText);
    if (input.kind === "shell") throw new Error("Direct shell is available only in the idle session composer.");
    const text = input.text.trim();
    if (!text) {
      throw new Error("Enter a message before starting a background or worktree agent.");
    }
    if (text.length > maxInputCharacters) {
      throw new Error(`Messages are limited to ${maxInputCharacters.toLocaleString()} characters.`);
    }

    const releaseSubmission = this.backgroundSubmissionGate.acquire();
    this.postState();
    try {
      const confirmation = await vscode.window.showWarningMessage(
        isolated
          ? "Start an autonomous Pi agent in a detached Git worktree created from HEAD?"
          : "Start an autonomous Pi agent that can edit the current workspace and run shell commands?",
        { modal: true },
        isolated ? "Start Worktree Agent" : "Start Background Agent",
      );
      if (!confirmation) {
        return;
      }
      this.sidebarSessions?.assertComposerContext(this);
      if (this.preparedEditorRequest)
        throw new Error("Cancel the prepared editor action before starting background work.");
      const submittedAttachmentIds = this.attachments.values.map((attachment) => attachment.id);
      const contexts = this.attachments.textContexts;
      const images = this.attachments.images;
      await this.backgroundAgents.start(text, contexts, images, this.runtime.currentCwd, isolated);
      this.attachments.consume(submittedAttachmentIds);
      this.postMessage({ type: "clearInput", expectedText: rawText, expectedRevision: composerRevision });
      this.postNotice(isolated ? "Started an isolated worktree agent." : "Started a background agent.", "info");
    } finally {
      releaseSubmission();
      this.postState();
    }
  }

  private async cleanupBackgroundWorktree(id: string): Promise<void> {
    const confirmation = await vscode.window.showWarningMessage(
      "Remove this isolated worktree, including committed or uncommitted results that may not have been imported? This cannot be undone by Pi.",
      { modal: true },
      "Remove Worktree",
    );
    if (confirmation === "Remove Worktree") {
      await this.backgroundAgents.cleanupWorktree(id);
    }
  }

  private async resumeBackground(id: string): Promise<void> {
    if (this.isForegroundRequestActive()) {
      throw new Error("Cancel or wait for the foreground request before resuming a background session.");
    }
    const sessionFile = await this.backgroundAgents.openSession(id);
    await this.runtime.switchSession(sessionFile);
    await this.finishSessionTransition("Background Pi session resumed");
  }

  private async newSession(): Promise<void> {
    if (this.sidebarSessions) {
      await this.sidebarSessions.create();
      return;
    }
    if (this.isForegroundRequestActive()) {
      this.postMessage({ type: "newSessionRejected" });
      this.postNotice("Cancel or wait for the active request before starting a new session.", "warning");
      return;
    }
    await this.runtime.newSession();
    await this.resetConversation("New Pi session");
    await this.refreshRecentSessions();
    this.postMessage({ type: "newSessionAccepted" });
  }

  private async deleteSession(): Promise<void> {
    if (this.isForegroundRequestActive()) {
      this.postNotice("Cancel or wait for the active request before deleting the session.", "warning");
      return;
    }
    const sessionName = this.runtime.currentState.sessionName;
    const target = sessionName ? `“${sessionName}”` : "this session";
    const confirmation = await vscode.window.showWarningMessage(
      `Delete ${target}? Its persistent Pi session file will be moved to Trash.`,
      { modal: true },
      "Delete Session",
    );
    if (confirmation !== "Delete Session") return;
    const sessionBeforeDelete = this.runtime.currentState;
    this.status = "Deleting session…";
    this.postState();
    const outcome = await deleteConversationWithTrashFallback({
      moveToTrash: () => this.runtime.deleteSession(),
      confirmPermanent: async (trashError) => {
        this.status = "Session kept · Trash unavailable";
        this.postNotice("Trash is unavailable for this file provider. The session was kept.", "warning", true);
        this.postState();
        const accepted =
          (await vscode.window.showWarningMessage(
            `Trash is unavailable. Permanently delete ${target}? This cannot be undone.`,
            { modal: true },
            "Delete Permanently",
          )) === "Delete Permanently";
        this.logger.record("info", "permanent-confirmation", {
          operationId: trashError.operationId,
          result: accepted ? "accepted" : "cancelled",
        });
        return accepted;
      },
      deletePermanently: async (trashError) => {
        this.status = "Permanently deleting session…";
        this.postState();
        await this.runtime.deleteSessionPermanently(trashError.sessionFile, trashError.operationId);
      },
    });
    if (outcome.status === "deleted") {
      this.drafts.deleteSession(sessionBeforeDelete.sessionFile);
      const next = this.runtime.currentState.connected ? "New Pi session" : "Reconnect available";
      await this.resetConversation(
        `${outcome.permanently ? "Session permanently deleted" : "Session deleted"} · ${next}`,
      );
      await this.refreshRecentSessions();
      return;
    }

    const status = outcome.status === "failed" ? "Session kept · Delete failed" : "Session kept · Trash unavailable";
    if (outcome.status === "failed") {
      this.postNotice(
        outcome.permanently
          ? "The session could not be permanently deleted and was kept."
          : "The session could not be moved to Trash and was kept.",
        "error",
        true,
      );
    }
    if (runtimeSessionIdentityChanged(sessionBeforeDelete, this.runtime.currentState)) {
      await this.resetConversation(`${status} · Replacement Pi session`);
    } else {
      this.status = status;
      this.postState();
    }
  }

  private async resetConversation(status: string, preserveAttachments = false): Promise<void> {
    this.invalidateHistory();
    this.historyWindow = emptyConversationHistory();
    this.historyAvailable = false;
    this.historyLoading = false;
    this.changeTracker.resetSession();
    this.checkpointOwner = undefined;
    this.queuedTranscriptPresentations.clear();
    this.assistantStream = undefined;
    this.characterBudgetDeferred = false;
    this.messages = [];
    this.tools = [];
    this.changes = [];
    this.proposals.clear();
    this.preparedEditorRequest = undefined;
    this.retryRequest = undefined;
    this.historyRecoveryAvailable = false;
    this.trackCurrentRequestChanges = false;
    if (!preserveAttachments) this.attachments.clear();
    await this.persistMessages();
    this.status = status;
    this.postState();
  }

  public async reloadResources(): Promise<boolean> {
    if (this.attachments.summaries.length) throw new Error("Remove attachments before reloading Pi resources.");
    if (this.isForegroundRequestActive()) throw new Error("Wait for Pi before reloading resources.");
    const reloaded = await this.runtime.reloadResources();
    if (reloaded) {
      this.attachments.clearPins();
      this.proposals.clear();
      this.clearToolMessages();
      this.retryRequest = undefined;
      this.status = "Pi resources reloaded";
      this.postState();
    }
    return reloaded;
  }

  public async restartSessionProcess(): Promise<boolean> {
    if (this.isForegroundRequestActive()) throw new Error("Wait for Pi before restarting.");
    const restarted = await this.runtime.restartSessionProcess();
    if (restarted) {
      this.proposals.clear();
      this.clearToolMessages();
      this.retryRequest = undefined;
      this.attachments.clearPins();
      await this.syncMessagesFromPi(false, undefined, "history-refresh", true);
      this.status = "Pi restarted · No requests replayed";
      this.postState();
    }
    return restarted;
  }

  public async returnFromTerminal(): Promise<void> {
    if (await this.runtime.returnFromTerminal()) {
      this.attachments.clearPins();
      await this.finishSessionTransition("Pi returned from terminal", true);
    }
  }

  public async browseSessionTree(revision?: number): Promise<void> {
    if (this.isForegroundRequestActive()) throw new Error("Wait for Pi before branching.");
    const result = await this.runtime.chooseSessionBranch(async (tree) => {
      const selection = await vscode.window.showQuickPick(
        [
          { label: "Clone active branch into a new session", entryId: undefined, clone: true },
          ...tree.entries.map((entry) => ({
            label: `${"  ".repeat(Math.min(entry.depth, 12))}${entry.id === tree.leafId ? "● " : ""}${entry.role ?? entry.type}: ${entry.text.slice(0, 160) || "(no text)"}`,
            description: entry.label,
            detail: entry.id,
            entryId: entry.id,
            clone: false,
          })),
        ],
        { title: "Pi session tree · Does not restore workspace files or Git state", matchOnDescription: true },
      );
      if (!selection) return undefined;
      const action = selection.clone
        ? "clone"
        : await vscode.window.showQuickPick(["Navigate without summary", "Fork from user message"], {
            title: "Branch operation · No model request or branch summary",
          });
      if (!action) return undefined;
      return {
        action: action === "clone" ? "clone" : action === "Fork from user message" ? "fork" : "navigate",
        targetId: selection.entryId,
      };
    });
    if (result.cancelled) return;
    await this.finishSessionTransition("Pi branch selected · Workspace files unchanged");
    if (result.text) this.postMessage({ type: "restoreBranchDraft", text: result.text, expectedRevision: revision });
  }

  private async finishSessionTransition(status: string, preserveAttachments = false): Promise<void> {
    if (!this.cyclingSession) this.sessionCycle = [];
    await this.resetConversation(status, preserveAttachments);
    try {
      await this.syncMessagesFromPi(false, undefined, "history-refresh", true);
      await this.refreshRecentSessions(false);
    } catch {
      this.historyRecoveryAvailable = this.runtime.currentState.connected;
      this.postNotice("Session changed, but history could not refresh. Do not repeat the operation.", "warning", true);
    }
    this.postState();
    this.navigate("showSessionDetail");
  }

  private async compact(customInstructions?: string, onAccepted?: () => void): Promise<void> {
    if (this.isForegroundRequestActive()) {
      this.postNotice("Cancel or wait for the active request before compacting the session.", "warning");
      return;
    }
    this.status = "Compacting context…";
    this.postState();
    await this.runtime.compact(customInstructions, onAccepted);
    try {
      await this.syncMessagesFromPi(false, undefined, "history-compaction", true);
      this.historyRecoveryAvailable = false;
      this.status = "Context compacted";
    } catch {
      const failure = historySyncFailureState(this.runtime.currentState.connected);
      this.historyRecoveryAvailable = failure.historyRecoveryAvailable;
      this.status = "Context compacted · History refresh failed";
      this.postNotice(
        failure.historyRecoveryAvailable
          ? "Context was compacted, but history refresh failed. Use Refresh history. Do not repeat compaction."
          : "Context was compacted, but Pi disconnected before history refresh. Reconnect. Do not repeat compaction.",
        "warning",
        true,
      );
    }
    this.postState();
  }

  private async revertChange(id: string): Promise<void> {
    const change = this.changes.find((item) => item.id === id);
    if (!change) {
      throw new Error("The selected Pi change is no longer available.");
    }
    if (this.isForegroundRequestActive()) throw new Error("Wait for Pi before restoring a file.");
    const release = this.requestGate.acquire();
    this.postState();
    try {
      this.changeTracker.checkRestore(id);
      const confirmation = await vscode.window.showWarningMessage(
        `Revert Pi's change to ${change.label}?`,
        { modal: true },
        "Revert File",
      );
      if (confirmation !== "Revert File") return;
      this.changes = this.changeTracker.revert(id);
    } finally {
      this.proposals.clear();
      this.backgroundAgents.invalidateResults();
      this.changes = this.changeTracker.changes;
      release();
      this.postState();
    }
  }

  private async nameSession(): Promise<void> {
    const name = await this.chooseCurrent(() =>
      vscode.window.showInputBox({
        title: "Name Pi Session",
        value: this.runtime.currentState.sessionName ?? "",
        prompt: "Set a name for the current persistent Pi session.",
        ignoreFocusOut: true,
      }),
    );
    if (name === undefined) {
      return;
    }
    await this.runtime.setSessionName(name.trim());
    await this.refreshRecentSessions();
  }

  private assertNavigationWorkspace(): void {
    if (this.disposed) throw new Error("The Pi view is no longer available.");
    if (!vscode.workspace.isTrusted) throw new Error("Pi requires a trusted workspace.");
    if (vscode.workspace.workspaceFolders?.[0]?.uri.scheme !== "file")
      throw new Error("Pi requires a file-backed workspace.");
  }

  private async withSessionNavigation(action: () => Promise<void>, start = false): Promise<void> {
    this.assertNavigationWorkspace();
    const release = this.sessionNavigationGate.acquire();
    const cwd = this.runtime.currentCwd;
    const view = this.view;
    try {
      if (start) await this.runtime.ensureStarted();
      this.assertNavigationWorkspace();
      if (cwd !== this.runtime.currentCwd || view !== this.view)
        throw new Error("Pi changed while preparing session navigation. Try again.");
      this.assertSettingsIdle();
      await action();
    } catch (error) {
      this.sessionCycle = [];
      this.logFailure("sidebar-action", error);
      this.postNotice("Session navigation failed. Check the current session before trying again.", "warning", true);
      throw error;
    } finally {
      release();
    }
  }

  private async discoverNavigationSessions(): Promise<PiSessionSummary[]> {
    const active = this.runtime.currentState.sessionFile;
    if (!active) throw new Error("Pi has no current session location. Reconnect before switching sessions.");
    const sessions = await listRecentPiSessions(active, this.runtime.currentCwd);
    if (!sessions) throw new Error("Session discovery failed. The previous index cannot authorize switching.");
    return sessions;
  }

  public async quickSwitchSession(): Promise<void> {
    if (this.sidebarSessions) return this.sidebarSessions.quickSwitch();
    await this.withSessionNavigation(async () => {
      const selected = await this.chooseCurrent(async (assertCurrent) => {
        const sessions = await this.discoverNavigationSessions();
        assertCurrent();
        this.assertNavigationWorkspace();
        const active = this.runtime.currentState.sessionFile;
        const text = (value: string, limit: number) =>
          value
            // biome-ignore lint/suspicious/noControlCharactersInRegex: Remove control characters from native picker text.
            .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, " ")
            .replace(/\$\(/g, "＄(")
            .slice(0, limit);
        const items = sessions.map((session) => ({
          label: text(session.title ?? emptySessionTitle, 160),
          description: `${session.path === active ? "Current · " : ""}${text(session.sessionId, 200)}`,
          session,
        }));
        if (!items.length) {
          this.postNotice("No saved Pi sessions are available in this workspace.", "info");
          return undefined;
        }
        const choice = await vscode.window.showQuickPick(items, {
          title: "Switch Pi Session",
          placeHolder: "Search recent saved sessions in this workspace",
          matchOnDescription: true,
        });
        if (choice && !items.includes(choice)) throw new Error("The selected session was not offered.");
        return choice?.session;
      });
      if (!selected) return;
      this.sessionCycle = [];
      if (selected.path === this.runtime.currentState.sessionFile) return;
      await this.switchToSession(selected.path, "Pi session resumed", selected.sessionId);
      await this.reveal();
    }, true);
  }

  public async cycleSession(direction: -1 | 1): Promise<void> {
    if (this.sidebarSessions) return this.sidebarSessions.cycleSession(direction);
    await this.withSessionNavigation(async () => {
      const sessions = await this.chooseCurrent(() => this.discoverNavigationSessions());
      if (!sessions) return;
      if (!sessions.length) {
        this.postNotice("No saved Pi sessions are available in this workspace.", "info");
        return;
      }
      const origin = JSON.stringify([this.runtime.currentCwd, this.runtime.clientGeneration]);
      const membership = new Set(sessions.map((session) => `${session.path}\0${session.sessionId}`));
      if (
        origin !== this.sessionCycleOrigin ||
        this.submissionSessionIdentity() !== this.sessionCycleIdentity ||
        this.sessionCycle.length !== sessions.length ||
        this.sessionCycle.some((session) => !membership.has(`${session.path}\0${session.sessionId}`))
      ) {
        this.sessionCycle = sessions;
        this.sessionCycleOrigin = origin;
      }
      const current = this.sessionCycle.findIndex((session) => session.path === this.runtime.currentState.sessionFile);
      const index =
        current < 0
          ? direction === 1
            ? 0
            : this.sessionCycle.length - 1
          : (current + direction + this.sessionCycle.length) % this.sessionCycle.length;
      const selected = this.sessionCycle[index]!;
      if (selected.path === this.runtime.currentState.sessionFile) return;
      this.cyclingSession = true;
      try {
        await this.switchToSession(selected.path, "Pi session resumed", selected.sessionId);
        this.sessionCycleIdentity = this.submissionSessionIdentity();
        await this.reveal();
      } finally {
        this.cyclingSession = false;
      }
    }, true);
  }

  private async switchRecentSession(id: string): Promise<void> {
    if (this.sidebarSessions) {
      await this.sidebarSessions.select(id);
      return;
    }
    if (this.isForegroundRequestActive() || this.sessionNavigationGate.isPending) {
      this.postMessage({ type: "sessionSwitchRejected" });
      this.postNotice("Cancel or wait for the active request before switching sessions.", "warning");
      return;
    }
    await this.withSessionNavigation(async () => {
      const selected = this.recentSessions.find((session) => session.key === id);
      if (!selected)
        throw new Error(
          "The selected session is no longer in the recent session list. Refresh Sessions and try again.",
        );
      if (selected.path === this.runtime.currentState.sessionFile) {
        this.postState();
        return;
      }
      await this.switchToSession(selected.path, "Pi session resumed", selected.sessionId);
    });
  }

  private async switchToSession(sessionFile: string, status: string, expectedSessionId?: string): Promise<void> {
    this.assertNavigationWorkspace();
    this.assertSettingsIdle();
    const release = this.requestGate.acquire();
    try {
      await this.runtime.switchSession(sessionFile, expectedSessionId);
      await this.finishSessionTransition(status);
    } finally {
      release();
      this.postState();
    }
  }

  private async resumeSession(): Promise<void> {
    if (this.sidebarSessions) {
      await this.sidebarSessions.resume();
      return;
    }
    if (this.isForegroundRequestActive()) {
      this.postNotice("Cancel or wait for the active request before switching sessions.", "warning");
      return;
    }
    await this.withSessionNavigation(async () => {
      const selection = await this.chooseCurrent(() =>
        vscode.window.showOpenDialog({
          title: "Resume Pi Session",
          defaultUri: vscode.Uri.file(path.join(homedir(), ".pi", "agent", "sessions")),
          canSelectFiles: true,
          canSelectFolders: false,
          canSelectMany: false,
          filters: { "Pi sessions": ["jsonl"] },
          openLabel: "Resume Session",
        }),
      );
      const session = selection?.[0];
      if (session) await this.switchToSession(session.fsPath, "Pi session resumed");
    });
  }

  private async pickPiCommand(skillsOnly = false, expectedText?: string, expectedRevision?: number): Promise<void> {
    const commands = discoverSlashCommands(this.runtime.currentState.commands, skillsOnly);
    if (commands.length === 0) {
      this.postNotice(
        skillsOnly
          ? "Pi did not discover any skills. Check Pi skill configuration and project-resource approval, then run /reload."
          : "Pi did not discover any extension commands, prompt templates, or skills. Check Pi resources, then run /reload.",
        "info",
      );
      return;
    }
    const items = commands.map((command) => ({
      label: `/${command.name}`,
      description: command.source,
      detail: command.description,
      command: command.name,
    }));
    const selected = await this.chooseCurrent(() =>
      vscode.window.showQuickPick(items, {
        title: skillsOnly ? "Pi Skills" : "Pi Commands, Prompts, and Skills",
        placeHolder: skillsOnly
          ? "Search loaded skills by name or description"
          : "Search loaded commands and resources",
        matchOnDescription: true,
        matchOnDetail: true,
      }),
    );
    if (selected && items.includes(selected)) {
      this.postMessage({
        type: "setInput",
        text: `/${selected.command} `,
        ...(expectedRevision !== undefined ? { expectedText, expectedRevision } : {}),
      });
    }
  }

  private async exportSession(): Promise<void> {
    if (this.sessionWindow && this.sessionWindow.current.controller !== this)
      throw new Error("Select this session before exporting.");
    await vscode.commands.executeCommand("pi.exportSession");
  }

  private async refreshImportedSession(): Promise<void> {
    await this.resetConversation("Pi session imported");
    await this.syncMessagesFromPi(true, undefined, "history-refresh", true);
    await this.refreshRecentSessions(false);
    this.status = "Pi session imported";
    this.postState();
    this.navigate("showSessionDetail");
  }

  private handleRuntimeEvent(event: PiRpcEvent): void {
    if (event.type === "process_exit") this.dispatch.invalidate();
    if (
      [
        "message_end",
        "shell_execution",
        "compaction_start",
        "compaction_end",
        "queue_instruction_delivered",
        "auto_retry_start",
        "session_imported",
      ].includes(event.type)
    ) {
      this.invalidateHistory();
      this.historyLoading = false;
      this.historyAvailable = false;
    }
    if (
      event.type === "process_exit" ||
      event.type === "session_imported" ||
      event.type === "resources_reloaded" ||
      (event.type === "extension_ui_reset" && !this.cyclingSession)
    )
      this.sessionCycle = [];
    if (event.type === "session_imported") {
      void this.refreshImportedSession().catch(() => {
        this.postNotice(
          "The imported session is active, but history could not be refreshed. Refresh Pi before sending.",
          "warning",
          true,
        );
      });
      return;
    }
    if (event.type === "resources_reloaded" && (event.action === "reload" || event.action === "restart")) {
      this.attachments.clearPins();
      this.proposals.clear();
      this.clearToolMessages();
      this.retryRequest = undefined;
      this.assistantStream = undefined;
      this.characterBudgetDeferred = false;
      this.invalidateHistory();
      this.historyLoading = false;
      this.historyAvailable = false;
    } else if (
      event.type === "shell_execution" &&
      typeof event.id === "string" &&
      typeof event.command === "string" &&
      typeof event.excludeFromContext === "boolean"
    ) {
      const content = formatBashExecutionText(
        event.command,
        event.excludeFromContext,
        parseBashResultView(event.result),
        event.state === "running" ? "running" : event.state === "uncertain" ? "uncertain" : "finished",
      );
      const message: SidebarMessage = { id: `shell-${event.id}`, role: "shell", content };
      const existing = this.messages.findIndex((candidate) => candidate.id === message.id);
      if (existing >= 0) this.messages[existing] = message;
      else this.messages.push(message);
      this.messages = limitSidebarMessages(
        this.messages,
        maxMessages,
        maxStoredCharacters,
        this.characterBudgetDeferred,
      );
      this.status =
        event.state === "running"
          ? "Running shell…"
          : event.state === "uncertain"
            ? "Shell execution uncertain · Inspect effects"
            : "Shell finished";
    } else if (event.type === "queue_instruction_delivered") {
      const instruction = isRecord(event.instruction) ? event.instruction : undefined;
      const id = instruction ? stringValue(instruction.id) : undefined;
      const text = instruction ? stringValue(instruction.text) : undefined;
      if (id && text !== undefined) {
        const presentation = this.queuedTranscriptPresentations.get(id);
        const message = presentation?.message ?? { id: `pi-queued-${id}`, role: "user" as const, content: text };
        this.queuedTranscriptPresentations.delete(id);
        if (!this.messages.some((candidate) => candidate.id === message.id)) {
          this.messages = limitSidebarMessages(
            [...this.messages, message],
            maxMessages,
            maxStoredCharacters,
            this.characterBudgetDeferred,
          );
          void this.persistMessages();
        }
      }
    } else if (event.type === "agent_start") {
      this.characterBudgetDeferred = true;
      this.invalidateHistory();
      this.historyLoading = false;
      this.historyAvailable = false;
      this.status = "Pi is working…";
    } else if (event.type === "message_start") {
      const message = isRecord(event.message) ? event.message : undefined;
      this.invalidateHistory();
      this.historyLoading = false;
      this.historyAvailable = false;
      this.firstMessageTitle ??= userMessageTitle(message);
      this.assistantStream = message?.role === "assistant" ? this.createAssistantStream(message) : undefined;
    } else if (event.type === "message_update") {
      const update = isRecord(event.assistantMessageEvent) ? event.assistantMessageEvent : undefined;
      const message = this.assistantStream?.update(update);
      if (message) this.upsertAssistantMessage(message);
      if (update?.type === "text_delta") {
        if (message) this.scheduleState("textDelta");
        return;
      }
      if (update?.type === "thinking_delta") this.status = "Pi is thinking…";
    } else if (event.type === "message_end") {
      const message = isRecord(event.message) ? event.message : undefined;
      if (message?.role === "assistant") {
        const stream = this.assistantStream ?? this.createAssistantStream(message);
        this.upsertAssistantMessage(stream.complete(message.content));
        this.assistantStream = undefined;
      }
    } else if (event.type === "tool_execution_start") {
      const toolName = stringValue(event.toolName) ?? "tool";
      if (this.trackCurrentRequestChanges) {
        this.changeTracker.captureToolEvent(event);
        this.currentRequestSideEffects.record(undefined, toolName);
      }
      this.upsertTool({
        id: stringValue(event.toolCallId) ?? randomUUID(),
        name: toolName,
        status: "running",
        summary: toolOperationSummary(toolName, event.args),
        input: boundToolText(safeJson(event.args, Number.MAX_SAFE_INTEGER), maxToolOutputCharacters),
      });
      this.status = `Running ${stringValue(event.toolName) ?? "tool"}…`;
    } else if (event.type === "tool_execution_update") {
      const id = stringValue(event.toolCallId);
      const tool = this.tools.find((activity) => activity.id === id);
      if (tool) {
        this.updateTool(tool.id, { output: extractToolText(event.partialResult, maxToolOutputCharacters, tool.name) });
      }
    } else if (event.type === "tool_execution_end") {
      const id = stringValue(event.toolCallId);
      const tool = this.tools.find((activity) => activity.id === id);
      if (tool) {
        this.updateTool(tool.id, {
          status: event.isError ? "error" : "success",
          output: extractToolText(event.result, maxToolOutputCharacters, tool.name),
        });
      }
    } else if (event.type === "compaction_start") {
      this.status = "Compacting Pi context…";
    } else if (event.type === "auto_retry_start") {
      this.assistantStream = undefined;
      this.status = "Retrying Pi request…";
    } else if (event.type === "agent_settled") {
      // Turn boundary: apply the character budget once instead of per post mid-turn.
      this.characterBudgetDeferred = false;
      this.messages = limitSidebarMessages(this.messages, maxMessages, maxStoredCharacters);
      this.status = this.requestLifecycle.wasCancelled ? "Cancelling Pi request…" : "Finishing Pi response…";
      this.foregroundCancellable = false;
      this.assistantStream = undefined;
      this.queuedTranscriptPresentations.clear();
      void this.finishCheckpoint(this.requestLifecycle.wasCancelled ? "cancelled" : "completed");
    } else if (event.type === "extension_ui_reset") {
      this.extensionUi.clear();
      this.invalidateHistory();
      this.historyLoading = false;
      this.historyAvailable = false;
    } else if (event.type === "process_exit") {
      this.extensionUi.clear();
      this.invalidateHistory();
      this.historyLoading = false;
      this.historyAvailable = false;
      this.assistantStream = undefined;
      this.queuedTranscriptPresentations.clear();
      // An abnormal exit skips agent_settled, so apply the budget here.
      this.characterBudgetDeferred = false;
      this.messages = limitSidebarMessages(this.messages, maxMessages, maxStoredCharacters);
      void this.finishCheckpoint("process-exit");
      this.status = "Disconnected · Reconnect available";
    } else if (event.type === "runtime_warning" || event.type === "protocol_error") {
      // Runtime records diagnostics even when this view is closed; do not log them again here.
      this.postNotice(runtimeNoticeSummary(event), "warning", true);
    } else if (event.type === "extension_ui_request") {
      void this.handleExtensionUiRequest(event).catch((error) => {
        this.logFailure("sidebar-action", error);
        this.postNotice("The Pi extension UI request failed.", "error", true);
      });
    }
    this.scheduleState();
  }

  private async handleExtensionUiRequest(event: PiRpcEvent): Promise<void> {
    const id = stringValue(event.id);
    const method = stringValue(event.method);
    if (!id || !method) {
      return;
    }

    // Dialogs use origin-bound ExtensionUiDialogs; keyed updates expect no response.
    if (method === "setStatus" || method === "setWidget") {
      if (this.extensionUi.update(event)) this.scheduleState();
    } else if (method === "notify") {
      const message = stringValue(event.message) ?? "Pi notification";
      const notifyType = stringValue(event.notifyType);
      if (notifyType === "error") {
        await vscode.window.showErrorMessage(message);
      } else if (notifyType === "warning") {
        await vscode.window.showWarningMessage(message);
      } else {
        await vscode.window.showInformationMessage(message);
      }
    } else if (method === "setTitle") {
      if (this.view) {
        const title = stringValue(event.title) ?? "Chat";
        this.view.title = this.surface?.label ? `${this.surface.label}: ${title}` : title;
      }
    } else if (method === "set_editor_text") {
      this.postMessage({ type: "setInput", text: stringValue(event.text) ?? "" });
    }
  }

  private createAssistantStream(message: Record<string, unknown>): SidebarAssistantStream {
    const timestamp = message.timestamp;
    const prefix =
      typeof timestamp === "number" && Number.isSafeInteger(timestamp) ? `pi-assistant-${timestamp}-` : undefined;
    const occurrence = this.messages.reduce((next, candidate) => {
      if (!prefix || !candidate.id.startsWith(prefix)) return next;
      const previous = Number(candidate.id.slice(prefix.length));
      return Number.isSafeInteger(previous) ? Math.max(next, previous + 1) : next;
    }, 0);
    return new SidebarAssistantStream(prefix ? `${prefix}${occurrence}` : randomUUID(), maxStoredCharacters);
  }

  private upsertAssistantMessage(message: SidebarMessage): void {
    const existing = this.messages.some((candidate) => candidate.id === message.id);
    const messages = existing
      ? this.messages.flatMap((candidate) =>
          candidate.id === message.id ? (message.content || message.thinking?.length ? [message] : []) : [candidate],
        )
      : message.content || message.thinking?.length
        ? [...this.messages, message]
        : this.messages;
    this.messages = limitSidebarMessages(messages, maxMessages, maxStoredCharacters, this.characterBudgetDeferred);
  }

  private upsertTool(activity: ToolActivity): void {
    const message: SidebarMessage = { id: `tool-${activity.id}`, role: "tool", content: "", tool: activity };
    const existing = this.messages.findIndex((candidate) => candidate.id === message.id);
    if (existing >= 0) this.messages[existing] = message;
    else this.messages.push(message);
    this.messages = limitSidebarMessages(this.messages, maxMessages, maxStoredCharacters, this.characterBudgetDeferred);
    this.refreshTools();
  }

  private updateTool(id: string, changes: Partial<ToolActivity>): void {
    const tool = this.messages.find((message) => message.role === "tool" && message.tool?.id === id)?.tool;
    if (tool) this.upsertTool({ ...tool, ...changes });
  }

  private refreshTools(): void {
    this.tools = this.messages.flatMap((message) => (message.role === "tool" && message.tool ? [message.tool] : []));
  }

  private clearToolMessages(): void {
    this.messages = this.messages.filter((message) => message.role !== "tool");
    this.tools = [];
  }

  private submissionSessionIdentity(): string {
    return JSON.stringify([
      this.runtime.currentCwd,
      this.runtime.currentState.sessionFile,
      this.runtime.currentState.sessionId,
    ]);
  }

  private async restoreLatestHistoryForSubmission(origin: string): Promise<void> {
    const changed = () =>
      new Error(
        "The conversation changed while preparing submission. Review the current session before sending again.",
      );
    if (origin !== this.submissionSessionIdentity()) throw changed();
    const expectedRevision = this.historySyncRevision + 1;
    await this.syncMessagesFromPi();
    if (
      origin !== this.submissionSessionIdentity() ||
      this.historySyncRevision !== expectedRevision ||
      !this.historyAvailable ||
      this.historyWindow.mode !== "latest"
    )
      throw changed();
    this.historyAvailable = false;
  }

  private canBrowseHistory(): boolean {
    const state = this.runtime.currentState;
    return (
      state.connected &&
      !this.isForegroundRequestActive() &&
      !this.backgroundSubmissionGate.isPending &&
      !this.historyLoading &&
      !this.runtime.hasPendingExtensionDialogs &&
      !state.pendingQueue?.steering.length &&
      !state.pendingQueue?.followUp.length &&
      !state.queue?.steering.length &&
      !state.queue?.followUp.length
    );
  }

  private async syncMessagesFromPi(
    verifiedImport = false,
    historyBefore?: number,
    event: "history-load" | "history-refresh" | "history-compaction" = "history-refresh",
    operationCompleted = false,
    browsing = false,
  ): Promise<void> {
    if (!browsing) this.historyPages.clear();
    const operationId = this.logger.operation();
    const generation = this.runtime.clientGeneration;
    const failed = (error: unknown) =>
      this.logger.record("warn", event, {
        operationId,
        generation,
        result: "failed",
        operationCompleted,
        category: safeErrorCategory(error),
        errorCode: safeErrorCode(error),
      });
    const discarded = () =>
      this.logger.record("debug", "history-stale", { operationId, generation, result: "discarded" });
    if (!this.runtime.currentState.connected) {
      const failure = historySyncFailureState(false);
      this.status = failure.status;
      this.historyRecoveryAvailable = failure.historyRecoveryAvailable;
      this.postState();
      const error = new Error("Pi disconnected before conversation history could be synchronized.");
      failed(error);
      throw error;
    }
    if (verifiedImport ? this.requestGate.isPending : this.runtime.currentState.busy) {
      const error = new Error("Wait for Pi to finish before refreshing conversation history.");
      failed(error);
      throw error;
    }
    const revision = ++this.historySyncRevision;
    const session = this.submissionSessionIdentity();
    this.historyPages.bind(JSON.stringify([generation, session]));
    const current = () =>
      !this.disposed &&
      generation === this.runtime.clientGeneration &&
      historyRequestIsCurrent(
        { generation: revision, session },
        {
          generation: this.historySyncRevision,
          session: this.submissionSessionIdentity(),
          busy: verifiedImport ? this.requestGate.isPending : this.runtime.currentState.busy,
        },
      );
    this.historyLoading = true;
    this.postState();
    try {
      let page = browsing ? this.historyPages.get(historyBefore, (id) => this.imageAssets.has(id)) : undefined;
      const fetched = page === undefined;
      if (!page) {
        this.historyPages.clear();
        const values = await this.runtime.getMessages();
        if (!current()) {
          discarded();
          return;
        }
        const textHistory = indexTextHistory(values);
        const convertPage = (before?: number) => this.historyPage(values, before, textHistory);
        page = convertPage(historyBefore);
        if (textHistory) {
          if (page.window.start > 0) {
            const earlier = convertPage(page.window.start);
            if (historyBefore === undefined && earlier.window.start > 0 && earlier.window.start < page.window.start) {
              this.historyPages.remember(earlier.window.start, convertPage(earlier.window.start));
            }
            this.historyPages.remember(page.window.start, earlier);
          }
          if (browsing && historyBefore !== undefined) this.historyPages.remember(undefined, convertPage());
          this.historyPages.remember(historyBefore, page);
        }
      }
      this.historyWindow = page.window;
      this.historyAvailable = true;
      if (page.messages.length > 0 || this.runtime.currentState.sessionId) {
        this.messages = limitSidebarMessages(page.messages, maxMessages, maxStoredCharacters);
        // Older windows and cached navigation must not replace the persisted latest-window cache.
        if (fetched && historyBefore === undefined) await this.persistMessages({ operationId, generation });
      }
      if (!current()) {
        discarded();
        return;
      }
      this.historyRecoveryAvailable = false;
      this.postState();
    } catch (error) {
      if (!current()) {
        discarded();
        return;
      }
      failed(error);
      this.historyAvailable = false;
      const failure = historySyncFailureState(this.runtime.currentState.connected);
      this.status = failure.status;
      this.historyRecoveryAvailable = failure.historyRecoveryAvailable;
      this.postState();
      throw error;
    } finally {
      if (revision === this.historySyncRevision) {
        this.historyLoading = false;
        this.postState();
      }
    }
  }

  private historyPage(
    values: readonly unknown[],
    before?: number,
    textHistory?: TextHistoryIndex,
  ): ConversationHistoryPage {
    let window = emptyConversationHistory();
    const messages = convertPiMessages(values, {
      imageAssets: this.imageAssets,
      knownMessages: this.messages,
      maxMessages,
      maxCharacters: maxStoredCharacters,
      historyBefore: before,
      textHistory,
      onHistoryWindow: (value, firstUserTitle) => {
        this.firstMessageTitle ??= firstUserTitle;
        window = value;
      },
    });
    return { window, messages };
  }

  private invalidateHistory(): void {
    this.historySyncRevision += 1;
    this.historyPages.clear();
  }

  private async refreshRecentSessions(post = true): Promise<void> {
    if (this.disposed) return;
    if (this.sidebarSessions) return this.sidebarSessions.refresh();
    const revision = ++this.sessionRefreshRevision;
    const correlation = { operationId: this.logger.operation(), generation: this.runtime.clientGeneration };
    const runtime = this.runtime.currentState;
    const activeSessionFile = runtime.sessionFile;
    const cwd = this.runtime.currentCwd;
    if (!activeSessionFile) {
      this.recentSessions = [];
      if (post) this.postState();
      return;
    }

    try {
      const sessions = await listRecentPiSessions(activeSessionFile, cwd);
      if (
        revision !== this.sessionRefreshRevision ||
        correlation.generation !== this.runtime.clientGeneration ||
        cwd !== this.runtime.currentCwd ||
        activeSessionFile !== this.runtime.currentState.sessionFile
      ) {
        this.logger.record("debug", "history-stale", { ...correlation, result: "discarded" });
        return;
      }
      if (!sessions) return;
      this.recentSessions = sessions.some((session) => session.path === activeSessionFile)
        ? sessions
        : [
            {
              key: piSessionKey(activeSessionFile),
              path: activeSessionFile,
              sessionId: runtime.sessionId ?? "",
              title: this.sessionTitle(),
              updatedAt: Date.now(),
            },
            ...sessions,
          ].slice(0, 100);
    } catch (error) {
      if (
        revision !== this.sessionRefreshRevision ||
        correlation.generation !== this.runtime.clientGeneration ||
        cwd !== this.runtime.currentCwd ||
        activeSessionFile !== this.runtime.currentState.sessionFile
      ) {
        this.logger.record("debug", "history-stale", { ...correlation, result: "discarded" });
        return;
      }
      this.logFailure("history-refresh", error, undefined, correlation);
      // Keep the previous index on transient filesystem failures.
    }
    if (post) this.postState();
  }

  public async persistMessages(correlation?: Pick<LogMetadata, "operationId" | "generation">): Promise<void> {
    if (this.disposed || (this.sidebarSessions ? !this.sidebarSessions.isSelected(this) : this.surface)) return;
    try {
      // Reselecting a conversation while browsing older pages must not restore an old page on reload.
      const latest =
        this.historyWindow.mode === "latest"
          ? this.messages
          : (this.historyPages.get(undefined, (id) => this.imageAssets.has(id))?.messages ?? []);
      // The persisted copy obeys the character budget even while deferral is on.
      await this.context.workspaceState.update(
        storageKey,
        persistableSidebarMessages(limitSidebarMessages(latest, maxMessages, maxStoredCharacters)),
      );
    } catch (error) {
      this.logFailure("cache-save", error, undefined, correlation);
      this.postNotice("The conversation could not be saved in workspace storage.", "warning", true);
    }
  }

  private scheduleState(kind: "full" | "textDelta" = "full"): void {
    if (this.disposed) return;
    if (kind === "full") {
      this.refreshTools();
      this.fullStatePending = true;
    }
    if (this.renderTimer) return;
    this.renderTimer = setTimeout(() => {
      this.renderTimer = undefined;
      if (this.fullStatePending || !this.postTranscriptTail()) this.postState();
    }, 33);
  }

  private postTranscriptTail(): boolean {
    const previous = this.lastTranscript;
    const streamId = this.assistantStream?.id;
    if (!this.view || !this.webviewReady || !previous || !streamId) return false;
    const tail = assistantTextTail(previous.messages, this.messages, streamId);
    if (!tail || (!previous.tailHtml && !tail.thinking?.length)) return false;
    if (tail.content === previous.messages.at(-1)?.content) return true;
    const [html = ""] = this.markdownRenderer.renderBatch([tail.content]);
    if (!html && !tail.thinking?.length) return false;
    const patch: TranscriptTailPatch = {
      type: "transcriptTailPatch",
      baseRevision: this.transcriptRevision,
      id: tail.id,
      content: tail.content,
      html,
    };
    this.transcriptRevision += 1;
    this.lastTranscript = { messages: this.messages.slice(), tailHtml: html };
    this.postMessage({ ...patch });
    return true;
  }

  private postState(): void {
    clearTimeout(this.renderTimer);
    this.renderTimer = undefined;
    this.fullStatePending = false;
    this.refreshTools();
    const requestBusy = this.isForegroundRequestActive();
    const estimate = this.attachments.estimate;
    const attachmentSummaries = this.attachments.summaries;
    const visibleMessages = sidebarMessagesForWebview(
      this.messages,
      (assetId) => this.imageAssets.has(assetId) || this.imageAssetDelivery.has(assetId),
    );
    const html = this.markdownRenderer.renderBatch(
      visibleMessages.map((message) => (message.role === "shell" ? "" : message.content)),
    );
    const messages = visibleMessages.map((message, index) => ({
      ...message,
      html: message.role === "shell" ? `<pre class="shell-output">${escapeHtml(message.content)}</pre>` : html[index],
    }));
    this.lastTranscript = this.view
      ? { messages: this.messages.slice(), tailHtml: messages.at(-1)?.html ?? "" }
      : undefined;
    this.postMessage({
      type: "state",
      transcriptRevision: ++this.transcriptRevision,
      messages,
      tools: this.tools,
      extensionUi: this.extensionUi.state,
      changes: this.changes,
      proposals: this.proposals.states,
      backgroundTasks: this.backgroundAgents.states,
      status: this.status,
      attachments: attachmentSummaries,
      editorRequest: this.preparedEditorRequest
        ? {
            id: this.preparedEditorRequest.id,
            label: this.preparedEditorRequest.options.label,
            description: [
              this.preparedEditorRequest.request || "Describe the requested changes before sending.",
              ...this.attachments.values
                .filter((item) => this.preparedEditorRequest?.referenceIds.includes(item.id))
                .map((item) => `Selection: ${item.label}`),
            ].join("\n"),
            requiresInput: this.preparedEditorRequest.options.requiresInput === true,
          }
        : undefined,
      attachmentEstimate: {
        characters: estimate.characters,
        bytes: estimate.bytes,
        estimatedTextTokens: estimate.estimatedTextTokens,
        imageUsage: estimate.imageUsage,
      },
      fileCompletionSupport: this.fileCompletion.support,
      imageSupported: modelSupportsImages(this.runtime.currentState.model),
      retryAvailable: Boolean(this.retryRequest) && !requestBusy,
      historyRecoveryAvailable: this.historyRecoveryAvailable && !requestBusy,
      history: {
        ...this.historyWindow,
        truncated: this.historyWindow.truncated || messages.some((message) => message.truncated),
        generation: this.historySyncRevision,
        available: this.historyAvailable,
        loading: this.historyLoading,
        canNavigate: this.canBrowseHistory(),
      },
      backgroundSubmissionPending: this.backgroundSubmissionGate.isPending,
      sessions: this.recentSessions.map((session) => ({
        id: session.key,
        title: session.title ?? emptySessionTitle,
        updatedAt: session.updatedAt,
        current: session.path === this.runtime.currentState.sessionFile,
      })),
      runtime: { ...this.runtime.currentState, busy: requestBusy, cancellable: this.foregroundCancellable },
    });
    this.deliverReferencedImageAssets(
      messages,
      attachmentSummaries.flatMap((attachment) => (attachment.assetId ? [attachment.assetId] : [])),
    );
  }

  private deliverReferencedImageAssets(
    messages: readonly SidebarMessage[],
    composerAssetIds: readonly string[] = [],
  ): void {
    const webview = this.view?.webview;
    if (!webview) return;
    const referenced = new Set([
      ...messages.flatMap((message) =>
        (message.attachments ?? []).flatMap((attachment) => (attachment.type === "image" ? [attachment.assetId] : [])),
      ),
      ...composerAssetIds,
    ]);
    for (const asset of this.imageAssetDelivery.pending(referenced, this.imageAssets)) {
      void webview
        .postMessage({
          type: "imageAsset",
          id: asset.id,
          mimeType: asset.mimeType,
          data: asset.data,
          byteLength: asset.byteLength,
          width: asset.width,
          height: asset.height,
        })
        .then((delivered) => {
          if (!delivered && this.view?.webview === webview) this.imageAssetDelivery.retry(asset.id);
        });
    }
  }

  private logFailure(
    event: LogEvent,
    error: unknown,
    operationCompleted?: boolean,
    correlation?: Pick<LogMetadata, "operationId" | "generation">,
  ): void {
    this.logger.record("error", event, {
      operationId: correlation?.operationId ?? this.logger.operation(),
      generation: correlation?.generation,
      result: "failed",
      ...(operationCompleted === undefined ? {} : { operationCompleted }),
      category: safeErrorCategory(error),
      errorCode: safeErrorCode(error),
    });
  }

  private postNotice(message: string, level: "info" | "warning" | "error", outputAvailable = false): void {
    this.noticeRevision += 1;
    if (!this.view || !this.webviewReady) {
      this.pendingNotices.push({ message: message.slice(0, 4_000), level, outputAvailable });
      if (this.pendingNotices.length > 8) this.pendingNotices.shift();
    }
    this.postMessage({ type: "notice", message, level, outputAvailable });
  }

  private navigate(type: "showSessionDetail" | "showSessionsLayer"): void {
    // Focusing the view can finish before its browser message listener is ready.
    this.pendingNavigation = type;
    if (!this.view || !this.webviewReady) return;
    this.pendingNavigation = undefined;
    this.postMessage({ type });
  }

  private postMessage(message: Record<string, unknown>): void {
    if (
      (message.type === "clearInput" || message.type === "setInput") &&
      typeof message.expectedRevision === "number" &&
      typeof message.expectedText === "string"
    ) {
      const binding = this.drafts.accepted(message.expectedRevision, message.expectedText);
      if (binding) message.draftBinding = binding;
      if (!this.view && message.type === "clearInput")
        this.sidebarSessions?.acceptComposerSubmission(this, message.expectedRevision, message.expectedText);
    }
    void this.view?.webview.postMessage(message);
  }
}

function actionErrorSummary(action: WebviewMessage["type"]): string {
  if (action === "queueInstruction")
    return "Pi could not confirm queued message delivery. Inspect history and recovered drafts before resending.";
  if (action === "send" || action === "sendNewSession" || action === "retry")
    return "Pi could not accept the message. Show Output, then retry when safe.";
  if (action === "reconnect") return "Pi could not reconnect. Show Output and try again.";
  if (action === "refreshHistory") return "Conversation history could not be refreshed. Show Output and try again.";
  if (action === "deleteSession") return "The session could not be deleted and was kept.";
  if (action === "cancel") return "Pi could not confirm cancellation. Show Output before continuing.";
  return "The Pi action failed. Show Output and try again.";
}
