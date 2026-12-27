import path from "node:path";
import * as vscode from "vscode";
import { isSupportedImageMimeType } from "../../attachmentUtils";
import { type FileCompletionMessage, isFileCompletionMessage } from "../../composerFileToken";
import { formatBashExecutionText, maxShellCommandCharacters, parseBashResultView } from "../../directShell";
import { type ImageAssetCache, unavailableImageAssetId } from "../../imageAssets";
import { userMessageTitle } from "../../pi/sessions";
import { piMessageContentText, piMessageThinking } from "../../piMessages";
import { extractReplacement, parseAgentPrompt } from "../../prompts";
import type { ConversationHistoryWindow } from "./conversationHistory";
import { isSessionDraftMessage, type SessionDraftMessage } from "./sessionDraftController";
import {
  contextTranscriptAttachment,
  limitSidebarMessages,
  maxToolActivities,
  maxToolOutputCharacters,
  maxTranscriptAttachments,
  maxTranscriptImages,
  restoreSidebarMessages,
  type SidebarMessage,
  shortTranscriptLabel,
  sidebarMessagesForWebview,
  type ToolActivity,
  type TranscriptAttachment,
  type TranscriptImageAttachment,
} from "./sidebarState";

export type WebviewMessage =
  | SessionDraftMessage
  | FileCompletionMessage
  | {
      readonly type:
        | "ready"
        | "cancel"
        | "reconnect"
        | "refreshHistory"
        | "refreshTranscript"
        | "refreshSessions"
        | "retry"
        | "newSession"
        | "deleteSession"
        | "showOutput"
        | "pickContext"
        | "pickModel"
        | "pickComposerSettings"
        | "attachSelection"
        | "attachFile"
        | "attachCurrentFile"
        | "attachDiagnostics"
        | "attachImage"
        | "attachTerminal"
        | "clearAttachments"
        | "compact"
        | "nameSession"
        | "resumeSession"
        | "exportSession"
        | "openTerminal"
        | "openSourceControl"
        | "pickCommand"
        | "inspectContext"
        | "clearQueue"
        | "inspectQueue";
    }
  | { readonly type: "historyWindow"; readonly direction: "earlier" | "latest"; readonly generation: number }
  | { readonly type: "switchRecentSession"; readonly id: string }
  | {
      readonly type: "send" | "sendNewSession";
      readonly text: string;
      readonly revision: number;
      readonly editorRequestId?: string;
    }
  | { readonly type: "cancelEditorRequest"; readonly id: string }
  | {
      readonly type: "queueInstruction";
      readonly text: string;
      readonly revision: number;
      readonly kind: "steer" | "followUp";
    }
  | { readonly type: "recoverQueue"; readonly revision: number }
  | { readonly type: "restoreQueueAttachments"; readonly id: string }
  | {
      readonly type: "showMoreActions";
      readonly text: string;
      readonly revision: number;
      readonly codeWrapping?: boolean;
    }
  | { readonly type: "pasteImage"; readonly data: string; readonly mimeType: string; readonly fileName?: string }
  | { readonly type: "copyText"; readonly requestId: number; readonly text: string }
  | { readonly type: "setModel"; readonly provider: string; readonly modelId: string }
  | { readonly type: "setThinking"; readonly level: string }
  | { readonly type: "imageAssetEvicted" | "imageAssetRejected"; readonly id: string }
  | {
      readonly type:
        | "reviewChange"
        | "openChange"
        | "revertChange"
        | "cancelBackground"
        | "resumeBackground"
        | "openWorktree"
        | "cleanupWorktree"
        | "removeAttachment"
        | "reviewBackground"
        | "applyBackground";
      readonly id: string;
    }
  | { readonly type: "proposalAction"; readonly id: string; readonly action: "preview" | "apply" | "reject" | "select" }
  | { readonly type: "runBackground"; readonly text: string; readonly isolated: boolean; readonly revision: number };

