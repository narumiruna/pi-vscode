import { randomUUID } from "node:crypto";
import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
import { buildPiProcessEnvironment, planPiSpawn } from "../../piSpawn";
import { acquireOperation } from "../../workspace/operations";
import { vscodeAnnotationTokenEnvironmentKey } from "../bridge";
import {
  buildRpcArguments,
  controlCommand,
  controlResultPrefix,
  type PiRpcClient,
  type PiRpcClientOptions,
  type PiRpcEvent,
  type PiSessionTree,
  verifyPackagedCommands,
} from "../rpc";
import { assertSessionWorkspace, branchTarget, canonicalAssignedSessionPath } from "../sessions";
import { type ControlPlatform, externalOwnershipKey } from "./host";
import type { PiRuntimeState } from "./state";

export interface RuntimeControlHost<Resource = unknown> {
  readonly context: ControlPlatform<Resource>;
  readonly managed?: boolean;
  readonly boundWorkspace?: { readonly identity: string; readonly root: string };
  readonly cwd: string;
  readonly resource: Resource | undefined;
  readonly state: PiRuntimeState;
  readonly client: PiRpcClient | undefined;
  readonly hasPendingDialogs: boolean;
  readonly queuePending: boolean;
  owned<T>(action: () => Promise<T>): Promise<T>;
  start(): Promise<void>;
  startSession(
    sessionFile: string | undefined,
    allowUnsaved: boolean,
    root: string,
    assertOwnership: () => void,
  ): Promise<void>;
  stop(): Promise<void>;
  refresh(): Promise<void>;
  emit(event: PiRpcEvent): void;
  resetUi(): void;
  terminalOptions(): Promise<PiRpcClientOptions>;
}

interface ExternalOwnership {
  readonly version: 1;
  readonly root: string;
  readonly sessionFile?: string;
  readonly sessionId?: string;
}
function parseOwnership(value: unknown): ExternalOwnership | "invalid" {
  if (typeof value !== "object" || value === null) return "invalid";
  const marker = value as Record<string, unknown>;
  if (Object.keys(marker).some((key) => !["version", "root", "sessionFile", "sessionId"].includes(key)))
    return "invalid";
  if (
    marker.version !== 1 ||
    typeof marker.root !== "string" ||
    marker.root.length > 4_096 ||
    !path.isAbsolute(marker.root) ||
    (marker.sessionFile !== undefined &&
      (typeof marker.sessionFile !== "string" ||
        marker.sessionFile.length > 4_096 ||
        !path.isAbsolute(marker.sessionFile))) ||
    (marker.sessionId !== undefined && (typeof marker.sessionId !== "string" || marker.sessionId.length > 200))
  )
    return "invalid";
  return {
    version: 1,
    root: marker.root,
    sessionFile: marker.sessionFile as string | undefined,
    sessionId: marker.sessionId as string | undefined,
  };
}

export function terminalWorkspaceRoot(value: unknown): string | undefined {
  const marker = parseOwnership(value);
  return marker === "invalid" ? undefined : marker.root;
}

export interface PiSessionTransferSnapshot {
  readonly sessionDir: string;
  readonly sessionId: string;
  readonly sessionFile: string;
  readonly leafId: string | null;
  readonly entriesHash: string;
}

interface WorkspaceLease {
  readonly root: string;
  readonly release: () => void;
}

interface TerminalClaim {
  owner?: object;
  lease?: WorkspaceLease;
}

// A terminal can outlive its editor. Keep the exact workspace lease until explicit recovery.
const terminalOwners = new WeakMap<object, TerminalClaim>();

/** Foreground control, origin validation, and terminal ownership share one lifecycle. */
export class PiRuntimeControl<Resource = unknown> {
  private generation = 0;
  private launchPolicy: string | undefined;
  private invalidRoot = false;
  private persistedOwnership: ExternalOwnership | "invalid" | undefined;
  private disposed = false;
  private operationLease?: WorkspaceLease;

  private get terminal(): WorkspaceLease | undefined {
    return terminalOwners.get(this.host.context.workspaceState)?.lease;
  }

  public constructor(private readonly host: RuntimeControlHost<Resource>) {}

