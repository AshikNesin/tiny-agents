import { Boom } from "@groot/core/errors";
import { shQuote } from "@tiny-agents/sandbox";
import {
  SessionLimitError,
  TerminalUnreachableError,
  TmuxMissingError,
} from "@tiny-agents/sandbox/terminal";
import type { ReviewTerminal } from "../../../shared/api/code";
import { getTerminalService } from "./terminal.instance";

export async function terminalIn(worktree: string): Promise<ReviewTerminal> {
  try {
    const tab = await getTerminalService().create(120, 34, {
      typeLine: `cd ${shQuote(worktree)}`,
    });
    return { name: tab.name };
  } catch (error) {
    if (error instanceof SessionLimitError) throw Boom.conflict(error.message);
    if (error instanceof TmuxMissingError || error instanceof TerminalUnreachableError) {
      throw Boom.unavailable(error.message);
    }
    throw error;
  }
}
