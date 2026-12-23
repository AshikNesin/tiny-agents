import { endpoint, page } from "../../shared/api/endpoint";
import type { Deleted } from "../../shared/api/common";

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

export interface CopiedLogin {
  site: string;
  copiedAt: string;
}

export interface LoginBody {
  key: string;
  site: string;
  starts: boolean;
  cookies: {
    name: string;
    value: string;
    domain: string;
    path: string;
    expires?: number;
    httpOnly: boolean;
    secure: boolean;
    sameSite?: "Strict" | "Lax" | "None";
  }[];
  storage: { origin: string; items: Record<string, string> }[];
}

export interface RemoveLoginBody {
  key: string;
  site: string;
}

export const OWN_CHROME_PLACE = "own-chrome";

export const ownChromeExtension = page("/own-chrome/extension.zip");

export const ownChromeSocketPath = "/api/v1/own-chrome/socket";

export const ownChromeEndpoints = {
  list: endpoint<OwnChrome[]>()("get", "/own-chrome"),
  startPairing: endpoint<PairingCode>()("post", "/own-chrome/pairing"),
  remove: endpoint<Deleted>()("delete", "/own-chrome/:id"),
  logins: endpoint<CopiedLogin[]>()("get", "/own-chrome/logins"),
  removeLogin: endpoint<Deleted>()("delete", "/own-chrome/logins/:site"),
};

export const ownChromeOpenEndpoints = {
  pair: endpoint<PairedChrome, PairBody>()("post", "/own-chrome/pair"),
  ticket: endpoint<{ ticket: string }, TicketBody>()("post", "/own-chrome/ticket"),
  copyLogin: endpoint<CopiedLogin, LoginBody>()("post", "/own-chrome/copy-login"),
  forgetLogin: endpoint<Deleted, RemoveLoginBody>()("post", "/own-chrome/forget-login"),
};
