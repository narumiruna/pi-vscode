import { type BigIntStats, constants, lstatSync, realpathSync } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import path from "node:path";

function fingerprint(stat: BigIntStats): string {
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(":");
}

export async function readSessionSwitchTarget(sessionPath: string, root: string) {
  if (!path.isAbsolute(sessionPath) || sessionPath.includes("\0")) throw new Error("Invalid Pi session path.");
  const sessionFile = await realpath(sessionPath);
  const handle = await open(sessionPath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = await handle.stat({ bigint: true });
    if (!before.isFile()) throw new Error("Pi session is not a regular file.");
    const bytes = Buffer.alloc(16_384);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    const newline = bytes.subarray(0, bytesRead).indexOf(10);
    if (newline < 0) throw new Error("Pi session header is missing or oversized.");
    const header: unknown = JSON.parse(bytes.subarray(0, newline).toString("utf8"));
    if (
      !isRecord(header) ||
      header.type !== "session" ||
      typeof header.id !== "string" ||
      !header.id ||
      typeof header.cwd !== "string" ||
      !path.isAbsolute(header.cwd) ||
      (await realpath(header.cwd)) !== root
    )
      throw new Error("Pi session identity is invalid or belongs to another working directory.");
    const revision = fingerprint(before);
    if (
      revision !== fingerprint(await handle.stat({ bigint: true })) ||
      revision !== fingerprint(await lstat(sessionPath, { bigint: true })) ||
      sessionFile !== (await realpath(sessionPath))
    )
      throw new Error("The destination session changed during validation.");
    return { sessionFile, sessionId: header.id, revision };
  } finally {
    await handle.close();
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

type Destination = Awaited<ReturnType<typeof readSessionSwitchTarget>>;

interface SwitchOperations {
  checkOrigin(requireSource: boolean): void;
  validateSource(): Promise<void>;
  reserve(file: string): Promise<void>;
  prepare(): void;
  send(file: string): Promise<unknown>;
  cancelReservation(file: string): Promise<void>;
  refresh(target: Destination): Promise<void>;
  current(): { readonly sessionFile?: string; readonly sessionId?: string };
  clearQueue(): void;
  disconnect(): Promise<void>;
}

/** After dispatch, only a verified cancellation releases the destination without stopping the writer. */
export async function switchSession(
  cwd: string,
  sessionPath: string,
  expectedSessionId: string | undefined,
  operations: SwitchOperations,
): Promise<void> {
  const root = await realpath(cwd);
  const target = await readSessionSwitchTarget(sessionPath, root);
  if (expectedSessionId !== undefined && target.sessionId !== expectedSessionId)
    throw new Error("The destination session no longer matches the selected session.");
  await operations.validateSource();
  const currentTarget = await readSessionSwitchTarget(sessionPath, root);
  if (JSON.stringify(currentTarget) !== JSON.stringify(target))
    throw new Error("The destination session changed before switching.");
  if ((await realpath(cwd)) !== root) throw new Error("Pi workspace changed before switching session.");
  operations.checkOrigin(true);
  await operations.reserve(target.sessionFile);
  // Writer admission can await filesystem checks. Reset listeners can also change the target synchronously.
  const assertReady = () => {
    operations.checkOrigin(true);
    if (realpathSync.native(cwd) !== root) throw new Error("Pi workspace changed before switching session.");
    if (
      realpathSync.native(sessionPath) !== target.sessionFile ||
      fingerprint(lstatSync(sessionPath, { bigint: true })) !== target.revision
    )
      throw new Error("The destination session changed before switching.");
  };
  let submitted = false;
  let cancelled = false;
  try {
    assertReady();
    operations.prepare();
    assertReady();
    submitted = true;
    const result = await operations.send(target.sessionFile);
    if (isRecord(result) && result.cancelled === true) {
      operations.checkOrigin(true);
      await operations.cancelReservation(target.sessionFile);
      operations.checkOrigin(true);
      cancelled = true;
      throw new Error("Pi cancelled the session switch.");
    }
    operations.checkOrigin(false);
    await operations.refresh(target);
    if ((await realpath(cwd)) !== root) throw new Error("Pi workspace changed during session switch.");
    operations.checkOrigin(false);
    const current = operations.current();
    if (current.sessionFile !== target.sessionFile || current.sessionId !== target.sessionId)
      throw new Error("Pi could not verify the destination session as active.");
    operations.clearQueue();
  } catch (error) {
    if (cancelled) throw error;
    await operations.disconnect();
    if (!submitted) {
      throw new Error(
        "Session switch verification failed before submission. Pi disconnected; inspect the session before reconnecting.",
        { cause: error },
      );
    }
    throw new Error(
      "Pi may have switched sessions, but verification failed. Pi disconnected; inspect the session before reconnecting. Do not repeat the switch automatically.",
      { cause: error },
    );
  }
}

export function branchTarget<T extends { readonly id: string; readonly role?: string }>(
  tree: { readonly entries: readonly T[]; readonly leafId: string | null },
  action: "navigate" | "fork" | "clone",
  targetId?: string,
): T | undefined {
  if (action === "clone" && tree.leafId === null)
    throw new Error("Cannot clone an empty active branch: no entry is selected.");
  const target = tree.entries.find((entry) => entry.id === targetId);
  if (action !== "clone" && !target) throw new Error("Select an existing session entry.");
  if (action === "fork" && target?.role !== "user")
    throw new Error("Fork requires a user message. Abandoned branches are also available.");
  return target;
}

export async function selectModel(
  choice: { modelId: string; provider: string } | { level: string },
  operations: {
    readonly busy: boolean;
    start(): Promise<void>;
    setModel(provider: string, id: string): Promise<unknown>;
    setThinkingLevel(level: string): Promise<unknown>;
    refresh(includeCatalogs: boolean): Promise<void>;
  },
): Promise<void> {
  const model = "modelId" in choice;
  if (operations.busy)
    throw new Error(model ? "Wait for Pi before changing the model." : "Wait for Pi before changing thinking level.");
  await operations.start();
  if (model) await operations.setModel(choice.provider, choice.modelId);
  else await operations.setThinkingLevel(choice.level);
  await operations.refresh(model);
}
