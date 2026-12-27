import { piMessageContentText } from "../../piMessages";
import type { AgentRequestPolicy } from "../../prompts";

export { SessionAdmission, verifySessionWorkspace } from "./admission";
export { deleteConversationWithTrashFallback, isTrashUnavailableError, SessionTrashUnavailableError } from "./deletion";
export { SessionDispatch } from "./dispatch";
export {
  type ExtensionDialogRequest,
  ExtensionDialogRequests,
  type ExtensionDialogResponse,
  maxDialogTextCharacters,
} from "./extensionDialogRequests";
export { ConversationRequestGate, ExclusiveOperationGate } from "./gate";
export { InteractiveSessionSlots } from "./interactiveSessionSlots";
export { SessionNavigation } from "./navigation";
export { createSessionQueue, emptyPendingQueue, type QueueInstructionOptions, type SessionQueueState } from "./queue";
export { executeSessionRequest, type RequestChecks, type RequestFailure } from "./request";
export { SessionActivity, type SessionActivityOutcome, type SessionActivityStatus } from "./sessionActivity";
export {
  emptySessionTitle,
  listRecentPiSessions,
  normalizeSessionTitle,
  type PiSessionSummary,
  piSessionKey,
  userMessageTitle,
} from "./sessionHistory";
export {
  assertAssignedSessionWorkspace,
  assertSessionWorkspace,
  canonicalAssignedSessionPath,
  MissingSessionFileError,
} from "./sessionIdentity";
export { SessionInUseError, SessionWriters } from "./sessionWriters";
export { createSessionShell } from "./shell";
export { branchTarget, readSessionSwitchTarget, selectModel, switchSession } from "./transitions";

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

export function waitForSessionSettlement(
  onEvent: (listener: (event: { readonly type: string }) => void) => { dispose(): void },
  timeoutMs = 30 * 60 * 1_000,
): {
  promise: Promise<string | undefined>;
  dispose: () => void;
} {
  const response = new ConversationResponseCapture();
  let finish: (() => void) | undefined;
  let subscription: { dispose(): void } | undefined;
  let timeout: NodeJS.Timeout | undefined;
  const promise = new Promise<string | undefined>((resolve, reject) => {
    finish = () => resolve(undefined);
    timeout = setTimeout(() => {
      subscription?.dispose();
      reject(new Error("Timed out waiting for Pi to settle."));
    }, timeoutMs);
    subscription = onEvent((event) => {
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
