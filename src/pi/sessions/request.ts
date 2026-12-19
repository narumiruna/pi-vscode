export interface RequestLifecycle {
  readonly canRetry: boolean;
  readonly wasCancelled: boolean;
  cancel(): void;
  throwIfCancelled(): void;
  completeExecution(): void;
}

export interface RequestChecks {
  readonly preflight?: (signal: AbortSignal) => Promise<void>;
  readonly validate?: () => void;
}

export type RequestFailure = "dispatch" | "side-effects" | "history" | "follow-up";

export interface RequestOperations {
  readonly lifecycle: RequestLifecycle;
  readonly signal: AbortSignal;
  readonly checks?: RequestChecks;
  readonly isCurrent: () => boolean;
  readonly prepare: (signal: AbortSignal) => Promise<void>;
  readonly commit: () => void;
  readonly submit: (
    prepare: () => Promise<() => void>,
    accepted?: () => void,
  ) => Promise<string | { disposition: "handled" } | undefined>;
  readonly accepted?: () => void;
  readonly settled: () => void;
  readonly finishCheckpoint: (status: "completed" | "cancelled") => Promise<void>;
  readonly refreshHistory: () => Promise<void>;
  readonly onResponse?: (response: string) => Promise<void> | void;
  readonly failed: (failure: RequestFailure, error: unknown) => void;
}

/** The transport calls the returned commit synchronously, immediately before writing to stdin. */
export async function executeSessionRequest(operations: RequestOperations): Promise<string> {
  const { lifecycle, signal, checks } = operations;
  const assertOrigin = () => {
    lifecycle.throwIfCancelled();
    if (signal.aborted || !operations.isCurrent()) throw new Error("Pi session changed before submission.");
  };
  let failure: RequestFailure = "dispatch";
  let settlementStarted = false;
  try {
    const response = await operations.submit(async () => {
      assertOrigin();
      checks?.validate?.();
      if (checks?.preflight) await checks.preflight(signal);
      assertOrigin();
      await operations.prepare(signal);
      return () => {
        assertOrigin();
        checks?.validate?.();
        operations.commit();
      };
    }, operations.accepted);
    operations.settled();
    if (response === undefined || typeof response === "string") lifecycle.throwIfCancelled();
    if (response === undefined) throw new Error("Pi completed without an assistant response for this request.");
    lifecycle.completeExecution();
    failure = "follow-up";
    settlementStarted = true;
    await operations.finishCheckpoint("completed");
    failure = "history";
    await operations.refreshHistory();
    failure = "follow-up";
    if (typeof response === "string") await operations.onResponse?.(response);
    return typeof response === "string" ? response : "";
  } catch (error) {
    if (!settlementStarted) await operations.finishCheckpoint(lifecycle.wasCancelled ? "cancelled" : "completed");
    operations.failed(failure === "dispatch" && !lifecycle.canRetry ? "side-effects" : failure, error);
    throw error;
  }
}
