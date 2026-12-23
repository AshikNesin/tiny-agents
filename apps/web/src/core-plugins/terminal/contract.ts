import type { Deleted } from "../../shared/api/common";
import { endpoint } from "../../shared/api/endpoint";

export interface TerminalSession {
  name: string;
  process: string | null;
  attached: boolean;
  createdAt: string;
}

export type TerminalStatusWire =
  | { kind: "ready" }
  | { kind: "unconfigured" }
  | { kind: "unreachable"; message: string }
  | { kind: "tmux-missing"; installCommand: string };

export interface TerminalList {
  status: TerminalStatusWire;
  sessions: TerminalSession[];
}

export interface TerminalCreateBody {
  cols?: number;
  rows?: number;
}

export interface TerminalTicket {
  path: string;
}

export interface TerminalCloseBlocked {
  message: string;
  process?: string;
}

export interface TerminalRemoveQuery {
  force?: "1";
}

export const terminalEndpoints = {
  list: endpoint<TerminalList>()("get", "/terminal/sessions"),
  create: endpoint<TerminalSession, TerminalCreateBody>()("post", "/terminal/sessions"),
  remove: endpoint<Deleted, undefined, TerminalRemoveQuery>()("delete", "/terminal/sessions/:name"),
  ticket: endpoint<TerminalTicket>()("post", "/terminal/sessions/:name/ticket"),
};
