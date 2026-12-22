import { endpoint, page } from "./endpoint";
import type { Deleted } from "./common";

export interface OwnChrome {
  id: string;
  name: string;
  connected: boolean;
  lastSeenAt: string | null;
  createdAt: string;
}

export interface PairingCode {
  code: string;
  expiresAt: string;
}

export interface PairBody {
  code: string;
  name: string;
}

export interface PairedChrome {
  key: string;
}

export interface TicketBody {
  key: string;
}

export const ownChromeExtension = page("/own-chrome/extension.zip");

export const ownChromeSocketPath = "/api/v1/own-chrome/socket";

export const ownChromeEndpoints = {
  list: endpoint<OwnChrome[]>()("get", "/own-chrome"),
  startPairing: endpoint<PairingCode>()("post", "/own-chrome/pairing"),
  remove: endpoint<Deleted>()("delete", "/own-chrome/:id"),
};

export const ownChromeOpenEndpoints = {
  pair: endpoint<PairedChrome, PairBody>()("post", "/own-chrome/pair"),
  ticket: endpoint<{ ticket: string }, TicketBody>()("post", "/own-chrome/ticket"),
};
