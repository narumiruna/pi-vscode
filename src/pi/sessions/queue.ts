import { randomUUID } from "node:crypto";
import { ExclusiveOperationGate } from "./gate";

const maxQueueRecoveryBytes = 30 * 1024 * 1024;
const maxPendingQueueDisplayCharacters = 1_000;

interface QueueContents {
  readonly steering: readonly string[];
  readonly followUp: readonly string[];
}

interface PendingQueueInstruction {
  readonly id: string;
  readonly kind: "steering" | "followUp";
  readonly text: string;
  readonly hasAttachments: boolean;
}

interface PendingQueue {
  readonly steering: readonly PendingQueueInstruction[];
  readonly followUp: readonly PendingQueueInstruction[];
}

export interface SessionQueueState {
  readonly queue?: QueueContents;
  readonly pendingQueue?: PendingQueue;
  readonly queueable?: boolean;
  readonly recoveredDrafts?: readonly { id: string; text: string; uncertain: boolean; hasAttachments?: boolean }[];
}

export function emptyPendingQueue(): PendingQueue {
  return { steering: [], followUp: [] };
}

export interface QueueInstructionOptions<Resource, Image> {
  readonly instructionId?: string;
  readonly images?: readonly Image[];
  readonly resource?: Resource;
  readonly recoveryText?: string;
  readonly restoreAttachments?: () => void;
  readonly hasAttachments?: boolean;
  readonly recoveryBytes?: number;
}

type RuntimeQueueKind = "steering" | "followUp";
interface TrackedQueueInstruction {
  readonly id: string;
  readonly kind: RuntimeQueueKind;
  readonly message: string;
  readonly recoveryText: string;
  readonly restoreAttachments?: () => void;
  readonly hasAttachments: boolean;
  readonly recoveryBytes: number;
}

interface QueueCancellation {
  clear(): Promise<QueueContents>;
  abort(): Promise<void>;
  disconnect(): Promise<void>;
}

interface QueueOperations<Resource, Image> {
  readonly state: SessionQueueState & { readonly busy: boolean };
  update(changes: SessionQueueState): void;
  checkResource(resource: Resource): Promise<() => void>;
  validate(queue: QueueContents): void;
  markSideEffects(): void;
  bind(): {
    send(kind: "steer" | "followUp", text: string, images?: readonly Image[]): Promise<void>;
    clear(): Promise<QueueContents>;
    disconnect(): Promise<void>;
  };
  disconnect(): void;
  delivered(instruction: PendingQueueInstruction): void;
  warn(warning: { type: "runtime_warning"; warningCode: "queue-delivered" | "queue-uncertain"; message: string }): void;
}

export function createSessionQueue<Resource, Image>(operations: QueueOperations<Resource, Image>) {
  return new SessionQueue(operations);
}

/** Keep both instruction streams and all attachment recovery handles with the originating session. */
class SessionQueue<Resource, Image> {
  private readonly queueGate = new ExclusiveOperationGate("Wait for the current queue operation.");
  private queueStopping = false;
  private queueRevision = 0;
  private readonly trackedQueue: Record<RuntimeQueueKind, TrackedQueueInstruction[]> = { steering: [], followUp: [] };
  private readonly awaitingQueueStarts: TrackedQueueInstruction[] = [];
  private readonly recoveredAttachmentHandles = new Map<
    string,
    { readonly restore: () => void; readonly bytes: number }
  >();
  private pendingInstruction:
    | { record: TrackedQueueInstruction; minimumOccurrences: number; observed: boolean; delivered: boolean }
    | undefined;

  public constructor(private readonly host: QueueOperations<Resource, Image>) {}

  public get hasPendingQueueWork(): boolean {
    return (
      this.queueGate.isPending ||
      this.queueStopping ||
      Boolean(
        this.pendingInstruction ||
          this.host.state.queue?.steering.length ||
          this.host.state.queue?.followUp.length ||
          this.host.state.pendingQueue?.steering.length ||
          this.host.state.pendingQueue?.followUp.length ||
          this.awaitingQueueStarts.length,
      )
    );
  }

