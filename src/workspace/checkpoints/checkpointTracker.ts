import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { decodeText, safeRelativePath } from "../../gitSnapshots";
import { acquireOperation, observeOperations } from "../operations";
import {
  checkpointPathKey,
  maxCheckpointBytes,
  maxCheckpointFile as maxFile,
  type SettlementChange,
  type SettlementEntry,
} from "./checkpointCapture";
import { captureCheckpoint, settleCheckpoint } from "./checkpointCaptureHost";
import { CheckpointHistory, expectedToolText, type FileObservation, type RequestCheckpoint } from "./checkpointHistory";

export type CheckpointStatus = RequestCheckpoint["status"];
export type CheckpointObservation =
  | FileObservation
  | { readonly kind: "unproven"; readonly tool: string }
  | { readonly kind: "invalid"; readonly missingPath: boolean };

interface EditorChanges {
  readonly paths: ReadonlySet<string>;
  readonly ambiguous: boolean;
  collectDirty(): void;
  dispose(): void;
}

export interface CheckpointHost {
  observeEditorChanges(root: string): EditorChanges;
  fileUri(absolute: string): string;
  isDirtyFile(absolute: string): boolean;
  requireTrustedFile(): void;
  restoreFile(absolute: string, before: string, after: string): void;
  clearPreviews(): void;
  onInvalidate(): void;
}

const concurrentWriterExclusion = "Concurrent workspace writers: request attribution is unproven; restore unavailable.";
const invalidatedCheckpointExclusion =
  "Other workspace activity: historical checkpoint attribution is unverified; restore unavailable.";
export interface TrackedFileChange {
  readonly id: string;
  readonly uri: string;
  readonly label: string;
  readonly created: boolean;
  readonly deleted: boolean;
  readonly canRevert: boolean;
  readonly canPreview: boolean;
}
interface StartFile {
  before: string;
  expected: string;
  announced: boolean;
  unsupported: boolean;
}
export class CheckpointTracker {
  public constructor(private readonly host: CheckpointHost) {}

  private readonly history = new CheckpointHistory();
  private readonly invalidatedCheckpoints = new WeakSet<RequestCheckpoint>();
  private operationObserver: ReturnType<typeof observeOperations> | undefined;
  private observedRoot: string | undefined;
  private current:
    | {
        cwd: string;
        rootIdentity: { dev: bigint; ino: bigint };
        sessionId: string;
        startedAt: number;
        files: Map<string, StartFile>;
        expectedBytes: number;
        exclusions: string[];
        unprovenEffects: boolean;
      }
    | undefined;
  private latest: RequestCheckpoint | undefined;
  private capture: AbortController | undefined;
  private settlement:
    | {
        controller: AbortController;
        status: CheckpointStatus;
        invalidated: boolean;
        result: Promise<TrackedFileChange[] | undefined>;
      }
    | undefined;

  public get hasProtectedRecovery(): boolean {
    return this.history.values.some((record) => record.restoreFailed);
  }

  /** Enable conservative history invalidation when multiple local sessions can use this workspace. */
  public enableConcurrentSafety(cwd: string): void {
    const root = realpathSync(cwd);
    if (this.operationObserver && this.observedRoot === root) return;
    this.operationObserver?.dispose();
    this.observedRoot = root;
    this.invalidateCheckpoints();
    this.operationObserver = observeOperations(root, (owner) => {
      if (owner !== this) this.invalidateCheckpoints();
    });
  }

  /** Retain recovery snapshots, but do not restore their unverified historical attribution. */
  public invalidateCheckpoints(): void {
    if (this.settlement) this.settlement.invalidated = true;
    for (const record of this.history.values) this.invalidatedCheckpoints.add(record);
    this.host.clearPreviews();
    this.host.onInvalidate();
  }

  /** Call again after startRequest if overlap was detected before capture began. */
  public invalidateConcurrentRequest(): void {
    this.invalidateCheckpoints();
    const request = this.current;
    if (!request) return;
    request.unprovenEffects = true;
    if (!request.exclusions.includes(concurrentWriterExclusion)) request.exclusions.unshift(concurrentWriterExclusion);
  }

