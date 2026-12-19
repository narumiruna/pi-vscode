import type { PiInvocationOptions } from "../../piLaunch";
import type { Bridge, BridgeOperations } from "../bridge";
import type { createPiRpcClient } from "../rpc";

export interface Disposable {
  dispose(): void;
}

export interface RuntimeEmitter<T> extends Disposable {
  readonly event: (listener: (value: T) => void) => Disposable;
  fire(value: T): void;
}

interface Location {
  readonly scheme: string;
  readonly path: string;
  readonly identity: string;
}

export interface Annotations extends Disposable {
  annotate(
    params: Record<string, unknown>,
    origin: { cwd: string; root: string; assertCurrent: () => void },
  ): Promise<{ count: number; visible: boolean }>;
  clear(): void;
}

export const sessionPathKey = "pi.rpc.sessionPath.v1";
export const externalOwnershipKey = "pi.control.externalOwnership.v1";
type StorageKey = typeof sessionPathKey | typeof externalOwnershipKey;

/** The resource is an opaque handle. Only the host resolves its identity, folder and scoped settings. */
export interface ControlPlatform<Resource> {
  readonly extensionRoot: string;
  readonly workspaceState: {
    get<T>(key: StorageKey): T | undefined;
    update(key: StorageKey, value: unknown): PromiseLike<void>;
  };
  isTrusted(): boolean;
  describe(resource: Resource): Location;
  /** With no resource return the first folder. Never substitute it for an absent binding. */
  workspace(resource?: Resource): Location | undefined;
  settings(resource?: Resource): PiInvocationOptions;
  projectResourcesApproved(): boolean;
  confirm(message: string, action: string): Promise<boolean>;
  openTerminal(launch: {
    cwd: string;
    command: string;
    args: string[];
    env: Record<string, string | null | undefined>;
  }): void;
}

export interface RuntimeHost<Resource> extends ControlPlatform<Resource> {
  activeResource(): Resource | undefined;
  resolveLaunch(resource?: Resource): PiInvocationOptions;
  readonly createClient: typeof createPiRpcClient;
  createEmitter<T>(): RuntimeEmitter<T>;
  createAnnotations(): Annotations;
  createBridge(annotations: NonNullable<BridgeOperations["annotations"]>): Bridge;
  publishBridgeEnvironment(environment: NodeJS.ProcessEnv): void;
  clearBridgeEnvironment(): void;
  deleteSessionFile(sessionFile: string, useTrash: boolean): PromiseLike<void>;
}
