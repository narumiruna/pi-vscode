import { randomBytes, timingSafeEqual } from "node:crypto";
import net, { type Socket } from "node:net";
import path from "node:path";
import {
  maxBridgeLineBytes,
  parseVscodeBridgeRequest,
  serializeVscodeBridgeEvent,
  VscodeBridgeLineDecoder,
  type VscodeBridgeRequest,
  vscodeBridgePortEnvironmentKey,
  vscodeBridgeTokenEnvironmentKey,
} from "./protocol";

const bridgeHost = "127.0.0.1";

export interface Bridge {
  start(): Promise<NodeJS.ProcessEnv>;
  broadcast(event: string, data: unknown): number;
  dispose(): void;
}

interface BridgeLocation {
  readonly path: string;
  readonly line: number;
  readonly column: number;
}

export interface BridgeOperations {
  editorContext(): Record<string, unknown>;
  openFile(location: BridgeLocation, preserveFocus: boolean): Promise<Record<string, unknown>>;
  codeContext(location: BridgeLocation, operation: unknown): Promise<unknown>;
  notify(message: string, level: "error" | "warning" | "information"): void;
  /** The runtime must independently verify the annotation credential and current origin. */
  readonly annotations?: (
    method: "annotationOrigin" | "annotate",
    params: Record<string, unknown>,
    isCancelled: () => boolean,
  ) => Promise<unknown>;
}

export function createBridge(operations: BridgeOperations): Bridge {
  return new BridgeServer(operations);
}

class BridgeServer implements Bridge {
  private readonly token = randomBytes(32).toString("hex");
  private readonly sockets = new Set<Socket>();
  private readonly subscribers = new Set<Socket>();
  private server: net.Server | undefined;
  private startPromise: Promise<NodeJS.ProcessEnv> | undefined;
  private environment: NodeJS.ProcessEnv | undefined;
  private disposed = false;

  public constructor(private readonly operations: BridgeOperations) {}

  public start(): Promise<NodeJS.ProcessEnv> {
    if (this.disposed) {
      return Promise.reject(new Error("The VS Code bridge has been disposed."));
    }
    if (this.environment) {
      return Promise.resolve({ ...this.environment });
    }
    if (this.startPromise) {
      return this.startPromise;
    }
    this.startPromise = this.listen();
    return this.startPromise;
  }

  public broadcast(event: string, data: unknown): number {
    const line = serializeVscodeBridgeEvent(event, data);
    let delivered = 0;
    for (const socket of this.subscribers) {
      if (!socket.destroyed && socket.writable) {
        socket.write(line);
        delivered += 1;
      }
    }
    return delivered;
  }

  public dispose(): void {
    this.disposed = true;
    // A pending listen closes its own server when it receives the port.
    if (this.environment) this.server?.close();
    this.environment = undefined;
    for (const socket of this.sockets) {
      socket.destroy();
    }
    this.sockets.clear();
    this.subscribers.clear();
    this.server = undefined;
  }

  private async listen(): Promise<NodeJS.ProcessEnv> {
    const server = net.createServer((socket) => this.accept(socket));
    this.server = server;
    server.on("error", () => {});
    try {
      await new Promise<void>((resolve, reject) => {
        const onError = (error: Error) => reject(error);
        server.once("error", onError);
        server.listen({ host: bridgeHost, port: 0, exclusive: true }, () => {
          server.off("error", onError);
          resolve();
        });
      });
      if (this.disposed) throw new Error("The VS Code bridge has been disposed.");
      const address = server.address();
      if (!address || typeof address === "string") {
        throw new Error("VS Code bridge did not receive a TCP port.");
      }
      this.environment = {
        [vscodeBridgePortEnvironmentKey]: String(address.port),
        [vscodeBridgeTokenEnvironmentKey]: this.token,
      };
      return { ...this.environment };
    } catch (error) {
      server.close();
      if (this.server === server) {
        this.server = undefined;
      }
      this.startPromise = undefined;
      throw error;
    }
  }

