import { Boom } from "@groot/core/errors";
import {
  SessionLimitError,
  TerminalUnreachableError,
  TmuxMissingError,
  type TerminalSessionRow,
} from "@tiny-agents/sandbox/terminal";
import { getTerminalService } from "./terminal.instance";

export async function openTab(
  options: { cols?: number; rows?: number; typeLine?: string } = {},
): Promise<TerminalSessionRow> {
  try {
    return await getTerminalService().create(
      options.cols ?? 120,
      options.rows ?? 34,
      options.typeLine ? { typeLine: options.typeLine } : undefined,
    );
  } catch (error) {
    if (error instanceof SessionLimitError) throw Boom.conflict(error.message);
    if (error instanceof TmuxMissingError) {
      throw Boom.unavailable(`tmux is not installed on the sandbox. Run: ${error.installCommand}`, {
        installCommand: error.installCommand,
      });
    }
    if (error instanceof TerminalUnreachableError) throw Boom.unavailable(error.message);
    throw error;
  }
}
