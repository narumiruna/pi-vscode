import type * as vscode from "vscode";
import type { RequestChecks } from "../../pi/sessions";
import type { AgentRequestPolicy, ChatReferenceContext } from "../../prompts";
import type { EditProposalInput } from "../../workflows/editProposals";

export interface ConversationRequestOptions extends RequestChecks {
  readonly instructions?: string;
  readonly resource?: vscode.Uri;
  readonly policy?: AgentRequestPolicy;
  readonly onResponse?: (response: string) => Promise<void> | void;
}

export interface PreparedEditorRequestOptions extends ConversationRequestOptions {
  readonly label: string;
  readonly resource: vscode.Uri;
  readonly policy: "read-only";
  readonly requiresInput?: boolean;
}

export interface PiConversationController {
  sendRequest(
    request: string,
    contexts: readonly ChatReferenceContext[],
    options?: ConversationRequestOptions,
  ): Promise<string>;
  addEditProposal(input: EditProposalInput): string;
}

export interface PiEditorConversationController extends PiConversationController {
  prepareEditorRequest(
    request: string,
    contexts: readonly ChatReferenceContext[],
    options: PreparedEditorRequestOptions,
  ): Promise<void>;
}
