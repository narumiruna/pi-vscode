import type { OperationId } from "../../logging";

export class SessionTrashUnavailableError extends Error {
  public constructor(
    public readonly sessionFile: string,
    options?: ErrorOptions,
    public readonly operationId: OperationId = "op-0",
  ) {
    super("This file provider cannot move the conversation to Trash.", options);
    this.name = "SessionTrashUnavailableError";
  }
}

export function isTrashUnavailableError(error: unknown): boolean {
  const code = isRecord(error) && typeof error.code === "string" ? error.code.toLowerCase() : "";
  const message = (
    isRecord(error) && typeof error.message === "string"
      ? error.message
      : error instanceof Error
        ? error.message
        : String(error)
  ).toLowerCase();
  return (
    code === "notsupported" ||
    code === "not_supported" ||
    /trash.{0,80}(?:unavailable|unsupported|not supported|not implemented)/.test(message) ||
    /(?:provider|filesystem).{0,40}(?:does not support|unsupported).{0,40}trash/.test(message)
  );
}

export type DeleteConversationOutcome =
  | { readonly status: "deleted"; readonly permanently: boolean }
  | { readonly status: "kept" }
  | { readonly status: "failed"; readonly error: unknown; readonly permanently: boolean };

export async function deleteConversationWithTrashFallback(actions: {
  readonly moveToTrash: () => Promise<void>;
  readonly confirmPermanent: (error: SessionTrashUnavailableError) => Promise<boolean>;
  readonly deletePermanently: (error: SessionTrashUnavailableError) => Promise<void>;
}): Promise<DeleteConversationOutcome> {
  let trashUnavailable: SessionTrashUnavailableError;
  try {
    await actions.moveToTrash();
    return { status: "deleted", permanently: false };
  } catch (error) {
    if (!(error instanceof SessionTrashUnavailableError)) return { status: "failed", error, permanently: false };
    trashUnavailable = error;
  }
  if (!(await actions.confirmPermanent(trashUnavailable))) return { status: "kept" };
  try {
    await actions.deletePermanently(trashUnavailable);
    return { status: "deleted", permanently: true };
  } catch (error) {
    return { status: "failed", error, permanently: true };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
