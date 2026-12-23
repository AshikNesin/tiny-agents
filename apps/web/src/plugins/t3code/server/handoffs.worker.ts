import { app } from "../../../server/app-root";
import type { HandoffRow, HandoffRunRow } from "../../../server/db";
import type { RunNews } from "./handoffs.follow";
import type { SandboxWorker } from "./handoffs.sandbox";
import { branchOf } from "./handoffs.sandbox-shell";
import { openSandboxRound } from "./handoffs.sandbox-store";
import { handoffById } from "./handoffs.store";
import { t3Worker } from "./handoffs.t3";

interface Voice {
  from: string;
  ranIn: string | null;
  words: string;
  checks: string;
  rest: string;
}

export interface CodingWorker {
  voice(row: Pick<HandoffRow, "workerNote">): Voice;
  start(row: HandoffRow, requester: string): Promise<HandoffRow | { error: string }>;
  send(row: HandoffRow, message: string, key: string): Promise<{ error: string } | undefined>;
  stop(row: HandoffRow): Promise<{ stopping: boolean } | { error: string }>;
  news(run: HandoffRunRow): Promise<RunNews>;
}

export const NO_SANDBOX =
  'No sandbox is set up, so the sandbox cannot take this. Tell the owner; they set the sandbox host in Settings → Features. Or use where: "t3".';

export function sandboxWorker(): SandboxWorker | undefined {
  return app().t3code.sandbox;
}

const sandboxCodingWorker: CodingWorker = {
  voice: (row) => ({
    from: "the sandbox",
    ranIn: `Ran in the sandbox${row.workerNote ? `: ${row.workerNote}` : ""}.`,
    words: "The sandbox run's own words",
    checks: "Checks tiny-agents ran itself",
    rest: "the rest is in the pull request",
  }),

  async start(row) {
    const worker = sandboxWorker();
    if (!worker) return { error: NO_SANDBOX };
    if (row.status === "starting") {
      openSandboxRound(row.id, {
        sendKey: row.id,
        branch: branchOf(row.title, row.id),
        prompt: null,
      });
      worker.begin(row.id);
    }
    return (await handoffById(row.id)) ?? row;
  },

  async send(row, message, key) {
    const worker = sandboxWorker();
    return worker ? worker.send(row, message, key) : { error: NO_SANDBOX };
  },

  async stop(row) {
    const worker = sandboxWorker();
    return worker ? { stopping: await worker.stop(row) } : { error: NO_SANDBOX };
  },

  async news(run) {
    await sandboxWorker()?.advance(run.handoffId);
    return { state: "waiting" };
  },
};

export function workerOf(row: Pick<HandoffRow, "worker">): CodingWorker {
  return row.worker === "sandbox" ? sandboxCodingWorker : t3Worker;
}