  public async queueInstruction(
    kind: "steer" | "followUp",
    text: string,
    options: QueueInstructionOptions<Resource, Image> = {},
  ): Promise<void> {
    if (!this.host.state.busy || !this.host.state.queueable || this.queueStopping || text.trimStart().startsWith("/"))
      throw new Error(
        "Only an active ordinary composer request accepts queued instructions that are not slash commands.",
      );
    const release = this.queueGate.acquire();
    this.host.markSideEffects();
    try {
      if (options.resource) {
        const assertCurrent = await this.host.checkResource(options.resource);
        // No await between this guard and binding the instruction to its sender.
        assertCurrent();
      }
      const queue = this.host.state.queue ?? { steering: [], followUp: [] };
      const queueKind = kind === "steer" ? "steering" : "followUp";
      this.host.validate({
        steering: queueKind === "steering" ? [...queue.steering, text] : queue.steering,
        followUp: queueKind === "followUp" ? [...queue.followUp, text] : queue.followUp,
      });
      this.seedTrackedQueue(queue);
      const recoveryBytes = options.recoveryBytes ?? 0;
      const pendingRecoveryBytes = [
        ...this.trackedQueue.steering,
        ...this.trackedQueue.followUp,
        ...this.awaitingQueueStarts,
      ].reduce((total, record) => total + record.recoveryBytes, 0);
      const recoveredBytes = [...this.recoveredAttachmentHandles.values()].reduce(
        (total, handle) => total + handle.bytes,
        0,
      );
      if (
        !Number.isSafeInteger(recoveryBytes) ||
        recoveryBytes < 0 ||
        recoveredBytes + pendingRecoveryBytes + recoveryBytes > maxQueueRecoveryBytes
      ) {
        throw new Error("Queued attachment snapshots exceed the 30 MiB in-memory recovery limit.");
      }
      const id = options.instructionId ?? randomUUID();
      if (!id || id.length > 200 || this.hasQueueInstruction(id))
        throw new Error("Queued instruction identity is invalid or already active.");
      const record: TrackedQueueInstruction = {
        id,
        kind: queueKind,
        message: text,
        recoveryText: options.recoveryText ?? text,
        restoreAttachments: options.restoreAttachments,
        hasAttachments: Boolean(options.hasAttachments),
        recoveryBytes,
      };
      const target = this.host.bind();
      this.trackedQueue[queueKind].push(record);
      const revision = this.queueRevision;
      this.pendingInstruction = {
        record,
        minimumOccurrences: queue[queueKind].filter((item) => item === text).length,
        observed: false,
        delivered: false,
      };
      try {
        await target.send(kind, text, options.images);
        if (
          !this.host.state.busy ||
          !this.host.state.queueable ||
          this.queueRevision === revision ||
          (!this.pendingInstruction.observed && !this.pendingInstruction.delivered)
        )
          throw new Error(
            "Pi settled during acceptance or did not report the queued instruction; delivery is uncertain.",
          );
      } catch (error) {
        const delivered = this.pendingInstruction?.record.id === record.id && this.pendingInstruction.delivered;
        // process_exit owns recovery, including an unacknowledged submission.
        await target.disconnect();
        if (delivered) {
          this.host.warn({
            type: "runtime_warning",
            warningCode: "queue-delivered",
            message: `Pi delivered the queued instruction but its acknowledgement failed. Pi disconnected without replay. ${formatError(error)}`,
          });
          return;
        }
        throw new Error(
          `Queue acceptance is uncertain or unsupported. Pi disconnected; do not blindly resend. ${formatError(error)}`,
        );
      }
    } finally {
      this.pendingInstruction = undefined;
      release();
    }
  }

  public async clearInstructions(): Promise<void> {
    if (!this.host.state.queueable) throw new Error("This request does not own a composer queue.");
    const release = this.queueGate.acquire();
    this.queueStopping = true;
    try {
      const target = this.host.bind();
      try {
        const cleared = await target.clear();
        this.completeQueueClear(cleared);
      } catch (error) {
        await target.disconnect();
        throw new Error(`Queue clearing unsupported/uncertain; disconnected without replay. ${formatError(error)}`);
      }
    } finally {
      release();
      this.queueStopping = false;
    }
  }

