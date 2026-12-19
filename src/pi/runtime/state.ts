import { emptyPendingQueue, type SessionQueueState } from "../sessions";

export interface PiRuntimeState extends SessionQueueState {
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
