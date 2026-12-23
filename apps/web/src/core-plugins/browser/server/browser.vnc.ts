import type { BrowserTarget } from "@tiny-agents/sandbox/browser";
import { getBrowserSessions } from "../../../server/api/live/browser.sessions";
import { createLiveVnc } from "../../../server/api/live/desktop.vnc";

interface Ticket {
  userId: number;
  botId: string;
  target: BrowserTarget;
  viewOnly?: boolean;
}

interface PageTicket {
  userId: number;
  profile: string;
  target: BrowserTarget;
}

const vnc = createLiveVnc<Ticket, PageTicket>({
  kind: "browser",
  resolve({ target }) {
    const stream = getBrowserSessions().get(target)?.session.vnc;
    if (!stream) return undefined;
    return {
      openStream: stream.openStream,
      touch: () => getBrowserSessions().ownerTouch(target.profile),
      ownerInput: () => getBrowserSessions().ownerInput(target.profile),
    };
  },
});

export const issueVncTicket = vnc.issueBot;
export const issueBrowserPageVncTicket = vnc.issuePage;
export const redeemVncTicket = vnc.redeemBot;
export const redeemBrowserPageVncTicket = vnc.redeemPage;
export const resetVncTicketsForTests = vnc.reset;
export const attachBrowserVnc = vnc.attach;
