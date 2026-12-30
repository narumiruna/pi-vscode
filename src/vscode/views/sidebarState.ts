import { isSupportedImageMimeType } from "../../attachmentUtils";
import { transcriptImageAssetIdPattern } from "../../imageAssets";
import { safeErrorCategory } from "../../logging";
import type { VisibleThinkingBlock } from "../../piMessages";

export const maxToolActivities = 30;
export const maxToolOutputCharacters = 8_000;
export const maxTranscriptAttachments = 8;
export const maxTranscriptImages = 5;
export const maxTranscriptLabelCharacters = 500;
export const maxTranscriptShortLabelCharacters = 80;

export interface HistorySyncFailureState {
  readonly status: string;
  readonly historyRecoveryAvailable: boolean;
}

export function historySyncFailureState(connected: boolean): HistorySyncFailureState {
  return connected
    ? { status: "History unavailable · Refresh available", historyRecoveryAvailable: true }
    : { status: "Disconnected · Reconnect available", historyRecoveryAvailable: false };
}

/** Primary notices contain only fixed text, never raw runtime diagnostics or paths. */
export function runtimeNoticeSummary(event: { type: string; warningCode?: unknown; error?: unknown }): string {
  if (event.type === "protocol_error")
    return safeErrorCategory(event.error) === "frame-too-large"
      ? "Pi response exceeded the 64 MiB limit. The connection was stopped. Show Output for details."
      : "Pi sent an invalid response. Show Output before taking further action.";
  switch (event.warningCode) {
    case "session-replaced":
      return "The previous session could not be restored. A new session was started; check Sessions for earlier work.";
    case "state-refresh":
      return "The command completed, but state could not refresh. Reconnect to refresh; do not repeat the command.";
    case "deleted-cleanup":
      return "The conversation was deleted, but cleanup or restart failed. Show Output for details.";
    case "cleanup-unverified":
      return "Pi cleanup is unverified. Check for remaining processes before starting conflicting work.";
    case "queue-delivered":
      return "Pi received the queued message but its acknowledgement failed. Check history; do not resend.";
    case "queue-uncertain":
      return "Queued delivery is uncertain. Check history and Restore drafts before resending; nothing is replayed automatically.";
    default:
      return "Pi reported a runtime warning. Show Output before taking further action.";
  }
}

export interface TranscriptContextAttachment {
  readonly type: "context";
  readonly label: string;
  readonly fullLabel: string;
}

export interface TranscriptImageAttachment {
  readonly type: "image";
  readonly assetId: string;
  readonly label: string;
  readonly fullLabel: string;
  readonly mimeType?: string;
  readonly width?: number;
  readonly height?: number;
  readonly availability: "available" | "unavailable";
}

export type TranscriptAttachment = TranscriptContextAttachment | TranscriptImageAttachment;

export interface ToolActivity {
  readonly id: string;
  readonly name: string;
  readonly status: "running" | "success" | "error";
  readonly input: string;
  readonly summary: string;
  readonly output?: string;
}

export interface SidebarMessage {
  readonly id: string;
  readonly role: "user" | "assistant" | "shell" | "tool";
  /** Memory-only tool arguments and results, restored from Pi rather than workspace storage. */
  readonly tool?: ToolActivity;
  readonly content: string;
  /** Memory-only visible provider content, restored from Pi rather than workspace storage. */
  readonly thinking?: readonly VisibleThinkingBlock[];
  readonly attachments?: readonly TranscriptAttachment[];
  /** Legacy v1 field. New records use attachments. */
  readonly contextLabel?: string;
  readonly truncated?: boolean;
}

export function shortTranscriptLabel(label: string): string {
  const normalized = normalizeTranscriptLabel(label);
  if (normalized.length <= maxTranscriptShortLabelCharacters) return normalized;
  return `…${normalized.slice(-(maxTranscriptShortLabelCharacters - 1))}`;
}

export function contextTranscriptAttachment(fullLabel: string): TranscriptContextAttachment | undefined {
  const normalized = boundedTranscriptLabel(fullLabel, maxTranscriptLabelCharacters);
  if (!normalized) return undefined;
  return { type: "context", label: shortTranscriptLabel(normalized), fullLabel: normalized };
}