export function isWebviewMessage(value: unknown, maxImageBytes: number): value is WebviewMessage {
  if (!isRecord(value) || typeof value.type !== "string") return false;
  if (value.type.startsWith("fileCompletion")) return isFileCompletionMessage(value);
  if (value.type.startsWith("draft")) return isSessionDraftMessage(value);
  if (value.type === "historyWindow")
    return ["earlier", "latest"].includes(String(value.direction)) && isComposerRevision(value.generation);
  if (value.type === "sendNewSession")
    return typeof value.text === "string" && isComposerRevision(value.revision) && value.editorRequestId === undefined;
  if (value.type === "send")
    return (
      typeof value.text === "string" &&
      isComposerRevision(value.revision) &&
      (value.editorRequestId === undefined ||
        (typeof value.editorRequestId === "string" && /^[a-f0-9-]{36}$/.test(value.editorRequestId)))
    );
  if (value.type === "cancelEditorRequest") return typeof value.id === "string" && /^[a-f0-9-]{36}$/.test(value.id);
  if (value.type === "switchRecentSession") return typeof value.id === "string" && /^[a-f0-9]{24}$/.test(value.id);
  if (value.type === "queueInstruction")
    return (
      typeof value.text === "string" &&
      value.text.length <= 50_000 &&
      isComposerRevision(value.revision) &&
      ["steer", "followUp"].includes(String(value.kind))
    );
  if (value.type === "recoverQueue") return isComposerRevision(value.revision);
  if (value.type === "restoreQueueAttachments")
    return (
      typeof value.id === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value.id)
    );
  if (value.type === "showMoreActions") {
    return (
      typeof value.text === "string" &&
      isComposerRevision(value.revision) &&
      (value.codeWrapping === undefined || typeof value.codeWrapping === "boolean")
    );
  }
  if (value.type === "copyText")
    return typeof value.text === "string" && value.text.length <= 8_000 && isComposerRevision(value.requestId);
  if (value.type === "pasteImage") {
    return (
      typeof value.data === "string" &&
      value.data.length <= Math.ceil(maxImageBytes / 3) * 4 + 4 &&
      typeof value.mimeType === "string" &&
      value.mimeType.length <= 100 &&
      (value.fileName === undefined || (typeof value.fileName === "string" && value.fileName.length <= 500))
    );
  }
  if (value.type === "setModel") return typeof value.provider === "string" && typeof value.modelId === "string";
  if (value.type === "setThinking") return typeof value.level === "string";
  if (value.type === "imageAssetEvicted" || value.type === "imageAssetRejected")
    return typeof value.id === "string" && /^sha256-[a-f0-9]{64}$/.test(value.id);
  if (value.type === "runBackground") {
    return typeof value.text === "string" && typeof value.isolated === "boolean" && isComposerRevision(value.revision);
  }
  if (value.type === "proposalAction") {
    return typeof value.id === "string" && ["preview", "apply", "reject", "select"].includes(String(value.action));
  }
  if (
    [
      "reviewChange",
      "openChange",
      "revertChange",
      "cancelBackground",
      "resumeBackground",
      "openWorktree",
      "cleanupWorktree",
      "removeAttachment",
      "reviewBackground",
      "applyBackground",
    ].includes(value.type)
  ) {
    return typeof value.id === "string";
  }
  return [
    "ready",
    "cancel",
    "reconnect",
    "refreshHistory",
    "refreshTranscript",
    "refreshSessions",
    "retry",
    "newSession",
    "deleteSession",
    "showOutput",
    "pickContext",
    "pickModel",
    "pickComposerSettings",
    "attachSelection",
    "attachFile",
    "attachCurrentFile",
    "attachDiagnostics",
    "attachImage",
    "attachTerminal",
    "clearAttachments",
    "compact",
    "nameSession",
    "resumeSession",
    "exportSession",
    "openTerminal",
    "openSourceControl",
    "pickCommand",
    "inspectContext",
    "clearQueue",
    "inspectQueue",
  ].includes(value.type);
}

export function shouldPostActionErrorNotice(
  action: WebviewMessage["type"],
  initialRevision: number,
  currentRevision: number,
): boolean {
  return action === "queueInstruction" || initialRevision === currentRevision;
}

export function restoreMessages(value: unknown, maxMessages: number, maxCharacters: number): SidebarMessage[] {
  return restoreSidebarMessages(value, maxMessages, maxCharacters);
}

export interface ConvertPiMessagesOptions {
  readonly imageAssets: ImageAssetCache;
  readonly knownMessages?: readonly SidebarMessage[];
  readonly maxMessages?: number;
  readonly maxCharacters?: number;
  readonly historyBefore?: number;
  readonly textHistory?: TextHistoryIndex;
  readonly onHistoryWindow?: (window: ConversationHistoryWindow, firstUserTitle: string | undefined) => void;
}