  public invalidate(): void {
    this.generation++;
  }
  public clientStarted(): void {
    this.generation++;
    this.launchPolicy = this.policyFingerprint();
  }
  public get ownsTerminal(): boolean {
    return terminalOwners.get(this.host.context.workspaceState)?.owner === this;
  }

  private readOwnership(): ExternalOwnership | "invalid" | undefined {
    const stored = this.host.context.workspaceState.get<unknown>(externalOwnershipKey);
    return stored === undefined ? undefined : parseOwnership(stored);
  }

  public async initializeOwnership(): Promise<void> {
    const storage = this.host.context.workspaceState;
    const claim = terminalOwners.get(storage) ?? {};
    if (this.disposed || claim.owner) return;
    const marker = this.readOwnership();
    if (!marker) return;
    // Claim synchronously, before resolving the root or notifying workspace-operation observers.
    claim.owner = this;
    terminalOwners.set(storage, claim);
    this.persistedOwnership = marker;
    try {
      const root = marker === "invalid" ? await this.workspaceRoot() : await realpath(marker.root);
      if (this.disposed || this.persistedOwnership !== marker) return;
      if (marker !== "invalid" && root !== marker.root) {
        this.invalidRoot = true;
        return;
      }
      claim.lease ??= { root, release: acquireOperation(root, "external Pi ownership recovery") };
    } catch {
      // Missing paths, trust, and conflicting operations do not authorize a new foreground writer.
    }
  }

  public get terminalBlocksStartup(): boolean {
    const storage = this.host.context.workspaceState;
    return (
      this.persistedOwnership !== undefined ||
      terminalOwners.has(storage) ||
      (this.host.managed === true && storage.get<unknown>(externalOwnershipKey) !== undefined)
    );
  }

  public assertSidebarOwnership(): void {
    if (this.disposed) throw new Error("Pi control is disposed.");
    if (this.terminalBlocksStartup)
      throw new Error(
        "Pi is owned by the terminal or cleanup is uncertain. Use Return Pi from Terminal / Recover Ownership first.",
      );
  }

  private assertTerminalOwnership(marker: ExternalOwnership | "invalid"): void {
    if (
      this.disposed ||
      !this.ownsTerminal ||
      this.persistedOwnership !== marker ||
      JSON.stringify(this.readOwnership()) !== JSON.stringify(marker)
    )
      throw new Error("Terminal ownership changed. Recover ownership explicitly before retrying.");
  }

  private releaseOwnership(cleared?: TerminalClaim): void {
    const storage = this.host.context.workspaceState;
    const claim = terminalOwners.get(storage);
    if (claim && (claim.owner === this || (claim === cleared && !claim.owner))) {
      terminalOwners.delete(storage);
      claim.lease?.release();
    }
    this.persistedOwnership = undefined;
    this.invalidRoot = false;
  }

  private async clearOwnership(marker: ExternalOwnership | "invalid"): Promise<void> {
    this.assertTerminalOwnership(marker);
    // Disposal can detach the owner while the marker is being removed. Release only that claim.
    const storage = this.host.context.workspaceState;
    const claim = terminalOwners.get(storage);
    await storage.update(externalOwnershipKey, undefined);
    this.releaseOwnership(claim);
  }

  private async persistOwnership(
    root: string,
    assertCurrent: (marker?: ExternalOwnership) => Promise<void>,
    expectedOrigin?: () => Promise<void>,
  ): Promise<ExternalOwnership> {
    const sessionFile = this.host.state.sessionFile;
    let sessionId = this.host.state.sessionId;
    if (sessionFile) {
      let saved = true;
      try {
        await lstat(sessionFile);
      } catch (error) {
        if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") throw error;
        saved = false;
      }
      if (saved) await assertSessionWorkspace(sessionFile, root);
      else sessionId = undefined; // Pi can reopen an unsaved path; its pre-save ID is not durable.
    }
    const marker = parseOwnership({ version: 1, root, sessionFile, sessionId });
    if (marker === "invalid") throw new Error("Pi ownership metadata exceeds its bounds.");
    this.assertSidebarOwnership();
    const storage = this.host.context.workspaceState;
    const lease = this.operationLease;
    if (!lease || lease.root !== root) throw new Error("Pi handoff requires the original workspace operation.");
    terminalOwners.set(storage, { owner: this, lease });
    try {
      await storage.update(externalOwnershipKey, marker);
    } catch (error) {
      this.releaseOwnership();
      throw error;
    }
    if (this.disposed) throw new Error("Pi control is disposed.");
    this.persistedOwnership = marker;
    await expectedOrigin?.();
    await assertCurrent(marker);
    return marker;
  }

