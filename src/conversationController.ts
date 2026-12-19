import type * as vscode from "vscode";
import { piMessageContentText } from "./piMessages";
import type { AgentRequestPolicy, ChatReferenceContext } from "./prompts";

export interface ConversationRequestOptions {
  readonly instructions?: string;
  readonly resource?: vscode.Uri;
  readonly policy?: AgentRequestPolicy;
  readonly onResponse?: (response: string) => Promise<void> | void;
  /** Await under the request gate before the final synchronous validation. */
  readonly preflight?: (signal: AbortSignal) => Promise<void>;
  readonly validate?: () => void;
}

export interface PreparedEditorRequestOptions extends ConversationRequestOptions {
  readonly label: string;
  readonly resource: vscode.Uri;
  readonly policy: "read-only";
  readonly requiresInput?: boolean;
}

export interface EditProposalInput {
  readonly label: string;
  /** The adapter locks its captured workspace during Apply instead of the Sidebar's current directory. */
  readonly managesApplyLock?: boolean;
  readonly hunks?: readonly { readonly id: string; readonly label: string }[];
  readonly onPreview: (selected?: readonly string[]) => Promise<void>;
  readonly onApply: (selected?: readonly string[]) => Promise<void>;
  readonly onReject?: () => Promise<void> | void;
  readonly onDispose?: () => Promise<void> | void;
}

export interface PiConversationController {
  sendRequest(
    request: string,
    contexts: readonly ChatReferenceContext[],
    options?: ConversationRequestOptions,
  ): Promise<string>;
  addEditProposal(input: EditProposalInput): string;
}

export interface PiEditorConversationController extends PiConversationController {
  prepareEditorRequest(
    request: string,
    contexts: readonly ChatReferenceContext[],
    options: PreparedEditorRequestOptions,
  ): Promise<void>;
}

export class ExclusiveOperationGate {
  private pending = false;

  public constructor(private readonly conflictMessage: string) {}

  public get isPending(): boolean {
    return this.pending;
  }

  public acquire(): () => void {
    if (this.pending) {
      throw new Error(this.conflictMessage);
    }
    this.pending = true;
    let released = false;
    return () => {
      if (!released) {
        released = true;
        this.pending = false;
      }
    };
  }
}

export class ConversationRequestGate extends ExclusiveOperationGate {
  public constructor() {
    super("Pi is already working. Cancel or wait for the active request before starting another one.");
  }
}

export type ConversationRequestOrigin = "editor" | "prepared-editor" | "composer" | "retry";

export interface ConversationRequestBehavior {
  readonly retryable: boolean;
  readonly clearComposerOnAccepted: boolean;
}

export function conversationRequestBehavior(origin: ConversationRequestOrigin): ConversationRequestBehavior {
  return {
    retryable: origin === "composer" || origin === "retry",
    clearComposerOnAccepted: origin === "composer" || origin === "prepared-editor",
  };
}

export class ConversationResponseCapture {
  private assistantText: string | undefined;

  public accept(event: unknown): void {
    if (!isRecord(event) || event.type !== "message_end") {
      return;
    }
    const text = assistantMessageText(event.message);
    if (text !== undefined) {
      this.assistantText = text;
    }
  }

  public get response(): string | undefined {
    return this.assistantText;
  }
}

export class ConversationRequestLifecycle {
  private cancellationRequested = false;
  private completed = false;

  public get wasCancelled(): boolean {
    return this.cancellationRequested;
  }

  public get executionCompleted(): boolean {
    return this.completed;
  }

  public get canRetry(): boolean {
    return !this.completed;
  }

  public begin(): void {
    this.cancellationRequested = false;
    this.completed = false;
  }

  public cancel(): void {
    this.cancellationRequested = true;
  }

  public throwIfCancelled(): void {
    if (this.cancellationRequested) {
      throw new Error("Pi request was cancelled.");
    }
  }

  public completeExecution(): void {
    this.completed = true;
  }
}

function assistantMessageText(message: unknown): string | undefined {
  if (!isRecord(message) || message.role !== "assistant") {
    return undefined;
  }
  return piMessageContentText(message.content);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function shouldTrackConversationChanges(policy: AgentRequestPolicy | undefined): boolean {
  return policy !== "read-only";
}

export function requestMayHaveProducedSideEffects(
  policy: AgentRequestPolicy | undefined,
  toolNames: readonly string[],
): boolean {
  return shouldTrackConversationChanges(policy) && toolNames.length > 0;
}

export class ConversationSideEffectTracker {
  private detected = false;

  public constructor(private readonly lifecycle: ConversationRequestLifecycle) {}

  public get mayHaveSideEffects(): boolean {
    return this.detected;
  }

  public reset(): void {
    this.detected = false;
  }

  public record(policy: AgentRequestPolicy | undefined, toolName: string): void {
    this.detected ||= requestMayHaveProducedSideEffects(policy, [toolName]);
    if (this.detected) {
      this.lifecycle.completeExecution();
    }
  }
}