export interface TextHistoryIndex {
  readonly values: readonly unknown[];
  readonly visibleBefore: Uint16Array;
  readonly assistantOccurrences: Uint16Array;
  readonly firstUserTitle?: string;
}

/** Index only a bounded, text-only RPC snapshot. Do not retain it with cached pages. */
export function indexTextHistory(values: readonly unknown[]): TextHistoryIndex | undefined {
  if (values.length > 2_000) return undefined;
  const visibleBefore = new Uint16Array(values.length + 1);
  const assistantOccurrences = new Uint16Array(values.length);
  const precedingAssistants = new Map<number, number>();
  let firstUserTitle: string | undefined;
  let remaining = 250_000;
  for (const [index, value] of values.entries()) {
    if (!isRecord(value)) return undefined;
    const role = value.role;
    if (role !== "user" && role !== "assistant") return undefined;
    const content = value.content;
    let length = 0;
    if (typeof content === "string") length = content.length;
    else if (Array.isArray(content) && content.length <= 32) {
      for (const part of content) {
        if (!isRecord(part) || part.type !== "text" || typeof part.text !== "string") return undefined;
        length += part.text.length;
      }
    } else return undefined;
    remaining -= length;
    if (remaining < 0) return undefined;
    firstUserTitle ??= userMessageTitle(value);
    // hasMessageText requires nonempty text in at least one part, not a joined separator.
    visibleBefore[index + 1] = visibleBefore[index] + (length > 0 ? 1 : 0);
    if (length > 0 && role === "assistant") {
      const timestamp = historyAssistantTimestamp(value, index);
      const occurrence = precedingAssistants.get(timestamp) ?? 0;
      assistantOccurrences[index] = occurrence;
      precedingAssistants.set(timestamp, occurrence + 1);
    }
  }
  return { values, visibleBefore, assistantOccurrences, firstUserTitle };
}