  private async assertSessionBinding(root: string, allowUnsaved = false): Promise<void> {
    const sessionFile = this.host.state.sessionFile;
    if (!sessionFile) return;
    try {
      await lstat(sessionFile);
    } catch (error) {
      if (allowUnsaved && error instanceof Error && "code" in error && error.code === "ENOENT") return;
      throw error;
    }
    await assertSessionWorkspace(sessionFile, root);
  }

  private requireActiveClient(): PiRpcClient {
    const client = this.host.client;
    if (!client?.isRunning) throw new Error("Pi did not establish a running client.");
    return client;
  }

  private policyFingerprint(): string {
    return JSON.stringify({
      ...this.host.context.settings(this.host.resource),
      approveProjectResources: this.host.context.projectResourcesApproved(),
    });
  }
  private async workspaceRoot(): Promise<string> {
    const { context, resource, cwd } = this.host;
    if (!context.isTrusted()) throw new Error("Pi controls require a trusted workspace.");
    if (resource && !["file", "untitled"].includes(context.describe(resource).scheme))
      throw new Error("Pi controls require a file-backed workspace.");
    const binding = this.host.boundWorkspace;
    const workspace = () => context.workspace(resource) ?? (binding ? undefined : context.workspace());
    const folder = workspace();
    if (folder?.scheme !== "file") throw new Error("Pi controls require a file-backed workspace.");
    const root = await realpath(cwd);
    if (
      !context.isTrusted() ||
      this.host.resource !== resource ||
      cwd !== this.host.cwd ||
      (binding && (folder.identity !== binding.identity || root !== binding.root)) ||
      workspace()?.identity !== folder.identity
    )
      throw new Error("Pi control workspace changed.");
    return root;
  }

  /** Cold operations do not start Pi. Approval callbacks must call assertCurrent after each dialog. */
  public async withWorkspaceOperation<T>(
    label: string,
    action: (assertCurrent: () => Promise<void>) => Promise<T>,
  ): Promise<T> {
    return this.withOperation(label, false, (_client, assertCurrent) => action(assertCurrent));
  }

  public async withForegroundOperation<T>(
    label: string,
    action: (client: PiRpcClient, assertCurrent: () => Promise<void>) => Promise<T>,
  ): Promise<T> {
    return this.withOperation(label, true, (client, assertCurrent) => {
      if (!client) throw new Error("Pi is not running.");
      return action(client, assertCurrent);
    });
  }

  private async withOperation<T>(
    label: string,
    foreground: boolean,
    action: (client: PiRpcClient | undefined, assertCurrent: () => Promise<void>) => Promise<T>,
  ): Promise<T> {
    return this.host.owned(async () => {
      if (!this.host.managed) await this.initializeOwnership();
      this.assertSidebarOwnership();
      const selectedRoot = await this.workspaceRoot();
      if (foreground) await this.host.start();
      if (this.host.state.busy || this.host.queuePending || this.host.hasPendingDialogs)
        throw new Error("Wait for foreground work, queues, and extension dialogs.");
      const root = await this.workspaceRoot();
      if (root !== selectedRoot) throw new Error("Workspace changed during Pi startup.");
      const client = this.host.client;
      const generation = this.generation;
      const origin = JSON.stringify([this.host.state.sessionId, this.host.state.sessionFile]);
      const policy = this.policyFingerprint();
      const lease = { root, release: acquireOperation(root, label) };
      this.operationLease = lease;
      const assertOrigin = async (marker?: ExternalOwnership) => {
        const currentRoot = await this.workspaceRoot();
        if (marker) this.assertTerminalOwnership(marker);
        else this.assertSidebarOwnership();
        if (
          root !== currentRoot ||
          client !== this.host.client ||
          generation !== this.generation ||
          origin !== JSON.stringify([this.host.state.sessionId, this.host.state.sessionFile]) ||
          policy !== this.policyFingerprint() ||
          this.host.state.busy ||
          this.host.queuePending ||
          this.host.hasPendingDialogs
        )
          throw new Error("Pi operation origin changed. Start again.");
        if (foreground && (!client?.isRunning || this.launchPolicy !== policy))
          throw new Error(
            "Pi launch policy changed or Pi stopped. Restart Pi explicitly before applying these changes.",
          );
      };
      const assertCurrent = async (marker?: ExternalOwnership) => {
        await assertOrigin(marker);
        if (foreground && client) {
          // Pi assigns a path before an empty session is saved. The captured canonical
          // launch binding remains authoritative until a header exists; other I/O errors fail.
          await this.assertSessionBinding(root, true);
          const actual = await client.getState();
          if (
            actual.isStreaming ||
            actual.isCompacting ||
            Number(actual.pendingMessageCount ?? 0) > 0 ||
            actual.sessionId !== this.host.state.sessionId ||
            actual.sessionFile !== this.host.state.sessionFile
          )
            throw new Error("Pi actual session is busy or changed. Refresh before this operation.");
          await assertOrigin(marker);
        }
      };
      try {
        await assertCurrent();
        return await action(client, assertCurrent);
      } finally {
        this.operationLease = undefined;
        if (this.terminal !== lease) lease.release();
      }
    });
  }