  private completeQueueClear(cleared: QueueContents): void {
    if (this.awaitingQueueStarts.length)
      throw new Error("A queued instruction left the pending queue without a delivery event.");
    this.recoverQueue(this.takeClearedInstructions(cleared), false);
    this.host.update({ queue: { steering: [], followUp: [] }, pendingQueue: emptyPendingQueue() });
  }

  public restoreRecoveredDraftAttachments(id: string): void {
    const draft = this.host.state.recoveredDrafts?.find((candidate) => candidate.id === id);
    if (!draft) throw new Error("This recovered queue draft is no longer available.");
    const handle = this.recoveredAttachmentHandles.get(id);
    if (!handle) return;
    handle.restore();
    this.recoveredAttachmentHandles.delete(id);
    this.host.update({
      recoveredDrafts: this.host.state.recoveredDrafts?.map((candidate) =>
        candidate.id === id ? { ...candidate, hasAttachments: false } : candidate,
      ),
    });
  }

  private recoverQueue(records: readonly TrackedQueueInstruction[], uncertain: boolean): void {
    const existing = this.host.state.recoveredDrafts ?? [];
    const additions = records.map((record) => {
      const id = randomUUID();
      if (record.restoreAttachments)
        this.recoveredAttachmentHandles.set(id, { restore: record.restoreAttachments, bytes: record.recoveryBytes });
      return { id, text: record.recoveryText, uncertain, ...(record.hasAttachments ? { hasAttachments: true } : {}) };
    });
    const candidates = [...existing, ...additions];
    const retainedReversed: typeof candidates = [];
    let retainedBytes = 0;
    for (let index = candidates.length - 1; index >= 0 && retainedReversed.length < 20; index -= 1) {
      const candidate = candidates[index];
      const bytes = this.recoveredAttachmentHandles.get(candidate.id)?.bytes ?? 0;
      if (retainedBytes + bytes > maxQueueRecoveryBytes) continue;
      retainedBytes += bytes;
      retainedReversed.push(candidate);
    }
    const recoveredDrafts = retainedReversed.reverse();
    const retained = new Set(recoveredDrafts.map((draft) => draft.id));
    for (const id of this.recoveredAttachmentHandles.keys())
      if (!retained.has(id)) this.recoveredAttachmentHandles.delete(id);
    this.host.update({ recoveredDrafts });
  }

  public async abort(target: QueueCancellation): Promise<void> {
    if (this.queueGate.isPending) {
      await target.disconnect();
      throw new Error(
        "Pi disconnected during an ambiguous queue operation. Check recovered drafts; no automatic replay.",
      );
    }
    this.queueStopping = true;
    const release = this.queueGate.acquire();
    try {
      const cleared = await target.clear();
      this.completeQueueClear(cleared);
      await target.abort();
    } catch (error) {
      await target.disconnect();
      throw new Error(
        `Could not guarantee clear-queue before abort. Pi disconnected; pending delivery is uncertain. ${formatError(error)}`,
      );
    } finally {
      release();
      this.queueStopping = false;
    }
  }

  public observe(queue: QueueContents): void {
    const pending = this.pendingInstruction;
    if (pending) {
      const occurrences = queue[pending.record.kind].filter((text) => text === pending.record.message).length;
      if (occurrences > pending.minimumOccurrences) pending.observed = true;
      else pending.minimumOccurrences = Math.min(pending.minimumOccurrences, occurrences);
    }
    this.queueRevision++;
    if (!this.queueStopping) {
      try {
        const awaitingStarts = this.reconcileTrackedQueue(queue);
        for (const record of awaitingStarts) {
          if (!this.awaitingQueueStarts.some((candidate) => candidate.id === record.id))
            this.awaitingQueueStarts.push(record);
        }
      } catch (error) {
        this.host.warn({
          type: "runtime_warning",
          warningCode: "queue-uncertain",
          message: `${formatError(error)} Pi disconnected without replay.`,
        });
        this.host.disconnect();
        return;
      }
    }
    this.host.update({ queue, pendingQueue: this.pendingQueueState() });
    if (this.queueStopping && (queue.steering.length || queue.followUp.length)) {
      this.host.disconnect();
      this.host.warn({
        type: "runtime_warning",
        warningCode: "queue-uncertain",
        message: "Queue changed during cancellation; disconnected to prevent hidden continuation.",
      });
    }
  }

