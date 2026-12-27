import { realpath } from "node:fs/promises";
import type { InteractiveSessionSlots } from "./interactiveSessionSlots";

/** Verify both the launch directory and the opened folder, including aliases. */
export async function verifySessionWorkspace(
  cwd: string,
  folder: string,
  assertBinding: () => void,
  expectedRoot?: string,
): Promise<string> {
  const root = await realpath(cwd);
  assertBinding();
  if (expectedRoot !== undefined && root !== expectedRoot) throw new Error("Pi workspace changed.");
  if ((await realpath(folder)) !== root) throw new Error("Pi workspace changed.");
  assertBinding();
  return root;
}

interface SessionCleanup {
  shutdown(): Promise<void> | undefined;
  dispose(): void;
  forget?(): void;
  warn(): void;
}

/** One lifetime, from factory setup through verified shutdown. Only the Sessions launcher has no slot. */
export class SessionAdmission {
  private release?: () => void;
  private stopping?: Promise<void>;
  private uncertain = false;

  public reserve(slots: InteractiveSessionSlots, activate?: () => void): void {
    if (this.stopping || this.release) throw new Error("The session composer changed.");
    const release = slots.acquire();
    try {
      activate?.();
      this.release = release;
    } finally {
      if (this.release !== release) release();
    }
  }

  public get closing(): Promise<void> | undefined {
    return this.stopping;
  }

  public get cleanupUnverified(): boolean {
    return this.uncertain;
  }

  public get admitted(): boolean {
    return !!this.release;
  }

  public async admit<T>(
    slots: InteractiveSessionSlots,
    validate: () => Promise<T | undefined>,
    options: { generation?: () => number; activate?: (workspace: T) => void } = {},
  ): Promise<T | undefined> {
    const release = slots.acquire();
    try {
      const generation = options.generation?.();
      const workspace = await validate();
      if (workspace === undefined) return undefined;
      if (generation !== options.generation?.())
        throw new Error("Session selection changed while opening the session.");
      if (this.stopping || this.release) throw new Error("The session composer changed.");
      options.activate?.(workspace);
      this.release = release;
      return workspace;
    } finally {
      if (this.release !== release) release();
    }
  }

  public observe(event: { readonly type: string; readonly warningCode?: unknown }): void {
    if (event.type === "runtime_warning" && event.warningCode === "cleanup-unverified") this.uncertain = true;
  }

  public async requestClose(actions: {
    isCurrent(): boolean;
    hasRecovery(): boolean;
    confirm(): PromiseLike<boolean>;
    stop(): Promise<void>;
  }): Promise<void> {
    const canClose = () => {
      if (!this.admitted || this.stopping || !actions.isCurrent()) return false;
      if (actions.hasRecovery()) throw new Error("Retain failed-restore recovery before closing this session.");
      return true;
    };
    // Do not yield between the final recovery check and the start of shutdown.
    if (canClose() && (await actions.confirm()) && canClose()) await actions.stop();
  }

  public close(cleanup: SessionCleanup): Promise<void> {
    this.stopping ??= this.stop(cleanup);
    return this.stopping;
  }

  private async stop(cleanup: SessionCleanup): Promise<void> {
    try {
      await cleanup.shutdown();
    } catch {
      this.uncertain = true;
    }
    // Keep the warning subscription live through pending stops, even when setup failed.
    cleanup.dispose();
    if (this.uncertain) {
      cleanup.warn();
      return;
    }
    cleanup.forget?.();
    this.release?.();
    this.release = undefined;
  }
}