  public async reloadResources(): Promise<boolean> {
    return this.withForegroundOperation("reload Pi resources", async (client, assertCurrent) => {
      const approval = await this.host.context.confirm(
        "Reload approved Pi resources? This executes extension code. Launch policy remains unchanged.",
        "Reload Resources",
      );
      if (!approval) return false;
      await assertCurrent();
      const tree = await client.getTree();
      await this.runControl(client, assertCurrent, tree.leafId, "reload");
      return true;
    });
  }
  public async restartSessionProcess(): Promise<boolean> {
    return this.withWorkspaceOperation("restart Pi with current launch policy", async (assertCurrent) => {
      const approval = await this.host.context.confirm(
        "Restart Pi with the current launch settings and project-resource approval? This stops the foreground process, retains the session, and does not replay requests.",
        "Restart Pi",
      );
      if (!approval) return false;
      await assertCurrent();
      const client = this.host.client;
      const sessionId = this.host.state.sessionId;
      const sessionFile = this.host.state.sessionFile;
      const root = await this.workspaceRoot();
      const policy = this.policyFingerprint();
      if (client?.isRunning) {
        const state = await client.getState();
        if (state.isStreaming || state.isCompacting || Number(state.pendingMessageCount ?? 0) > 0)
          throw new Error("Wait for Pi before restarting.");
        if (state.sessionId !== sessionId || state.sessionFile !== sessionFile)
          throw new Error("Pi session changed before restart. Refresh before restarting.");
      }
      await assertCurrent();
      if (this.host.managed && !client && !sessionFile) {
        // A cold runtime still needs its normal restore and initial-session validation.
        await this.host.start();
        try {
          await this.verifyStartedClient();
          this.assertSidebarOwnership();
        } catch (error) {
          await this.host.stop();
          throw error;
        }
        this.host.emit({ type: "resources_reloaded", action: "restart" });
        return true;
      }
      let uncertain = false;
      const subscription = client?.onEvent((event) => {
        if (event.type === "runtime_warning" && event.warningCode === "cleanup-unverified") uncertain = true;
      });
      let marker: ExternalOwnership;
      try {
        marker = await this.persistOwnership(root, assertCurrent);
        await this.host.stop();
      } finally {
        subscription?.dispose();
      }
      if (uncertain) {
        const inspected = await this.host.context.confirm(
          "Pi cleanup is unverified. Inspect and stop remaining Pi processes and tools before restarting.",
          "I Checked: Restart Pi",
        );
        if (!inspected) return false;
      }
      if (
        this.disposed ||
        !this.terminal ||
        root !== (await this.workspaceRoot()) ||
        policy !== this.policyFingerprint() ||
        this.host.client
      )
        throw new Error("Pi restart origin changed. Recover ownership explicitly before retrying.");
      try {
        await this.startOwnedSession(marker, root);
        await this.clearOwnership(marker);
        this.host.emit({ type: "resources_reloaded", action: "restart" });
        return true;
      } catch (error) {
        await this.host.stop();
        throw new Error(`Pi restart failed after stopping the old process. No replay or rollback. ${String(error)}`);
      }
    });
  }