export function limitSidebarMessages(
  messages: readonly SidebarMessage[],
  maxMessages: number,
  maxCharacters: number,
  deferCharacterBudget = false,
): SidebarMessage[] {
  if (maxMessages <= 0 || maxCharacters <= 0) return [];

  const limited: SidebarMessage[] = [];
  // During a turn the character budget is not enforced: head messages are kept until the
  // turn boundary so streaming does not drop transcript rows mid-answer. The count window
  // and tool cap still apply.
  let remainingCharacters = deferCharacterBudget ? Number.POSITIVE_INFINITY : maxCharacters;
  let toolCount = 0;
  for (const message of messages.slice(-maxMessages).reverse()) {
    if (remainingCharacters <= 0) break;
    if (message.role === "tool" && toolCount++ >= maxToolActivities) continue;
    const content = message.content.slice(-remainingCharacters);
    let truncated = message.truncated || content.length < message.content.length;
    remainingCharacters -= content.length;
    let tool: ToolActivity | undefined;
    if (message.role === "tool" && message.tool) {
      const input = message.tool.input.slice(0, Math.min(maxToolOutputCharacters, remainingCharacters));
      remainingCharacters -= input.length;
      const output =
        message.tool.output === undefined
          ? undefined
          : remainingCharacters > 0
            ? message.tool.output.slice(-Math.min(maxToolOutputCharacters, remainingCharacters))
            : "";
      remainingCharacters -= output?.length ?? 0;
      truncated ||=
        input.length < message.tool.input.length || (output?.length ?? 0) < (message.tool.output?.length ?? 0);
      tool = { ...message.tool, input, ...(output !== undefined ? { output } : {}) };
    }
    const thinking =
      message.role === "assistant"
        ? message.thinking?.map((block) => {
            const text = block.redacted ? "" : block.text.slice(0, remainingCharacters);
            remainingCharacters -= text.length;
            return {
              contentIndex: block.contentIndex,
              text,
              ...(block.redacted ? { redacted: true as const } : {}),
              ...(block.truncated || (!block.redacted && text.length < block.text.length)
                ? { truncated: true as const }
                : {}),
            };
          })
        : undefined;
    limited.unshift({
      ...message,
      content,
      ...(thinking ? { thinking } : {}),
      ...(tool ? { tool } : {}),
      ...(truncated ? { truncated: true } : {}),
    });
  }
  return limited;
}

export function restoreSidebarMessages(value: unknown, maxMessages: number, maxCharacters: number): SidebarMessage[] {
  if (!Array.isArray(value)) return [];
  const messages: SidebarMessage[] = [];
  for (const candidate of value) {
    if (
      !isRecord(candidate) ||
      typeof candidate.id !== "string" ||
      candidate.id.length === 0 ||
      candidate.id.length > 200
    )
      continue;
    if (!["user", "assistant", "shell"].includes(String(candidate.role)) || typeof candidate.content !== "string")
      continue;
    if (candidate.truncated !== undefined && typeof candidate.truncated !== "boolean") continue;
    const attachments = restoreTranscriptAttachments(candidate.attachments);
    const legacyContext =
      !Array.isArray(candidate.attachments) && typeof candidate.contextLabel === "string"
        ? contextTranscriptAttachment(candidate.contextLabel)
        : undefined;
    const restoredAttachments = attachments.length ? attachments : legacyContext ? [legacyContext] : [];
    messages.push({
      id: candidate.id,
      role: candidate.role as SidebarMessage["role"],
      content: candidate.content,
      ...(restoredAttachments.length ? { attachments: restoredAttachments } : {}),
      ...(candidate.truncated ? { truncated: true } : {}),
    });
  }
  return limitSidebarMessages(messages, maxMessages, maxCharacters);
}

