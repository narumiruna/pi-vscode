import { realpathSync, statSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { acquireAgentOperation } from "../../workspace/operations";
import { executeSessionRequest, type RequestLifecycle, type RequestOperations } from "./request";

type Subscription = { dispose(): void };
interface SessionOrigin {
  readonly generation: number;
  readonly identity: string;
  readonly cwd: string;
}

interface DispatchOperations
  extends Omit<RequestOperations, "lifecycle" | "signal" | "isCurrent" | "prepare" | "commit"> {
  start(): Promise<void>;
  origin(): SessionOrigin;
  watchSession(check: () => void): Subscription;
  watchWorkspace(invalidate: () => void): Subscription;
  readonly owner: object;
  overlap(): void;
  present(): Promise<void>;
  capture?(root: string, signal: AbortSignal): Promise<{ commit(overlapped: boolean): void; dispose(): void }>;
  track(isCurrent: () => boolean): void;
  drain(): Promise<void>;
}

/** One instance per conversation. A pre-submit Stop must never abort an idle RPC client. */
export class SessionDispatch {
  private pending?: AbortController;

  public constructor(private readonly lifecycle: RequestLifecycle) {}

  public invalidate(): void {
    this.pending?.abort();
  }

  public async stop(abortSubmitted: () => Promise<void>): Promise<void> {
    this.lifecycle.cancel();
    if (this.pending) this.invalidate();
    else await abortSubmitted();
  }

  public async run(operations: DispatchOperations): Promise<string> {
    const dispatch = new AbortController();
    this.pending = dispatch;
    const watchers: Subscription[] = [];
    const detach = () => {
      for (const watcher of watchers.splice(0)) watcher.dispose();
      this.pending = undefined;
    };
    let overlapped = false;
    let release: (() => void) | undefined;
    let checkpoint: Awaited<ReturnType<NonNullable<DispatchOperations["capture"]>>> | undefined;
    try {
      await operations.start();
      const { generation, identity, cwd } = operations.origin();
      const root = await realpath(cwd);
      const initial = statSync(root, { bigint: true });
      const isCurrent = () => {
        const current = operations.origin();
        return current.generation === generation && current.identity === identity && current.cwd === cwd;
      };
      if (dispatch.signal.aborted) throw new Error("Pi request was cancelled.");
      if (!isCurrent()) throw new Error("Pi session changed before submission.");
      watchers.push(
        operations.watchSession(() => {
          if (!isCurrent()) dispatch.abort();
        }),
      );
      watchers.push(operations.watchWorkspace(() => dispatch.abort()));
      release = acquireAgentOperation(
        root,
        "foreground Pi request",
        () => {
          overlapped = true;
          operations.overlap();
        },
        operations.owner,
      );
      await operations.present();
      return await executeSessionRequest({
        ...operations,
        lifecycle: this.lifecycle,
        signal: dispatch.signal,
        isCurrent,
        prepare: async (signal) => {
          checkpoint = await operations.capture?.(root, signal);
        },
        commit: () => {
          const current = statSync(root, { bigint: true });
          if (realpathSync.native(cwd) !== root || current.dev !== initial.dev || current.ino !== initial.ino)
            throw new Error("Pi session or workspace changed before submission.");
          if (checkpoint) {
            checkpoint.commit(overlapped);
            operations.track(() => {
              const active = operations.origin();
              return active.generation === generation && active.cwd === cwd && realpathSync.native(cwd) === root;
            });
          }
          detach();
        },
      });
    } finally {
      detach();
      try {
        checkpoint?.dispose();
        await operations.drain();
      } finally {
        release?.();
      }
    }
  }
}