  public async getSessionTree(): Promise<PiSessionTree & { readonly origin: string }> {
    return this.withForegroundOperation("browse Pi session tree", async (client, assertCurrent) => {
      const tree = await client.getTree();
      await assertCurrent();
      return { ...tree, origin: this.branchOrigin(tree.leafId) };
    });
  }
  private branchOrigin(leafId: string | null): string {
    return JSON.stringify([this.generation, this.host.state.sessionId, this.host.state.sessionFile, leafId]);
  }
  public async branchSession(
    action: "fork" | "clone" | "navigate",
    origin: string,
    targetId?: string,
  ): Promise<{ cancelled: boolean; text?: string }> {
    return this.withForegroundOperation(`${action} Pi session`, (client, assertCurrent) =>
      this.applyBranch(client, assertCurrent, action, origin, targetId),
    );
  }

  public async chooseSessionBranch(
    select: (tree: PiSessionTree) => Promise<{ action: "fork" | "clone" | "navigate"; targetId?: string } | undefined>,
  ): Promise<{ cancelled: boolean; text?: string }> {
    return this.withForegroundOperation("choose Pi branch", async (client, assertCurrent) => {
      const tree = await client.getTree();
      await assertCurrent();
      const origin = this.branchOrigin(tree.leafId);
      const selected = await select(tree);
      if (!selected) return { cancelled: true };
      await assertCurrent();
      return this.applyBranch(client, assertCurrent, selected.action, origin, selected.targetId);
    });
  }

