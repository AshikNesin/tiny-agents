import { getComputerSessions } from "../../../server/api/live/computer.sessions";
import { createLiveVnc } from "../../../server/api/live/desktop.vnc";

interface BotTicket {
  userId: number;
  botId: string;
  profile: string;
  viewOnly?: boolean;
}

interface PageTicket {
  userId: number;
  profile: string;
}

const vnc = createLiveVnc<BotTicket, PageTicket>({
  kind: "computer",
  resolve({ profile }) {
    const stream = getComputerSessions()?.get(profile)?.desktop.vnc;
    if (!stream) return undefined;
    return {
      openStream: () => stream.openStream(),
      touch: () => getComputerSessions()?.ownerTouch(profile),
      ownerInput: () => getComputerSessions()?.ownerInput(profile),
    };
  },
});

export const issueComputerVncTicket = vnc.issueBot;
export const issueDesktopVncTicket = vnc.issuePage;
export const resetComputerVncTicketsForTests = vnc.reset;
export const attachComputerVnc = vnc.attach;