  private accept(socket: Socket): void {
    this.sockets.add(socket);
    socket.setTimeout(10_000);
    let received = false;
    let framingFailed = false;
    const decoder = new VscodeBridgeLineDecoder((line) => {
      if (received) {
        socket.destroy(new Error("VS Code bridge accepts one request per connection."));
        return;
      }
      received = true;
      // Keep reading so an ordinary client disconnect/AbortSignal remains observable during validation.
      void this.handleLine(socket, line);
    });

    socket.on("data", (chunk: Buffer) => {
      if (framingFailed) return;
      try {
        decoder.push(chunk);
      } catch (error) {
        framingFailed = true;
        socket.destroy(error instanceof Error ? error : new Error(formatError(error)));
      }
    });
    socket.on("end", () => {
      if (!received && !framingFailed) {
        try {
          decoder.end();
        } catch (error) {
          framingFailed = true;
          socket.destroy(error instanceof Error ? error : new Error(formatError(error)));
        }
      }
    });
    socket.on("timeout", () => socket.destroy());
    socket.on("error", () => {});
    socket.on("close", () => {
      this.sockets.delete(socket);
      this.subscribers.delete(socket);
    });
  }

  private async handleLine(socket: Socket, line: string): Promise<void> {
    let request: VscodeBridgeRequest | undefined;
    try {
      request = parseVscodeBridgeRequest(line);
      if (!tokensMatch(request.token, this.token)) {
        throw new Error("VS Code bridge authentication failed.");
      }
      if (request.method === "subscribe") {
        socket.setTimeout(0);
        this.subscribers.add(socket);
        this.writeResponse(socket, { id: request.id, ok: true, result: { connected: true } }, false);
        socket.write(serializeVscodeBridgeEvent("bridge.connected", { connected: true }));
        return;
      }
      const result = await this.dispatch(
        request.method,
        request.params,
        () => socket.destroyed || socket.readableEnded || !socket.writable,
      );
      this.writeResponse(socket, { id: request.id, ok: true, result });
    } catch (error) {
      this.writeResponse(socket, {
        id: request?.id ?? "unknown",
        ok: false,
        error: formatError(error),
      });
    }
  }

  private async dispatch(
    method: string,
    params: Record<string, unknown>,
    isCancelled: () => boolean,
  ): Promise<unknown> {
    if ((method === "annotationOrigin" || method === "annotate") && this.operations.annotations) {
      return this.operations.annotations(method, params, isCancelled);
    }
    if (method === "context") {
      return this.operations.editorContext();
    }
    if (method === "open") {
      return this.operations.openFile(
        {
          path: absolutePath(params.path, "open"),
          line: optionalPositiveInteger(params.line) ?? 1,
          column: optionalPositiveInteger(params.column) ?? 1,
        },
        params.preserveFocus === true,
      );
    }
    if (method === "codeContext") {
      const target = absolutePath(params.path, "semantic");
      for (const value of [params.line, params.column]) {
        if (value !== undefined && (!Number.isSafeInteger(value) || Number(value) < 1)) {
          throw new Error("Semantic positions must be positive integers.");
        }
      }
      return this.operations.codeContext(
        { path: target, line: Number(params.line ?? 1), column: Number(params.column ?? 1) },
        params.operation,
      );
    }
    if (method === "notify") {
      const message = requiredString(params.message, "message").slice(0, 4_000);
      const level = params.level;
      this.operations.notify(message, level === "error" || level === "warning" ? level : "information");
      return { shown: true };
    }
    throw new Error(`Unsupported VS Code bridge method: ${method}`);
  }

  private writeResponse(socket: Socket, response: Record<string, unknown>, close = true): void {
    if (socket.destroyed) {
      return;
    }
    let line = `${JSON.stringify(response)}\n`;
    if (Buffer.byteLength(line, "utf8") > maxBridgeLineBytes) {
      line = `${JSON.stringify({ id: response.id, ok: false, error: "VS Code bridge response exceeded 1 MiB." })}\n`;
    }
    if (close) {
      socket.end(line);
    } else {
      socket.write(line);
    }
  }
}

function absolutePath(value: unknown, kind: "open" | "semantic"): string {
  const target = requiredString(value, "path");
  if (!path.isAbsolute(target)) throw new Error(`VS Code bridge ${kind} path must be absolute.`);
  return target;
}

function requiredString(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`VS Code bridge ${name} must be a non-empty string.`);
  }
  return value;
}

function optionalPositiveInteger(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined;
}

function tokensMatch(actual: string, expected: string): boolean {
  const actualBytes = Buffer.from(actual);
  const expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