  private async applyBranch(
    client: PiRpcClient,
    assertCurrent: () => Promise<void>,
    action: "fork" | "clone" | "navigate",
    origin: string,
    targetId?: string,
  ): Promise<{ cancelled: boolean; text?: string }> {
    const tree = await client.getTree();
    await assertCurrent();
    if (origin !== this.branchOrigin(tree.leafId)) throw new Error("Session tree changed. Browse it again.");
    if (action !== "navigate" && this.host.state.sessionFile) {
      try {
        await this.assertSessionBinding(await this.workspaceRoot());
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "ENOENT")
          throw new Error("Pi has not saved this session yet. Fork/clone requires saved history.");
        throw error;
      }
      await assertCurrent();
    }
    const target = branchTarget(tree, action, targetId);
    if (action === "navigate") {
      const cancelled = await this.runControl(client, assertCurrent, tree.leafId, action, targetId);
      try {
        const actual = await client.getTree();
        const expectedLeaf = target?.role === "user" || target?.type === "custom_message" ? target.parentId : targetId;
        if (this.host.client !== client || (!cancelled && actual.leafId !== expectedLeaf && targetId !== tree.leafId))
          throw new Error("Navigation did not reach the expected leaf.");
        return { cancelled, text: !cancelled && target?.role === "user" ? target.text : undefined };
      } catch (error) {
        return this.uncertain(client, error);
      }
    }
    this.host.resetUi();
    this.generation++;
    const oldSessionId = this.host.state.sessionId;
    let extensionFailed = false;
    const subscription = client.onEvent((event) => {
      if (event.type === "extension_error") extensionFailed = true;
    });
    try {
      const result = action === "fork" && target ? await client.fork(target.id) : await client.clone();
      if (extensionFailed) throw new Error("Pi extension failed during branching.");
      if (!result.cancelled) {
        await verifyPackagedCommands(
          await client.getCommands(),
          path.join(this.host.context.extensionRoot, "resources"),
        );
        await this.host.refresh();
        if (extensionFailed || this.host.client !== client || this.host.state.sessionId === oldSessionId)
          throw new Error("Pi did not establish a new branch session identity.");
      }
      return result;
    } catch (error) {
      return this.uncertain(client, error);
    } finally {
      subscription.dispose();
    }
  }
  private async uncertain(client: PiRpcClient, error: unknown): Promise<never> {
    await client.stop();
    throw new Error(`Pi control outcome is uncertain; disconnected without replay. ${String(error)}`);
  }
  /** Narrow read-only query inside an already-owned operation. No UI reset, reload, or generation change. */
  public async getSessionTransferSnapshot(
    client: PiRpcClient,
    assertCurrent: () => Promise<void>,
    expectedLeafId?: string | null,
  ): Promise<PiSessionTransferSnapshot> {
    await assertCurrent();
    this.assertSidebarOwnership();
    if (client !== this.host.client || !client.isRunning) throw new Error("The snapshot query has an expired client.");
    const resources = path.join(this.host.context.extensionRoot, "resources");
    await verifyPackagedCommands(await client.getCommands(), resources);
    const cwd = await realpath(this.host.cwd);
    await assertCurrent();
    const token = randomUUID();
    let result: PiSessionTransferSnapshot | undefined;
    let failure = false;
    const subscription = client.onEvent((event) => {
      if (
        ["extension_error", "agent_start", "protocol_error"].includes(event.type) ||
        (event.type === "extension_ui_request" && event.method === "notify" && event.notifyType === "error")
      )
        failure = true;
      if (
        event.type !== "extension_ui_request" ||
        event.method !== "notify" ||
        typeof event.message !== "string" ||
        !event.message.startsWith(controlResultPrefix)
      )
        return;
      try {
        if (Buffer.byteLength(event.message) > 16_384) throw new Error("oversize");
        const value: unknown = JSON.parse(event.message.slice(controlResultPrefix.length));
        if (!value || typeof value !== "object" || !("token" in value) || value.token !== token) return;
        const fields = value as Record<string, unknown>;
        if (
          result ||
          Object.keys(fields).some(
            (key) => !["token", "sessionDir", "sessionId", "sessionFile", "leafId", "entriesHash"].includes(key),
          ) ||
          [fields.sessionDir, fields.sessionFile].some(
            (value) =>
              typeof value !== "string" || value.length > 4_096 || !path.isAbsolute(value) || value.includes("\0"),
          ) ||
          typeof fields.sessionId !== "string" ||
          !/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(fields.sessionId) ||
          (fields.leafId !== null &&
            (typeof fields.leafId !== "string" || !/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(fields.leafId))) ||
          typeof fields.entriesHash !== "string" ||
          !/^[a-f0-9]{64}$/.test(fields.entriesHash)
        )
          throw new Error("invalid");
        result = {
          sessionDir: fields.sessionDir as string,
          sessionId: fields.sessionId,
          sessionFile: fields.sessionFile as string,
          leafId: fields.leafId as string | null,
          entriesHash: fields.entriesHash,
        };
      } catch {
        failure = true;
      }
    });
    try {
      const disposition = await client.prompt(
        `/${controlCommand} ${JSON.stringify({
          action: "session-location",
          token,
          cwd,
          sessionId: this.host.state.sessionId,
          ...(expectedLeafId !== undefined ? { leafId: expectedLeafId } : {}),
        })}`,
      );
      if (disposition !== "handled" || failure || !result || this.host.client !== client)
        throw new Error("Missing verified session-location acknowledgement.");
      const snapshot: PiSessionTransferSnapshot = result;
      if (
        snapshot.sessionId !== this.host.state.sessionId ||
        !this.host.state.sessionFile ||
        snapshot.sessionFile !== (await canonicalAssignedSessionPath(this.host.state.sessionFile)) ||
        (expectedLeafId !== undefined && snapshot.leafId !== expectedLeafId) ||
        (await realpath(snapshot.sessionDir)) !== snapshot.sessionDir ||
        (await canonicalAssignedSessionPath(snapshot.sessionFile)) !== snapshot.sessionFile ||
        !(await lstat(snapshot.sessionDir)).isDirectory()
      )
        throw new Error("Stale session location.");
      await verifyPackagedCommands(await client.getCommands(), resources);
      await assertCurrent();
      if (failure) throw new Error("Session-location query failed.");
      return snapshot;
    } catch (error) {
      return this.uncertain(client, error);
    } finally {
      subscription.dispose();
    }
  }

  private async runControl(
    client: PiRpcClient,
    assertCurrent: () => Promise<void>,
    leafId: string | null,
    action: "reload" | "navigate",
    targetId?: string,
  ): Promise<boolean> {
    const resources = path.join(this.host.context.extensionRoot, "resources");
    await verifyPackagedCommands(await client.getCommands(), resources);
    const cwd = await realpath(this.host.cwd);
    await assertCurrent();
    const token = randomUUID();
    const sessionId = this.host.state.sessionId;
    const sessionFile = this.host.state.sessionFile;
    let failure: string | undefined;
    let cancelled: boolean | undefined;
    const subscription = client.onEvent((event) => {
      if (
        ["extension_error", "agent_start", "protocol_error"].includes(event.type) ||
        (event.type === "extension_ui_request" && event.method === "notify" && event.notifyType === "error")
      )
        failure = "Pi reported extension failure or unexpected model activity.";
      if (
        event.type === "extension_ui_request" &&
        event.method === "notify" &&
        typeof event.message === "string" &&
        event.message.startsWith(controlResultPrefix)
      ) {
        try {
          const result: unknown = JSON.parse(event.message.slice(controlResultPrefix.length));
          if (
            typeof result === "object" &&
            result !== null &&
            "token" in result &&
            result.token === token &&
            "cancelled" in result &&
            typeof result.cancelled === "boolean"
          )
            cancelled = result.cancelled;
        } catch {
          failure = "Invalid control result.";
        }
      }
    });
    try {
      this.host.resetUi();
      this.generation++;
      const disposition = await client.prompt(
        `/${controlCommand} ${JSON.stringify({
          action,
          token,
          cwd,
          sessionId: this.host.state.sessionId,
          leafId,
          targetId,
        })}`,
      );
      if (
        disposition !== "handled" ||
        failure ||
        this.host.client !== client ||
        (action === "navigate" && cancelled === undefined)
      )
        throw new Error(failure ?? "Missing handled control acknowledgement.");
      await verifyPackagedCommands(await client.getCommands(), resources);
      await this.host.refresh();
      if (
        failure ||
        this.host.client !== client ||
        !this.host.state.connected ||
        this.host.state.busy ||
        this.host.state.sessionId !== sessionId ||
        this.host.state.sessionFile !== sessionFile
      )
        throw new Error("Pi resource refresh did not establish a safe idle runtime.");
      this.host.emit({ type: "resources_reloaded", action });
      return cancelled ?? false;
    } catch (error) {
      return this.uncertain(client, error);
    } finally {
      subscription.dispose();
    }
  }
  public async openInTerminal(expectedOrigin?: () => Promise<void>): Promise<void> {
    await this.withForegroundOperation("hand Pi to terminal", async (client, assertCurrent) => {
      const approval = await this.host.context.confirm(
        "Hand this session to Pi in a terminal? The current writer will stop. Return ownership explicitly before resuming here.",
        "Hand Off to Terminal",
      );
      if (!approval) return;
      await expectedOrigin?.();
      await assertCurrent();
      const options = await this.host.terminalOptions();
      await expectedOrigin?.();
      await assertCurrent();
      const root = await this.workspaceRoot();
      const policy = this.policyFingerprint();
      let cleanupUnverified = false;
      const subscription = client.onEvent((event) => {
        if (event.type === "runtime_warning" && event.warningCode === "cleanup-unverified") cleanupUnverified = true;
      });
      // Persist before stopping: integrated terminals can survive an Extension Host reload.
      let marker: ExternalOwnership;
      try {
        marker = await this.persistOwnership(root, assertCurrent, expectedOrigin);
        await this.host.stop();
      } finally {
        subscription.dispose();
      }
      if (cleanupUnverified) {
        const inspected = await this.host.context.confirm(
          "Pi cleanup is unverified. Inspect and stop remaining Pi processes and tools before another writer starts. Continue only after that check.",
          "I Checked: Continue Handoff",
        );
        if (!inspected) return;
      }
      if (
        this.disposed ||
        !this.terminal ||
        root !== (await this.workspaceRoot()) ||
        policy !== this.policyFingerprint() ||
        this.host.client
      )
        throw new Error("Terminal launch origin changed. Return ownership explicitly before retrying.");
      this.assertTerminalOwnership(marker);
      const unsetEnv = [...(options.unsetEnv ?? []), vscodeAnnotationTokenEnvironmentKey];
      const env = buildPiProcessEnvironment(process.env, options.env, unsetEnv);
      const plan = planPiSpawn(
        options.executablePath,
        [...(options.executableArgs ?? []), ...buildRpcArguments(options).slice(2)],
        { cwd: options.cwd, env },
      );
      const terminalEnv: Record<string, string | null | undefined> = buildPiProcessEnvironment({}, options.env);
      for (const key of unsetEnv) terminalEnv[process.platform === "win32" ? key.toUpperCase() : key] = null;
      // Use the normalized executable and argument array, including standard Windows npm shims.
      this.host.context.openTerminal({ cwd: options.cwd, command: plan.command, args: plan.args, env: terminalEnv });
    });
  }
  private async verifyStartedClient(): Promise<void> {
    await verifyPackagedCommands(
      await this.requireActiveClient().getCommands(),
      path.join(this.host.context.extensionRoot, "resources"),
    );
    await this.host.refresh();
  }

  private async startOwnedSession(marker: ExternalOwnership, root: string): Promise<void> {
    const assertOwnership = () => this.assertTerminalOwnership(marker);
    const { sessionFile, sessionId } = marker;
    assertOwnership();
    await this.host.startSession(sessionFile, sessionId === undefined, root, assertOwnership);
    await this.verifyStartedClient();
    if (
      sessionFile &&
      (this.host.state.sessionFile !== sessionFile ||
        (sessionId !== undefined && this.host.state.sessionId !== sessionId))
    )
      throw new Error("Pi session identity changed while returning ownership.");
  }

  public async returnFromTerminal(): Promise<boolean> {
    if (this.disposed) throw new Error("Pi control is disposed.");
    return this.host.owned(async () => {
      if (!this.host.managed) await this.initializeOwnership();
      const marker = this.persistedOwnership;
      if (!marker) {
        this.assertSidebarOwnership();
        return false;
      }
      const root = await this.workspaceRoot();
      this.assertTerminalOwnership(marker);
      const invalid = marker === "invalid" || this.invalidRoot;
      if (!invalid && marker.root !== root)
        throw new Error("Open the original canonical workspace before returning Pi ownership.");
      const claim = terminalOwners.get(this.host.context.workspaceState);
      if (claim?.owner !== this) throw new Error("Terminal ownership changed.");
      claim.lease ??= { root, release: acquireOperation(root, "Pi ownership recovery") };
      const ownership = claim.lease;
      const policy = this.policyFingerprint();
      const approval = await this.host.context.confirm(
        invalid
          ? "The saved Pi ownership record is invalid. Inspect and stop all Pi terminal processes and tools before clearing it. This does not resume an unverifiable session."
          : "Confirm Pi and its tools stopped. Closure does not prove descendants stopped. Resume this session with the current launch settings and project-resource approval despite this uncertainty?",
        "Return Ownership",
      );
      if (!approval) return false;
      if (
        this.disposed ||
        ownership !== this.terminal ||
        (await this.workspaceRoot()) !== ownership.root ||
        policy !== this.policyFingerprint()
      )
        throw new Error("Terminal ownership origin changed.");
      this.assertTerminalOwnership(marker);
      const client = this.host.client;
      let cleanupUnverified = false;
      const subscription = client?.onEvent((event) => {
        if (event.type === "runtime_warning" && event.warningCode === "cleanup-unverified") cleanupUnverified = true;
      });
      try {
        if (client) await this.host.stop();
      } finally {
        subscription?.dispose();
      }
      if (cleanupUnverified) {
        const inspected = await this.host.context.confirm(
          "Pi cleanup remains unverified. Inspect and stop remaining processes and tools before returning ownership.",
          "I Checked: Return Ownership",
        );
        if (!inspected) return false;
      }
      if (
        this.disposed ||
        root !== (await this.workspaceRoot()) ||
        policy !== this.policyFingerprint() ||
        this.host.client
      )
        throw new Error("Ownership recovery origin changed.");
      if (invalid) {
        await this.clearOwnership(marker);
        this.host.emit({
          type: "runtime_warning",
          message: "Unverifiable ownership was explicitly cleared. Select a saved session before resuming.",
        });
        return false;
      }
      try {
        await this.startOwnedSession(marker, root);
        await this.clearOwnership(marker);
        return true;
      } catch (error) {
        await this.host.stop();
        throw new Error(`Ownership recovery failed. No command was replayed. ${String(error)}`);
      }
    });
  }
  public dispose(): void {
    this.disposed = true;
    const claim = terminalOwners.get(this.host.context.workspaceState);
    if (this.host.managed && claim?.owner === this && this.persistedOwnership && claim.lease) {
      claim.owner = undefined;
      return;
    }
    this.releaseOwnership();
  }
}