  public settle(): void {
    this.trackedQueue.steering.splice(0);
    this.trackedQueue.followUp.splice(0);
    if (this.awaitingQueueStarts.length) {
      const uncertain = this.awaitingQueueStarts.splice(0);
      this.recoverQueue(uncertain, true);
      this.host.warn({
        type: "runtime_warning",
        warningCode: "queue-uncertain",
        message:
          "Pi settled after removing queued instructions without matching user-message delivery events. Review recovered drafts before resending.",
      });
    }
  }

  public clearRecovery(): void {
    this.recoveredAttachmentHandles.clear();
  }

  private seedTrackedQueue(queue: QueueContents): void {
    for (const kind of ["steering", "followUp"] as const) {
      const tracked = this.trackedQueue[kind];
      const remote = queue[kind];
      if (!tracked.length) tracked.push(...remote.map((text) => this.textOnlyQueueRecord(kind, text)));
    }
  }

  private reconcileTrackedQueue(queue: QueueContents): TrackedQueueInstruction[] {
    const reconciled: Record<RuntimeQueueKind, TrackedQueueInstruction[]> = { steering: [], followUp: [] };
    const delivered: Record<RuntimeQueueKind, TrackedQueueInstruction[]> = { steering: [], followUp: [] };
    for (const kind of ["steering", "followUp"] as const) {
      const records = [...this.trackedQueue[kind]];
      const remote = queue[kind];
      const pending = this.pendingInstruction;
      const protectedPending = pending?.record.kind === kind && !pending.observed ? pending.record : undefined;
      const protectedIndex = protectedPending ? records.findIndex((record) => record.id === protectedPending.id) : -1;
      if (protectedIndex >= 0) records.splice(protectedIndex, 1);
      if (!records.length) {
        records.push(...remote.map((text) => this.textOnlyQueueRecord(kind, text)));
      } else {
        const texts = records.map((record) => record.message);
        let deliveredCount = -1;
        for (let offset = 0; offset <= texts.length; offset += 1) {
          if (arraysEqual(texts.slice(offset), remote)) {
            deliveredCount = offset;
            break;
          }
        }
        if (deliveredCount >= 0) {
          delivered[kind].push(...records.splice(0, deliveredCount));
        } else if (arraysEqual(remote.slice(0, texts.length), texts)) {
          records.push(...remote.slice(texts.length).map((text) => this.textOnlyQueueRecord(kind, text)));
        } else {
          throw new Error(`Pi reported an inconsistent ${kind === "steering" ? "steering" : "follow-up"} queue.`);
        }
      }
      if (protectedPending && !records.some((record) => record.id === protectedPending.id))
        records.push(protectedPending);
      reconciled[kind] = records;
    }
    this.trackedQueue.steering.splice(0, this.trackedQueue.steering.length, ...reconciled.steering);
    this.trackedQueue.followUp.splice(0, this.trackedQueue.followUp.length, ...reconciled.followUp);
    return [...delivered.steering, ...delivered.followUp];
  }

  private takeClearedInstructions(cleared: QueueContents): TrackedQueueInstruction[] {
    const validated: Record<RuntimeQueueKind, TrackedQueueInstruction[]> = { steering: [], followUp: [] };
    for (const kind of ["steering", "followUp"] as const) {
      const tracked = this.trackedQueue[kind];
      const remote = cleared[kind];
      const records = tracked.length ? [...tracked] : remote.map((text) => this.textOnlyQueueRecord(kind, text));
      if (
        !arraysEqual(
          records.map((record) => record.message),
          remote,
        )
      ) {
        throw new Error(`Pi cleared an unexpected ${kind === "steering" ? "steering" : "follow-up"} queue.`);
      }
      validated[kind] = records;
    }
    this.trackedQueue.steering.splice(0);
    this.trackedQueue.followUp.splice(0);
    return [...validated.steering, ...validated.followUp];
  }