export function convertPiMessages(values: readonly unknown[], options: ConvertPiMessagesOptions): SidebarMessage[] {
  const requestedLimit = options.maxMessages ?? values.length + maxToolActivities;
  const messageLimit = Number.isSafeInteger(requestedLimit) ? Math.max(0, requestedLimit) : values.length;
  const retainedCount = Math.min(values.length, messageLimit);
  const retainedEntries: Array<{ readonly index: number; readonly value: Record<string, unknown> }> = [];
  const end =
    options.historyBefore === undefined ? values.length : Math.min(values.length, Math.max(0, options.historyBefore));
  const textHistory = options.textHistory?.values === values && Number.isInteger(end) ? options.textHistory : undefined;
  const textCounts = textHistory?.visibleBefore;
  for (let index = end - 1; index >= 0 && retainedEntries.length < retainedCount; index -= 1) {
    if (textCounts && textCounts[index + 1] === textCounts[index]) continue;
    const value = values[index];
    if ((textCounts && isRecord(value)) || (!textCounts && isVisibleHistoryMessage(value)))
      retainedEntries.push({ index, value });
  }
  retainedEntries.reverse();

  const imageAttachmentsByIndex = new Map<number, TranscriptImageAttachment[]>();
  const imageWorkBudget = { remainingBytes: options.imageAssets.maxTotalBytes };
  for (let entryIndex = retainedEntries.length - 1; entryIndex >= 0; entryIndex -= 1) {
    const { index, value } = retainedEntries[entryIndex]!;
    if (value.role === "user") {
      imageAttachmentsByIndex.set(
        index,
        extractMessageImages(value.content, index, options.imageAssets, imageWorkBudget),
      );
    }
  }

  let messages: SidebarMessage[] = [];
  const assistantOccurrences = new Map<number, number>();
  const firstRetainedIndex = retainedEntries[0]?.index ?? 0;
  if (!textHistory) {
    // Seed only retained timestamps, so duplicate timestamps keep their identity across windows.
    for (const { index, value } of retainedEntries) {
      if (value.role === "assistant") assistantOccurrences.set(historyAssistantTimestamp(value, index), 0);
    }
    for (let index = 0; index < firstRetainedIndex; index += 1) {
      const value = values[index];
      if (!isRecord(value) || value.role !== "assistant") continue;
      const timestamp = historyAssistantTimestamp(value, index);
      if (assistantOccurrences.has(timestamp) && (hasMessageText(value.content) || hasMessageThinking(value.content)))
        assistantOccurrences.set(timestamp, (assistantOccurrences.get(timestamp) ?? 0) + 1);
    }
  }
  // Correlate only calls from the selected source window. Results outside the window
  // cannot populate an earlier window or resurrect an omitted tool payload.
  const retainedCalls = retainedEntries
    .flatMap(({ index, value }) =>
      value.role === "assistant" ? historyToolCalls(value.content).map((call) => ({ call, index })) : [],
    )
    .slice(-maxToolActivities);
  const retainedCallIndices = new Map(retainedCalls.map(({ call, index }) => [call.id, index]));
  const results = new Map<string, Record<string, unknown>>();
  for (let index = firstRetainedIndex; !textHistory && index < end; index += 1) {
    const value = values[index];
    if (
      isRecord(value) &&
      value.role === "toolResult" &&
      typeof value.toolCallId === "string" &&
      retainedCallIndices.has(value.toolCallId) &&
      index > (retainedCallIndices.get(value.toolCallId) ?? end)
    )
      results.set(value.toolCallId, value);
  }
  const sourceIndices = new Map<string, number>();
  for (const { index, value } of retainedEntries) {
    if (value.role === "bashExecution") {
      messages.push({
        id: `pi-shell-${String(value.timestamp ?? index)}-${index}`,
        role: "shell",
        ...(parseBashResultView(value).truncated ? { truncated: true } : {}),
        content: formatBashExecutionText(
          String(value.command).slice(0, maxShellCommandCharacters),
          value.excludeFromContext === true,
          parseBashResultView(value),
        ),
      });
      sourceIndices.set(messages[messages.length - 1]!.id, index);
      messages = limitHistoryMessages(messages, sourceIndices, messageLimit, options.maxCharacters ?? 250_000);
      continue;
    }
    const text = piMessageContentText(value.content);
    if (value.role === "user") {
      const imageAttachments = imageAttachmentsByIndex.get(index) ?? [];
      if (!text && imageAttachments.length === 0) continue;
      const parsed = parseAgentPrompt(text, maxTranscriptAttachments - imageAttachments.length);
      const attachments: TranscriptAttachment[] = [
        ...parsed.contextLabels.flatMap((label) => contextTranscriptAttachment(label) ?? []),
        ...imageAttachments,
      ];
      messages.push({
        id: `pi-user-${String(value.timestamp ?? index)}-${index}`,
        role: "user",
        content: parsed.request,
        ...(attachments.length ? { attachments } : {}),
      });
    } else {
      const thinking = piMessageThinking(value.content);
      if (text || thinking.length) {
        const replacement = extractReplacement(text);
        const timestamp = historyAssistantTimestamp(value, index);
        const occurrence = textHistory?.assistantOccurrences[index] ?? assistantOccurrences.get(timestamp) ?? 0;
        if (!textHistory) assistantOccurrences.set(timestamp, occurrence + 1);
        messages.push({
          id: `pi-assistant-${timestamp}-${occurrence}`,
          role: "assistant",
          content: replacement === undefined ? text : `Prepared an edit proposal.\n\n\`\`\`\n${replacement}\n\`\`\``,
          ...(thinking.length ? { thinking } : {}),
        });
        sourceIndices.set(messages[messages.length - 1]!.id, index);
      }
      for (const call of historyToolCalls(value.content)) {
        if (!retainedCallIndices.has(call.id)) continue;
        const result = results.get(call.id);
        const tool: ToolActivity = {
          id: call.id,
          name: call.name,
          status: result ? (result.isError === true ? "error" : "success") : "running",
          input: boundToolText(safeJson(call.arguments, Number.MAX_SAFE_INTEGER), maxToolOutputCharacters),
          summary: toolOperationSummary(call.name, call.arguments),
          ...(result ? { output: extractToolText(result, maxToolOutputCharacters, call.name) } : {}),
        };
        const message: SidebarMessage = { id: `tool-${call.id}`, role: "tool", content: "", tool };
        const existing = messages.findIndex((candidate) => candidate.id === message.id);
        if (existing >= 0) messages[existing] = message;
        else messages.push(message);
        if (!sourceIndices.has(message.id)) sourceIndices.set(message.id, index);
      }
    }
    if (value.role === "user") sourceIndices.set(messages[messages.length - 1]!.id, index);
    messages = limitHistoryMessages(messages, sourceIndices, messageLimit, options.maxCharacters ?? 250_000);
  }
  if (options.onHistoryWindow) {
    // The first user message can be outside every retained page. Reuse the full-snapshot counting pass.
    let firstUserTitle = textHistory?.firstUserTitle;
    const start = messages.length ? sourceIndices.get(messages[0]!.id)! : end;
    let total = textCounts?.[values.length] ?? 0;
    let omittedBefore = 0;
    let omittedAfter = 0;
    if (textCounts) {
      omittedBefore = textCounts[start];
      omittedAfter = total - textCounts[end];
    } else {
      for (let index = 0; index < values.length; index += 1) {
        const value = values[index];
        firstUserTitle ??= userMessageTitle(value);
        const count = historyMessageCount(value);
        total += count;
        if (index < start) omittedBefore += count;
        if (index >= end) omittedAfter += count;
      }
    }
    const window: ConversationHistoryWindow = {
      mode: options.historyBefore === undefined ? "latest" : "earlier",
      start,
      end,
      total,
      omittedBefore,
      omittedAfter,
      truncated:
        messages.some((message) => message.truncated || message.thinking?.some((block) => block.truncated)) ||
        messages.length <
          (textCounts
            ? retainedEntries.length
            : retainedEntries.reduce((count, { value }) => count + historyMessageCount(value), 0)),
    };
    options.onHistoryWindow(window, firstUserTitle);
  }
  const availableMessages = sidebarMessagesForWebview(messages, (id) => options.imageAssets.has(id));
  return mergeKnownImageLabels(availableMessages, options.knownMessages ?? []);
}