  public async prepareRequest(root: string, sessionId: string, requestSignal: AbortSignal) {
    if (this.capture || this.current) throw new Error("A checkpoint request is already pending.");
    const { dev, ino } = statSync(root, { bigint: true });
    const rootIdentity = { dev, ino };
    const controller = new AbortController();
    this.capture = controller;
    const signal = AbortSignal.any([controller.signal, requestSignal]);
    const files = new Map<string, StartFile>();
    const exclusions: string[] = [];
    let expectedBytes = 0;
    const editorChanges = this.host.observeEditorChanges(root);
    const names = new Map<string, string>();
    const dispose = () => {
      editorChanges.dispose();
      if (this.capture === controller) this.capture = undefined;
    };
    try {
      editorChanges.collectDirty();
      await captureCheckpoint(root, new Set(editorChanges.paths), signal, (record) => {
        if ("exclusion" in record) exclusions.push(record.exclusion);
        else {
          const { path: name, before } = record;
          files.set(name, { before, expected: before, announced: false, unsupported: false });
          names.set(checkpointPathKey(path.join(root, name)), name);
          expectedBytes += Buffer.byteLength(before);
        }
      });
      return {
        dispose,
        commit: (overlapped: boolean) => {
          if (signal.aborted || this.capture !== controller) throw new Error("Pi request was cancelled.");
          if (!sameWorkspaceRoot(root, rootIdentity)) throw new Error("Workspace changed during checkpoint capture.");
          if (editorChanges.ambiguous) throw new Error("Too many editor changes during checkpoint capture.");
          for (const key of editorChanges.paths) {
            const name = names.get(key);
            const file = name === undefined ? undefined : files.get(name);
            if (name === undefined || !file) continue;
            files.delete(name);
            expectedBytes -= Buffer.byteLength(file.before);
            exclusions.push(`${name}: editor buffer changed during capture`);
          }
          if (this.operationObserver && this.observedRoot !== root) this.enableConcurrentSafety(root);
          this.host.clearPreviews();
          this.current = {
            cwd: root,
            rootIdentity,
            sessionId,
            startedAt: Date.now(),
            files,
            expectedBytes,
            exclusions,
            unprovenEffects: overlapped,
          };
          if (overlapped) exclusions.unshift(concurrentWriterExclusion);
          this.latest = undefined;
          dispose();
        },
      };
    } catch (error) {
      dispose();
      throw error;
    }
  }

  public async startRequest(cwd: string, sessionId = "unknown"): Promise<void> {
    const prepared = await this.prepareRequest(realpathSync(cwd), sessionId, new AbortController().signal);
    try {
      prepared.commit(false);
    } finally {
      prepared.dispose();
    }
  }

  /** Direct shell has no deterministic file attribution or restorable coverage. */
  public recordShellRequest(cwd: string, sessionId = "unknown", status: CheckpointStatus = "completed"): void {
    this.host.clearPreviews();
    this.latest = this.history.add({
      repository: cwd,
      sessionId,
      startedAt: Date.now(),
      completedAt: Date.now(),
      status,
      files: [],
      exclusions: [
        "Direct shell: all file, process, and external effects are non-restorable. Inspect Source Control and processes.",
      ],
    });
  }

  public observe(observation: CheckpointObservation): void {
    const request = this.current;
    if (!request || this.settlement) return;
    if (observation.kind === "unproven") {
      request.unprovenEffects = true;
      if (request.exclusions.length < 1000)
        request.exclusions.push(`Shell/custom tool with unproven side effects: ${observation.tool.slice(0, 200)}`);
      return;
    }
    if (observation.kind === "invalid") {
      request.unprovenEffects = true;
      if (observation.missingPath) request.exclusions.push("Tool with unknown/oversized path");
      return;
    }
    const relative = path.relative(request.cwd, path.resolve(request.cwd, observation.path)).split(path.sep).join("/");
    const file = request.files.get(relative);
    if (!file) {
      request.exclusions.push(`${relative}: not pre-captured (creation/deletion/outside scope)`);
      return;
    }
    file.announced = true;
    if (file.unsupported) return;
    const expected = expectedToolText(file.expected, observation);
    const nextBytes = request.expectedBytes - Buffer.byteLength(file.expected) + Buffer.byteLength(expected ?? "");
    if (expected === undefined || Buffer.byteLength(expected) > maxFile || nextBytes > maxCheckpointBytes) {
      request.expectedBytes -= Buffer.byteLength(file.expected);
      file.expected = "";
      file.unsupported = true;
    } else {
      request.expectedBytes = nextBytes;
      file.expected = expected;
    }
  }

