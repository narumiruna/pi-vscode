export type PiRpcEvent = Record<string, unknown> & { readonly type: string };

export interface PiRpcQueue {
  readonly steering: readonly string[];
  readonly followUp: readonly string[];
}
export function parseRpcQueue(value: unknown): PiRpcQueue {
  if (!isRecord(value) || !Array.isArray(value.steering) || !Array.isArray(value.followUp))
    throw new Error("Invalid Pi queue state.");
  const messages = [...value.steering, ...value.followUp];
  if (
    messages.length > 10 ||
    messages.some((message) => typeof message !== "string") ||
    messages.reduce((sum, message) => sum + message.length, 0) > 50_000
  )
    throw new Error("Pi queue exceeds 10 messages / 50,000 characters.");
  return { steering: [...value.steering], followUp: [...value.followUp] };
}

export interface PiRpcImage {
  readonly type: "image";
  readonly data: string;
  readonly mimeType: string;
}

export interface PiRpcResponse {
  readonly id?: string;
  readonly type: "response";
  readonly command: string;
  readonly success: boolean;
  readonly data?: unknown;
  readonly error?: string;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
