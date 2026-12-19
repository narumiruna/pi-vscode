export {
  maxBridgeLineBytes,
  parseVscodeBridgeRequest,
  serializeVscodeBridgeEvent,
  type VscodeBridgeEvent,
  VscodeBridgeLineDecoder,
  type VscodeBridgeRequest,
  vscodeAnnotationTokenEnvironmentKey,
  vscodeBridgeExtensionEnvironmentKey,
  vscodeBridgePortEnvironmentKey,
  vscodeBridgeTokenEnvironmentKey,
} from "./protocol";
export { type Bridge, type BridgeOperations, createBridge } from "./server";