  /** One complete comparison per request. Undefined means the originating request no longer owns the result. */
  public finishRequest(
    status: CheckpointStatus = "completed",
    canPublish: () => boolean = () => true,
  ): Promise<TrackedFileChange[] | undefined> {
    if (this.settlement) {
      if (status === "process-exit") this.settlement.status = status;
      return this.settlement.result;
    }
    const request = this.current;
    if (!request) return Promise.resolve(undefined);
    const changed: SettlementChange[] = [];
    const editorChanges = this.host.observeEditorChanges(request.cwd);
    editorChanges.collectDirty();
    const controller = new AbortController();
    const settlement: NonNullable<CheckpointTracker["settlement"]> = {
      controller,
      status,
      invalidated: false,
      result: settleCheckpoint(
        request.cwd,
        request.files.size,
        settlementEntries(request.files),
        controller.signal,
        (change) => changed.push(change),
      )
        .then(
          () => true,
          () => false,
        )
        .then(async (compared) => {
          const stale = new Set<string>();
          let rechecked = false;
          if (
            compared &&
            !controller.signal.aborted &&
            !request.unprovenEffects &&
            !settlement.invalidated &&
            settlement.status !== "process-exit"
          ) {
            // Check only the files that could be offered for restore, after the full comparison ends.
            const entries: SettlementEntry[] = [];
            for (const { path, matched } of changed) {
              const file = request.files.get(path);
              if (matched && file) entries.push({ path, before: file.expected });
            }
            if (entries.length) {
              rechecked = await settleCheckpoint(
                request.cwd,
                entries.length,
                entries.values(),
                controller.signal,
                ({ path }) => stale.add(path),
              ).then(
                () => true,
                () => false,
              );
            }
          }
          if (controller.signal.aborted || !canPublish() || !sameWorkspaceRoot(request.cwd, request.rootIdentity))
            return undefined;
          editorChanges.collectDirty();
          return this.publishSettlement(
            request,
            settlement.status,
            settlement.invalidated,
            editorChanges,
            compared ? changed : undefined,
            (name) => rechecked && !stale.has(name),
          );
        })
        .finally(() => {
          editorChanges.dispose();
          if (this.settlement === settlement) {
            this.current = undefined;
            this.settlement = undefined;
          }
        }),
    };
    this.settlement = settlement;
    return settlement.result;
  }

  private publishSettlement(
    request: NonNullable<CheckpointTracker["current"]>,
    status: CheckpointStatus,
    invalidated: boolean,
    editorChanges: EditorChanges,
    changed: SettlementChange[] | undefined,
    canRevert: (name: string) => boolean,
  ): TrackedFileChange[] {
    if (status === "process-exit") {
      request.unprovenEffects = true;
      request.exclusions.push("Process exited without settlement: final tool/descendant attribution is unverified.");
    }
    if (invalidated && !request.unprovenEffects) {
      request.unprovenEffects = true;
      request.exclusions.unshift(invalidatedCheckpointExclusion);
    }
    if (editorChanges.ambiguous)
      request.exclusions.unshift("Too many editor changes during settlement: restore coverage unavailable.");
    if (!changed) request.exclusions.unshift("Checkpoint settlement failed: restore coverage unavailable.");
    const files: RequestCheckpoint["files"] = [];
    for (const { path: name, matched } of changed ?? []) {
      const capture = request.files.get(name);
      if (!capture) continue;
      if (
        !matched ||
        request.unprovenEffects ||
        editorChanges.ambiguous ||
        editorChanges.paths.has(checkpointPathKey(path.join(request.cwd, name)))
      ) {
        if (request.exclusions.length < 1000)
          request.exclusions.push(
            `${name}: uncertain attribution, unsupported tool, deletion, shell effect, dirty buffer, or stale content`,
          );
      } else files.push({ path: name, before: capture.before, after: capture.expected });
    }
    if (request.unprovenEffects)
      request.exclusions.push("Shell/custom/unfinished effects: historical restore unavailable for all affected files");
    this.latest = this.history.add({
      repository: request.cwd,
      sessionId: request.sessionId,
      startedAt: request.startedAt,
      completedAt: Date.now(),
      status,
      files,
      exclusions: request.exclusions.slice(0, 1000),
    });
    return this.listChanges(canRevert);
  }

  public get changes(): TrackedFileChange[] {
    return this.listChanges();
  }
  private listChanges(canRevert?: (name: string) => boolean): TrackedFileChange[] {
    const record = this.latest;
    if (!record) return [];
    const check =
      canRevert ??
      ((name: string) => {
        try {
          this.preflight(record, [name]);
          return true;
        } catch {
          return false;
        }
      });
    return record.files
      .filter((file) => !file.reverted)
      .map((file) => ({
        id: `${record.id}:${file.path}`,
        uri: this.host.fileUri(path.join(record.repository, file.path)),
        label: file.path,
        created: false,
        deleted: false,
        canRevert: check(file.path),
        canPreview: true,
      }));
  }
  public checkRestore(id: string): void {
    this.host.requireTrustedFile();
    const { record, name } = this.resolve(id);
    this.preflight(record, [name]);
  }
  protected previewFile(id: string) {
    const {
      record,
      name,
      file: { before, after },
    } = this.resolve(id);
    return { checkpointId: record.id, repository: record.repository, name, before, after };
  }

