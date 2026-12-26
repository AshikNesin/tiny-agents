import type { AgentChange } from "@earendil-works/pi-durable";
import type { Permissions } from "./policy";
import type { AttachmentRef, ChatMessage, ConversationRef } from "./types";

export class ConversationNotFoundError extends Error {
  constructor(ref: ConversationRef) {
    super(`Conversation ${ref} not found`);
    this.name = "ConversationNotFoundError";
  }
}

export interface CompiledConversation {
  change: AgentChange;
  permissions?: Permissions;
}

export interface SpokenSubmission {
  context?: string;
}

export interface EngineSubmission {
  requestId: string;
  text: string;
  images?: { data: string; mimeType: string }[];
  attachments?: AttachmentRef[];
  peer?: ChatMessage["peer"];
  author?: ChatMessage["author"];
  whenBusy?: "steer" | "followUp";
  spoken?: true | SpokenSubmission;
}

export interface EnginePost {
  requestId: string;
  text: string;
  context: string;
}