function historyAssistantTimestamp(value: Record<string, unknown>, index: number): number {
  const timestamp = value.timestamp;
  return typeof timestamp === "number" && Number.isSafeInteger(timestamp) ? timestamp : index;
}

function limitHistoryMessages(
  messages: readonly SidebarMessage[],
  sourceIndices: ReadonlyMap<string, number>,
  maxMessages: number,
  maxCharacters: number,
): SidebarMessage[] {
  const limited = limitSidebarMessages(messages, maxMessages, maxCharacters);
  const first = limited[0];
  if (!first) return limited;
  const source = sourceIndices.get(first.id);
  const group = messages.filter((message) => sourceIndices.get(message.id) === source);
  const retained = new Map(limited.map((message) => [message.id, message]));
  const characters = (message: SidebarMessage) =>
    message.content.length +
    (message.thinking?.reduce((count, block) => count + block.text.length, 0) ?? 0) +
    (message.tool?.input.length ?? 0) +
    (message.tool?.output?.length ?? 0);
  const splitSource = group.some((message) => {
    const bounded = retained.get(message.id);
    return !bounded || (group.length > 1 && characters(bounded) < characters(message));
  });
  if (!splitSource) return limited;

  // The exclusive source cursor cannot recover an omitted row from a retained source.
  // Move the whole boundary source to Earlier instead of keeping only its last tools.
  const later = limited.filter((message) => sourceIndices.get(message.id) !== source);
  if (later.length) return later;

  // One source can exceed a window by itself. Keep its answer before tool details,
  // then restore chronological order. The existing truncation notice covers omitted details.
  const prioritized = limitSidebarMessages(
    [
      ...group.filter((message) => message.role !== "assistant"),
      ...group.filter((message) => message.role === "assistant"),
    ],
    maxMessages,
    maxCharacters,
  );
  const byId = new Map(prioritized.map((message) => [message.id, message]));
  return group.flatMap((message) => byId.get(message.id) ?? []);
}

function isVisibleHistoryMessage(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value) || !["user", "assistant", "bashExecution"].includes(String(value.role))) return false;
  if (value.role === "bashExecution") {
    if (typeof value.command !== "string") return false;
    try {
      parseBashResultView(value);
      return true;
    } catch {
      return false;
    }
  }
  return (
    hasMessageText(value.content) ||
    (value.role === "assistant" && (hasMessageThinking(value.content) || historyToolCalls(value.content).length > 0)) ||
    (value.role === "user" && hasMessageImages(value.content))
  );
}

function historyMessageCount(value: unknown): number {
  if (!isVisibleHistoryMessage(value)) return 0;
  if (value.role !== "assistant") return 1;
  return (
    (hasMessageText(value.content) || hasMessageThinking(value.content) ? 1 : 0) +
    historyToolCalls(value.content).length
  );
}

