import { PiRpcClient as Client, type PiRpcClientOptions, type PiRpcDiagnostics } from "./client";

export { buildRpcArguments, type PiRpcClientOptions, type PiRpcDiagnostics } from "./client";
export {
  controlCommand,
  controlResultPrefix,
  type PiSessionTree,
  type PiTreeEntry,
  packagedCommands,
  parseSessionTree,
  validId,
  verifyPackagedCommands,
} from "./control";
export { maxRpcJsonLineBytes, RpcFrameTooLargeError, StrictJsonLineDecoder } from "./framing";
export { type PiRpcEvent, type PiRpcImage, type PiRpcQueue, parseRpcQueue } from "./protocol";

/** Consumers depend on operations, not the concrete child process or pending requests. */
export type PiRpcClient = Pick<Client, keyof Client>;

export function createPiRpcClient(options: PiRpcClientOptions, diagnostics?: PiRpcDiagnostics): PiRpcClient {
  return new Client(options, diagnostics);
}