  private textOnlyQueueRecord(kind: RuntimeQueueKind, text: string): TrackedQueueInstruction {
    return { id: randomUUID(), kind, message: text, recoveryText: text, hasAttachments: false, recoveryBytes: 0 };
  }

  public resetQueueTracking(): void {
    this.trackedQueue.steering.splice(0);
    this.trackedQueue.followUp.splice(0);
    this.awaitingQueueStarts.splice(0);
    this.pendingInstruction = undefined;
  }

  public recoverInterruptedQueue(): void {
    const queue = this.host.state.queue ?? { steering: [], followUp: [] };
    const records: TrackedQueueInstruction[] = [...this.awaitingQueueStarts];
    const pending = this.pendingInstruction;
    const unobservedPending = pending && !pending.observed ? pending.record : undefined;
    for (const kind of ["steering", "followUp"] as const) {
      // An unobserved submission cannot identify a record in the last reported queue.
      const tracked = this.trackedQueue[kind].filter((record) => record.id !== unobservedPending?.id);
      const remote = queue[kind];
      let delivered = -1;
      if (remote.length > 0) {
        const texts = tracked.map((record) => record.message);
        for (let offset = 0; offset <= texts.length; offset += 1) {
          if (arraysEqual(texts.slice(offset), remote)) {
            delivered = offset;
            break;
          }
        }
      }
      if (delivered >= 0) {
        records.push(...tracked.slice(delivered));
        continue;
      }
      for (let index = 0; index < remote.length; index += 1) {
        const text = remote[index];
        const record = tracked[index];
        records.push(record?.message === text ? record : this.textOnlyQueueRecord(kind, text));
      }
      for (const record of tracked) {
        if (record.id !== pending?.record.id && !records.some((candidate) => candidate.id === record.id))
          records.push(record);
      }
    }
    if (
      pending &&
      !pending.delivered &&
      (!pending.observed || !queue[pending.record.kind].includes(pending.record.message)) &&
      !records.some((record) => record.id === pending.record.id)
    )
      records.push(pending.record);
    this.resetQueueTracking();
    this.recoverQueue(records, true);
    this.host.update({ queue: { steering: [], followUp: [] }, pendingQueue: emptyPendingQueue() });
  }

  private hasQueueInstruction(id: string): boolean {
    return [...this.trackedQueue.steering, ...this.trackedQueue.followUp, ...this.awaitingQueueStarts].some(
      (record) => record.id === id,
    );
  }

  private pendingQueueState(): PendingQueue {
    const awaiting = (kind: RuntimeQueueKind) =>
      this.awaitingQueueStarts.filter((record) => record.kind === kind).map((record) => publicQueueInstruction(record));
    return {
      steering: [
        ...awaiting("steering"),
        ...this.trackedQueue.steering.map((record) => publicQueueInstruction(record)),
      ],
      followUp: [
        ...awaiting("followUp"),
        ...this.trackedQueue.followUp.map((record) => publicQueueInstruction(record)),
      ],
    };
  }

  public confirmQueueStart(text: string | undefined): void {
    if (text === undefined) return;
    const index = this.awaitingQueueStarts.findIndex((record) => record.message === text);
    if (index < 0) return;
    const [record] = this.awaitingQueueStarts.splice(index, 1);
    if (!record) return;
    if (this.pendingInstruction?.record.id === record.id) this.pendingInstruction.delivered = true;
    this.host.delivered(publicQueueInstruction(record));
    this.host.update({ pendingQueue: this.pendingQueueState() });
  }
}

function publicQueueInstruction(record: TrackedQueueInstruction): PendingQueueInstruction {
  const text =
    record.recoveryText.length > maxPendingQueueDisplayCharacters
      ? `${record.recoveryText.slice(0, maxPendingQueueDisplayCharacters - 1)}…`
      : record.recoveryText;
  return {
    id: record.id,
    kind: record.kind,
    text,
    hasAttachments: record.hasAttachments,
  };
}

function arraysEqual(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