interface HistoryToolCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: unknown;
}

function historyToolCalls(content: unknown): HistoryToolCall[] {
  if (!Array.isArray(content)) return [];
  return content
    .slice(0, 128)
    .flatMap((part) =>
      isRecord(part) &&
      part.type === "toolCall" &&
      typeof part.id === "string" &&
      part.id.length > 0 &&
      part.id.length <= 200 &&
      typeof part.name === "string" &&
      part.name.length > 0 &&
      part.name.length <= 200
        ? [{ id: part.id, name: part.name, arguments: part.arguments }]
        : [],
    );
}

// Pi tool results use content/text blocks. Unknown and mixed payloads stay JSON.
export function extractToolText(value: unknown, maxCharacters: number, toolName?: string): string {
  let text: string;
  if (typeof value === "string") text = value;
  else if (
    isRecord(value) &&
    Array.isArray(value.content) &&
    value.content.every((part) => isRecord(part) && part.type === "text" && typeof part.text === "string")
  )
    text = value.content
      .map((part) => {
        if (toolName !== "codemode") return part.text;
        // Codemode can print a serialized tool-result envelope. Decode exactly one known layer.
        try {
          const wrapped: unknown = JSON.parse(part.text);
          if (
            isRecord(wrapped) &&
            Array.isArray(wrapped.content) &&
            wrapped.content.every((item) => isRecord(item) && item.type === "text" && typeof item.text === "string")
          )
            return wrapped.content.map((item) => item.text).join("\n");
          // tools.bash returns this structured value to codemode.
          if (
            isRecord(wrapped) &&
            typeof wrapped.output === "string" &&
            typeof wrapped.exit_code === "number" &&
            typeof wrapped.wall_time_seconds === "number" &&
            typeof wrapped.truncated === "boolean"
          ) {
            return (
              wrapped.output + (wrapped.truncated ? "\n[Tool result truncated; only retained text is available]" : "")
            );
          }
        } catch {
          // Ordinary output, including literal backslashes, is not serialized content.
        }
        return part.text;
      })
      .join("\n");
  else text = safeJson(value, Number.MAX_SAFE_INTEGER);
  if (
    isRecord(value) &&
    isRecord(value.details) &&
    isRecord(value.details.truncation) &&
    value.details.truncation.truncated === true
  )
    text += "\n[Tool result truncated; only retained text is available]";
  if (text.length <= maxCharacters) return text;
  const marker = "[Truncated; only retained text is available]\n".slice(0, maxCharacters);
  const retainedCharacters = maxCharacters - marker.length;
  return marker + (retainedCharacters > 0 ? text.slice(-retainedCharacters) : "");
}

export function boundToolText(text: string, maxCharacters: number): string {
  const marker = "\n[Truncated; only retained text is available]";
  return text.length <= maxCharacters
    ? text
    : text.slice(0, Math.max(0, maxCharacters - marker.length)) + marker.slice(0, maxCharacters);
}

export function toolOperationSummary(name: string, args: unknown): string {
  const field = ["read", "edit", "write"].includes(name) ? "path" : name === "bash" ? "command" : undefined;
  const value = field && isRecord(args) && typeof args[field] === "string" ? (args[field] as string) : "";
  const summary =
    value
      .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, " ")
      .replace(/\s+/g, " ")
      .trim() || "Tool operation";
  return summary.length > 240 ? summary.slice(0, 239) + "…" : summary;
}

export function safeJson(value: unknown, maxCharacters: number): string {
  try {
    return (JSON.stringify(value, undefined, 2) ?? String(value)).slice(0, maxCharacters);
  } catch {
    return String(value).slice(0, maxCharacters);
  }
}