  protected checkpointsFor(cwd: string, sessionId: string | undefined) {
    const root = realpathSync(cwd);
    return this.history.values
      .filter((record) => record.repository === root && record.sessionId === sessionId)
      .map((record) => ({
        id: record.id,
        startedAt: record.startedAt,
        covered: record.files.length,
        excluded: this.checkpointExclusions(record).length,
        status: record.status,
      }));
  }

  protected coverage(id: string) {
    const record = this.history.require(id);
    return {
      id,
      sessionId: record.sessionId,
      status: record.status,
      files: record.files.map(({ path, reverted }) => ({ path, reverted })),
      exclusions: [...this.checkpointExclusions(record)],
      restoreFailed: record.restoreFailed,
    };
  }

  protected checkSelection(id: string, names: string[]): void {
    this.preflight(this.history.require(id), names);
  }

  public revert(id: string): TrackedFileChange[] {
    const { record, name } = this.resolve(id);
    this.restore(record.id, [name]);
    return this.changes;
  }
  protected restore(id: string, names: string[]): void {
    const record = this.history.require(id);
    this.host.requireTrustedFile();
    const release = acquireOperation(record.repository, "checkpoint restore", this);
    const reverted: string[] = [];
    try {
      this.preflight(record, names);
      for (const name of names) {
        this.preflight(record, [name]);
        const file = record.files.find((file) => file.path === name);
        if (!file) throw new Error("Unknown checkpoint file.");
        this.host.restoreFile(path.join(record.repository, name), file.before, file.after);
        file.reverted = true;
        reverted.push(name);
      }
      record.restoreFailed = false;
    } catch (error) {
      record.restoreFailed = true;
      throw new Error(
        `Checkpoint restore stopped. Reverted: ${reverted.join(", ") || "none"}. Recovery snapshots retained. ${error instanceof Error ? error.message : error}`,
      );
    } finally {
      release();
    }
  }
  private checkpointExclusions(record: RequestCheckpoint): readonly string[] {
    return this.invalidatedCheckpoints.has(record)
      ? [invalidatedCheckpointExclusion, ...record.exclusions]
      : record.exclusions;
  }
  private preflight(record: RequestCheckpoint, names: string[]): void {
    if (this.invalidatedCheckpoints.has(record)) throw new Error(invalidatedCheckpointExclusion);
    this.history.assertRestorable(record.id, names, (name) => ({
      text: readCovered(record.repository, name),
      dirty: this.host.isDirtyFile(path.join(record.repository, name)),
    }));
  }
  private resolve(id: string) {
    const colon = id.indexOf(":");
    const record = this.history.require(id.slice(0, colon));
    const name = id.slice(colon + 1);
    const file = record.files.find((file) => file.path === name);
    if (!file) throw new Error("Unknown checkpoint file.");
    return { record, name, file };
  }
  public cancelPendingSettlement(): void {
    this.settlement?.controller.abort();
  }

  public resetSession(): void {
    this.capture?.abort();
    this.cancelPendingSettlement();
    this.settlement = undefined;
    this.current = undefined;
    this.latest = undefined;
    this.history.clear();
    this.host.clearPreviews();
  }
  public dispose(): void {
    this.operationObserver?.dispose();
    this.operationObserver = undefined;
    this.resetSession();
  }
}
function sameWorkspaceRoot(root: string, identity: { dev: bigint; ino: bigint }): boolean {
  try {
    if (realpathSync(root) !== root) return false;
    const current = statSync(root, { bigint: true });
    return current.isDirectory() && current.dev === identity.dev && current.ino === identity.ino;
  } catch {
    return false;
  }
}
function* settlementEntries(files: Map<string, StartFile>): Generator<SettlementEntry> {
  for (const [path, file] of files)
    yield { path, before: file.before, expected: file.announced && !file.unsupported ? file.expected : undefined };
}
function readCovered(root: string, relative: string): string | undefined {
  try {
    if (!safeRelativePath(relative) || realpathSync(root) !== root) return undefined;
    let target = root;
    for (const part of relative.split("/")) {
      target = path.join(target, part);
      if (lstatSync(target).isSymbolicLink()) return undefined;
    }
    const fd = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > maxFile) return undefined;
      const bytes = Buffer.alloc(stat.size + 1);
      const count = readSync(fd, bytes, 0, bytes.length, 0);
      const afterStat = fstatSync(fd);
      return count === stat.size && afterStat.size === stat.size && afterStat.mtimeMs === stat.mtimeMs
        ? decodeText(bytes.subarray(0, count))
        : undefined;
    } finally {
      closeSync(fd);
    }
  } catch {
    return undefined;
  }
}
