import { randomUUID } from "node:crypto";
import { realpath } from "node:fs/promises";
import {
  type BashResultView,
  shellAbortDeadlineMs,
  shellExecutionDeadlineMs,
  validateShellCommand,
} from "../../directShell";

interface ShellOperations {
  readonly sessionId?: string;
  readonly sessionFile?: string;
  readonly cwd: string;
  readonly workspacePath?: string;
  readonly idle: boolean;
  readonly trusted: boolean;
  readonly running: boolean;
  readonly binding: "current" | "disconnected" | "replaced";
  assertCurrent(): Promise<void>;
  verifyPolicy(): Promise<void>;
  run(update: (result: BashResultView) => void): Promise<BashResultView>;
  abort(): Promise<void>;
  disconnect(): Promise<void>;
  quarantine(): void;
  warn(message: string): void;
  readIdentity(): Promise<{ sessionId?: string; sessionFile?: string }>;
  readHistory(): Promise<readonly unknown[]>;
  refresh(): Promise<void>;
  update(changes: { busy?: false; connected?: false; queueable: false }): void;
  progress(id: string, state: "running" | "finished" | "uncertain", result: BashResultView): void;
}

interface ShellRun {
  readonly owner: ShellOperations;
  cancelled: boolean;
  execution?: Promise<BashResultView>;
  stopping?: Promise<void>;
}

export function createSessionShell() {
  return new SessionShell();
}

/** One foreground shell per session, including discovery, cancellation and final history verification. */
class SessionShell {
  private active: ShellRun | undefined;

  public get isActive(): boolean {
    return Boolean(this.active);
  }

  public async execute(
    owner: ShellOperations,
    command: string,
    onAccepted?: () => void,
    onHistory?: (messages: readonly unknown[]) => Promise<void>,
  ): Promise<BashResultView> {
    validateShellCommand(command);
    if (!owner.idle || this.active) throw new Error("Direct shell requires an idle session with no queued work.");
    const { sessionId, sessionFile, workspacePath } = owner;
    if (!workspacePath) throw new Error("Direct shell requires a file-backed workspace.");
    const shell: ShellRun = { owner, cancelled: false };
    this.active = shell;
    const id = randomUUID();
    const sameSession = () =>
      this.active === shell && owner.sessionId === sessionId && owner.sessionFile === sessionFile;
    const assertBound = () => {
      if (!owner.trusted || !sameSession() || shell.cancelled || owner.binding !== "current" || !owner.running)
        throw new Error("Direct shell origin is stale or belongs to another workspace/session.");
    };
    let submitted = false;
    let result: BashResultView = { output: "", cancelled: false, truncated: false };
    try {
      const cwd = await realpath(owner.cwd);
      if ((await realpath(workspacePath)) !== cwd)
        throw new Error("Direct shell workspace differs from Pi's working directory.");
      const assertOrigin = async () => {
        await owner.assertCurrent();
        assertBound();
        if ((await realpath(owner.cwd)) !== cwd || (await realpath(workspacePath)) !== cwd)
          throw new Error("Direct shell origin is stale or belongs to another workspace/session.");
        assertBound();
      };
      await owner.assertCurrent();
      assertBound();
      await owner.verifyPolicy();
      if (!sessionId || sessionId.length > 200 || cwd.length > 8_192)
        throw new Error("Direct shell requires a bounded verified session and working-directory identity.");
      await owner.assertCurrent();
      assertBound();
      // The shared owner projects busy while its state stays idle for assertCurrent.
      owner.update({ queueable: false });
      await assertOrigin();
      owner.progress(id, "running", result);
      // A synchronous event listener can stop the shell before the transport write.
      assertBound();
      submitted = true;
      shell.execution = owner.run((update) => {
        if (!sameSession() || owner.binding !== "current") return;
        result = update;
        owner.progress(id, "running", result);
      });
      onAccepted?.();
      try {
        result = await withDeadline(
          shell.execution,
          shellExecutionDeadlineMs,
          "Direct shell reached its execution deadline.",
        );
      } catch (error) {
        await this.stopShell(shell);
        throw error;
      }
      if (shell.stopping) await shell.stopping;
      if (!shell.cancelled) await assertOrigin();
      const identity = await owner.readIdentity();
      if (
        identity.sessionId !== sessionId ||
        identity.sessionFile !== sessionFile ||
        !sameSession() ||
        owner.binding !== "current"
      )
        throw new Error("Pi session changed while shell was running; output belongs to the original session.");
      owner.progress(id, "finished", result);
      if (onHistory) {
        const history = await owner.readHistory();
        await owner.assertCurrent();
        await onHistory(history);
      }
      await owner.refresh();
      return result;
    } catch (error) {
      if (!submitted) throw error;
      try {
        await owner.disconnect();
      } catch (cleanupError) {
        owner.quarantine();
        owner.warn(`Shell cleanup failed after an uncertain execution. ${formatError(cleanupError)}`);
      } finally {
        if (owner.binding === "disconnected") owner.update({ connected: false, busy: false, queueable: false });
      }
      if (sameSession() && owner.binding !== "replaced") owner.progress(id, "uncertain", result);
      throw new Error(
        `Direct shell did not complete reliably. Do not repeat it automatically. Inspect processes, Source Control, and external effects. ${formatError(error)}`,
      );
    } finally {
      if (this.active === shell) {
        this.active = undefined;
        if (owner.binding !== "replaced") owner.update({ busy: false, queueable: false });
      }
    }
  }

  public async stop(): Promise<void> {
    if (this.active) await this.stopShell(this.active);
  }

  private async stopShell(shell: ShellRun): Promise<void> {
    shell.cancelled = true;
    const { execution, owner } = shell;
    if (!execution) return;
    if (shell.stopping) return shell.stopping;
    shell.stopping = (async () => {
      try {
        await withDeadline(owner.abort(), shellAbortDeadlineMs, "Shell abort was not acknowledged.");
        await withDeadline(execution, shellAbortDeadlineMs, "Shell did not settle after abort.");
        owner.quarantine();
        owner.warn(
          "The shell acknowledged cancellation and returned a final result. Escaped descendants may remain; Windows descendant cleanup is unverified. Inspect processes and effects before conflicting work.",
        );
      } catch (error) {
        owner.quarantine();
        await owner.disconnect();
        owner.warn(
          `Direct shell disconnected without verified settlement. Escaped or Windows descendants may remain. ${formatError(error)}`,
        );
        throw error;
      }
    })();
    return shell.stopping;
  }
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function withDeadline<T>(operation: Promise<T>, milliseconds: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(message)), milliseconds);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