export function stringValue(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export function relativeDocumentPath(document: vscode.TextDocument): string {
  const workspaceFolder = vscode.workspace.getWorkspaceFolder(document.uri);
  if (workspaceFolder) return path.relative(workspaceFolder.uri.fsPath, document.uri.fsPath);
  return document.uri.scheme === "file" ? path.basename(document.uri.fsPath) : document.uri.toString();
}

export function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function modelSupportsImages(model: Record<string, unknown> | undefined): boolean {
  return Array.isArray(model?.input) && model.input.includes("image");
}

function isComposerRevision(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function hasMessageText(content: unknown): boolean {
  return typeof content === "string"
    ? content.length > 0
    : Array.isArray(content) &&
        content.some(
          (part) => isRecord(part) && part.type === "text" && typeof part.text === "string" && part.text.length > 0,
        );
}

function hasMessageThinking(content: unknown): boolean {
  return (
    Array.isArray(content) &&
    content.some(
      (part) =>
        isRecord(part) &&
        part.type === "thinking" &&
        (part.redacted === true || (typeof part.thinking === "string" && part.thinking.length > 0)),
    )
  );
}

function hasMessageImages(content: unknown): boolean {
  return Array.isArray(content) && content.some((part) => isRecord(part) && part.type === "image");
}

interface ImageLabelQueue {
  skip: number;
  readonly labels: Pick<TranscriptImageAttachment, "label" | "fullLabel">[];
}

function mergeKnownImageLabels(
  messages: readonly SidebarMessage[],
  knownMessages: readonly SidebarMessage[],
): SidebarMessage[] {
  const knownLabels = new Map<string, Pick<TranscriptImageAttachment, "label" | "fullLabel">[]>();
  for (const message of knownMessages) {
    for (const attachment of message.attachments ?? []) {
      if (attachment.type !== "image" || !attachment.assetId.startsWith("sha256-")) continue;
      const occurrences = knownLabels.get(attachment.assetId) ?? [];
      occurrences.push({ label: attachment.label, fullLabel: attachment.fullLabel });
      knownLabels.set(attachment.assetId, occurrences);
    }
  }
  const currentCounts = new Map<string, number>();
  for (const message of messages) {
    for (const attachment of message.attachments ?? []) {
      if (attachment.type === "image")
        currentCounts.set(attachment.assetId, (currentCounts.get(attachment.assetId) ?? 0) + 1);
    }
  }
  const queues = new Map<string, ImageLabelQueue>();
  for (const [assetId, count] of currentCounts) {
    const labels = knownLabels.get(assetId) ?? [];
    queues.set(assetId, { skip: Math.max(0, count - labels.length), labels: labels.slice(-count) });
  }
  return messages.map((message) => ({
    ...message,
    ...(message.attachments
      ? {
          attachments: message.attachments.map((attachment) => {
            if (attachment.type !== "image") return attachment;
            const queue = queues.get(attachment.assetId);
            if (!queue) return attachment;
            if (queue.skip > 0) {
              queue.skip -= 1;
              return attachment;
            }
            const known = queue.labels.shift();
            return known ? { ...attachment, ...known } : attachment;
          }),
        }
      : {}),
  }));
}

function extractMessageImages(
  content: unknown,
  messageIndex: number,
  cache: ImageAssetCache,
  workBudget: { remainingBytes: number },
): TranscriptImageAttachment[] {
  if (!Array.isArray(content)) return [];
  const images: TranscriptImageAttachment[] = [];
  for (const [partIndex, part] of content.entries()) {
    if (images.length >= maxTranscriptImages) break;
    if (!isRecord(part) || part.type !== "image") continue;
    const mimeType = typeof part.mimeType === "string" ? part.mimeType.toLowerCase() : "";
    const data = typeof part.data === "string" ? part.data : "";
    const estimatedBytes = estimatedBase64Bytes(data);
    const canProcess = estimatedBytes <= workBudget.remainingBytes;
    if (canProcess) workBudget.remainingBytes -= estimatedBytes;
    const asset = canProcess ? cache.store(mimeType, data) : undefined;
    const assetId =
      asset?.id ?? unavailableImageAssetId(`${messageIndex}:${partIndex}:${mimeType}:${data.slice(0, 10_000)}`);
    const fullLabel = `Image ${images.length + 1}`;
    images.push({
      type: "image",
      assetId,
      label: shortTranscriptLabel(fullLabel),
      fullLabel,
      ...(asset
        ? { mimeType: asset.mimeType, width: asset.width, height: asset.height }
        : isSupportedImageMimeType(mimeType)
          ? { mimeType }
          : {}),
      availability: asset ? "available" : "unavailable",
    });
  }
  return images;
}

function estimatedBase64Bytes(data: string): number {
  if (!data) return 0;
  if (data.length % 4 !== 0) return Math.ceil((data.length * 3) / 4);
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  return Math.max(0, (data.length / 4) * 3 - padding);
}