export function sidebarMessagesForWebview(
  messages: readonly SidebarMessage[],
  isAssetAvailable: (assetId: string) => boolean,
): SidebarMessage[] {
  return messages.map((message) => ({
    ...message,
    ...(message.attachments
      ? {
          attachments: message.attachments.map((attachment) =>
            attachment.type === "image"
              ? {
                  ...attachment,
                  availability: isAssetAvailable(attachment.assetId)
                    ? ("available" as const)
                    : ("unavailable" as const),
                }
              : attachment,
          ),
        }
      : {}),
  }));
}

export function persistableSidebarMessages(messages: readonly SidebarMessage[]): SidebarMessage[] {
  return messages
    .filter((message) => message.role !== "tool")
    .map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content,
      ...(message.attachments?.length
        ? {
            attachments: message.attachments.map((attachment) =>
              attachment.type === "context"
                ? { type: "context" as const, label: attachment.label, fullLabel: attachment.fullLabel }
                : {
                    type: "image" as const,
                    assetId: attachment.assetId,
                    label: attachment.label,
                    fullLabel: attachment.fullLabel,
                    ...(attachment.mimeType ? { mimeType: attachment.mimeType } : {}),
                    ...(attachment.width ? { width: attachment.width } : {}),
                    ...(attachment.height ? { height: attachment.height } : {}),
                    availability: attachment.availability,
                  },
            ),
          }
        : {}),
      ...(message.truncated ? { truncated: true } : {}),
    }));
}

function restoreTranscriptAttachments(value: unknown): TranscriptAttachment[] {
  if (!Array.isArray(value)) return [];
  const restored: TranscriptAttachment[] = [];
  let imageCount = 0;
  for (const candidate of value.slice(0, maxTranscriptAttachments)) {
    if (
      !isRecord(candidate) ||
      !validLabel(candidate.label, maxTranscriptShortLabelCharacters) ||
      !validLabel(candidate.fullLabel, maxTranscriptLabelCharacters)
    )
      continue;
    if (candidate.type === "context") {
      restored.push({ type: "context", label: candidate.label, fullLabel: candidate.fullLabel });
      continue;
    }
    if (candidate.type !== "image" || imageCount >= maxTranscriptImages || typeof candidate.assetId !== "string")
      continue;
    if (candidate.availability !== "available" && candidate.availability !== "unavailable") continue;
    if (!transcriptImageAssetIdPattern.test(candidate.assetId) && !/^unavailable-[a-f0-9]{64}$/.test(candidate.assetId))
      continue;
    if (
      candidate.mimeType !== undefined &&
      (typeof candidate.mimeType !== "string" || !isSupportedImageMimeType(candidate.mimeType))
    )
      continue;
    if (!optionalDimension(candidate.width) || !optionalDimension(candidate.height)) continue;
    if ((candidate.width === undefined) !== (candidate.height === undefined)) continue;
    restored.push({
      type: "image",
      assetId: candidate.assetId,
      label: candidate.label,
      fullLabel: candidate.fullLabel,
      ...(typeof candidate.mimeType === "string" ? { mimeType: candidate.mimeType.toLowerCase() } : {}),
      ...(typeof candidate.width === "number" ? { width: candidate.width, height: candidate.height as number } : {}),
      // Payloads are intentionally not persisted, so restored images begin unavailable.
      availability: "unavailable",
    });
    imageCount += 1;
  }
  return restored;
}

function normalizeTranscriptLabel(label: string): string {
  return label.replace(/[\r\n\t]+/g, " ").trim();
}

function boundedTranscriptLabel(label: string, maxCharacters: number): string {
  const normalized = normalizeTranscriptLabel(label);
  if (normalized.length <= maxCharacters) return normalized;
  const prefixLength = Math.floor((maxCharacters - 1) / 2);
  return `${normalized.slice(0, prefixLength)}…${normalized.slice(-(maxCharacters - prefixLength - 1))}`;
}

function validLabel(value: unknown, maxCharacters: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= maxCharacters && !/[\r\n\t]/.test(value);
}

function optionalDimension(value: unknown): boolean {
  return value === undefined || (Number.isInteger(value) && Number(value) > 0 && Number(value) <= 100_000);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
