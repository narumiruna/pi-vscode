import type * as vscode from "vscode";
import { invokePi } from "../../piClient";
import { readPiInvocationOptions } from "../settings";

const activeControllers = new Set<AbortController>();

export async function invokePiWithCancellation(
  prompt: string,
  cancellationToken: vscode.CancellationToken,
  resource?: vscode.Uri,
): Promise<string> {
  const controller = new AbortController();
  activeControllers.add(controller);
  if (cancellationToken.isCancellationRequested) {
    controller.abort();
  }
  const cancellation = cancellationToken.onCancellationRequested(() => controller.abort());
  try {
    return await invokePi(prompt, readPiInvocationOptions(resource), controller.signal);
  } finally {
    cancellation.dispose();
    activeControllers.delete(controller);
  }
}

export function abortAllPiInvocations(): void {
  for (const controller of activeControllers) {
    controller.abort();
  }
  activeControllers.clear();
}
