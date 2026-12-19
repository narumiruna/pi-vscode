import type { PiRpcEvent, PiRpcQueue } from "../rpc";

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

export function runtimeSessionIdentityChanged(
  before: Pick<PiRuntimeState, "sessionFile" | "sessionId">,
  after: Pick<PiRuntimeState, "sessionFile" | "sessionId">,
): boolean {
  return Boolean(
    (before.sessionFile && after.sessionFile && before.sessionFile !== after.sessionFile) ||
      (before.sessionId && after.sessionId && before.sessionId !== after.sessionId),
  );
}

export function emptyPendingQueue(): PiRuntimePendingQueue {
  return { steering: [], followUp: [] };
}

export function emptyState(): PiRuntimeState {
  return {
    connected: false,
    busy: false,
    availableModels: [],
    availableThinkingLevels: [],
    commands: [],
    pendingQueue: emptyPendingQueue(),
  };
}
