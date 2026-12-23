import { logger } from "@groot/core/logger";
import { lastTurnOf, type AgentRuntime } from "@tiny-agents/agent";
import type { Channel } from "@tiny-agents/plugin";
import type { SandboxConnection } from "@tiny-agents/sandbox";
import type { WorkerReport } from "../../../shared/api/handoff-result";
import type { HandoffRow, HandoffRunRow, SandboxRunRow } from "../../../server/db";
import { UNATTENDED_TOKEN_BUDGET } from "../../../server/api/bots/bots.conversation";
import { pullsOf } from "./handoffs.store";
import {
  failedChecks,
  leftCheckouts,
  movePhase,
  openRoundOf,
  openSandboxRound,
  recordCheck,
  reportRound,
  roundIsOpen,
  sandboxOfConversation,
  sandboxStateOf,
  setSandboxFacts,
  stopSandbox,
} from "./handoffs.sandbox-store";
import {
  CHECK_TAIL_LINES,
  checkCommandOf,
  checkScript,
  commitScript,
  createPullScript,
  lastLines,
  openPullScript,
  prepareScript,
  probeScript,
  pushScript,
  readyPullScript,
  removeScript,
  repoRef,
  setupScript,
  valueOf,
  type RepoRef,
} from "./handoffs.sandbox-shell";
import type { PullReader } from "./handoffs.verify";
import { errorText } from "@tiny-agents/std";

const WORK_LIMIT_MS = 30 * 60_000;
const WORK_LIMIT_TEXT = "30 minutes";
const MAX_CHECK_FIXES = 2;

const PREPARE_TIMEOUT_MS = 10 * 60_000;
const SETUP_TIMEOUT_MS = 20 * 60_000;
const CHECK_TIMEOUT_MS = 20 * 60_000;
const GIT_TIMEOUT_MS = 5 * 60_000;
const SWEEP_EVERY_MS = 10 * 60_000;
const OUTPUT_MAX_BYTES = 4_000_000;
const FAIL_LINES = 30;
const SUMMARY_MAX = 4_000;
const BODY_OUTPUT_MAX = 20_000;
const PULL_URL = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/;

const RUN_TOOLS = [
  "exec",
  "process",
  "read_file",
  "edit_file",
  "write_file",
  "web_search",
  "web_fetch",
];
const RUN_ALLOWED = ["exec", "read_file", "edit_file", "write_file"];

const GUIDANCE =
  "This conversation does one coding task in tiny-agents' sandbox, and nobody watches it " +
  "live: you cannot ask the owner anything. exec, read_file, edit_file and write_file run " +
  `without asking. It is stopped after ${WORK_LIMIT_TEXT}; then tiny-agents checks and ` +
  "publishes what is there. When you finish, tiny-agents runs the repository's check itself " +
  "and sends you its output if it fails.";

export interface SandboxWorkerDeps {
  runtime: Pick<AgentRuntime, "submit" | "abort" | "readChat">;
  channel: Pick<Channel, "startUnattended">;
  connection(): SandboxConnection | undefined;
  github: PullReader;
  reported?: () => void;
  workLimitMs?: number;
}

interface SandboxCheckout {
  handoffId: string;
  repo: string;
}

export interface SandboxWorker {
  ready(): boolean;
  begin(handoffId: string): void;
  advance(handoffId: string): Promise<void>;
  turnEnded(conversationId: number): Promise<void>;
  send(handoff: HandoffRow, message: string, key: string): Promise<{ error: string } | undefined>;
  stop(handoff: HandoffRow): Promise<boolean>;
  discard(checkout: SandboxCheckout): Promise<void>;
  sweep(): Promise<void>;
  settled(): Promise<void>;
}

interface Ran {
  code: number;
  stdout: string;
  output: string;
}

async function sh(
  connection: SandboxConnection,
  script: string,
  timeoutMs: number,
  stdin?: string,
): Promise<Ran> {
  const ran = await connection.exec(script, {
    timeoutMs,
    maxBytes: OUTPUT_MAX_BYTES,
    ...(stdin !== undefined ? { stdin } : {}),
  });
  const stdout = ran.stdout.toString("utf8");
  return {
    code: ran.exitCode,
    stdout,
    output: [stdout.trimEnd(), ran.stderr.trimEnd()].filter(Boolean).join("\n"),
  };
}

function failure(step: string, ran: Ran): string {
  const tail = lastLines(ran.output, FAIL_LINES);
  return `${step} failed (exit ${ran.code})${tail ? `:\n${tail}` : "."}`;
}

function goalLine(brief: string): string {
  return (
    brief
      .split("\n")
      .map((line) => line.replace(/^Goal:\s*/, "").trim())
      .find(Boolean) ?? "Coding task"
  );
}

function failedReport(summary: string): WorkerReport {
  return { status: "failed", summary, threads: [], pullRequests: [], checks: [] };
}

function workText(handoff: HandoffRow, sandbox: SandboxRunRow): string {
  const dir = sandbox.dir ?? `~/Code/.runs/${handoff.id}`;
  return [
    `Work on ${handoff.repo} in ${dir}: a git worktree on branch ${sandbox.branch}, made from origin/${sandbox.base ?? "the default branch"}.`,
    handoff.brief,
    [
      `- Work only in ${dir}.`,
      "- Run the repository's checks there before you finish.",
      "- Do not commit, push or open pull requests: tiny-agents does that when you finish.",
      "- End with a short summary of what you changed and why; it becomes the pull request's description.",
    ].join("\n"),
  ].join("\n\n");
}

function followUpText(message: string, dir: string): string {
  return `The owner follows up on this work:\n\n${message}\n\nKeep working in ${dir}, then end with an updated summary.`;
}

function fixText(command: string, output: string, fix: number, dir: string): string {
  return [
    `tiny-agents ran \`${command}\` in ${dir}, and it failed (fix ${fix} of ${MAX_CHECK_FIXES}). Its last ${CHECK_TAIL_LINES} lines:`,
    `\`\`\`\n${output}\n\`\`\``,
    "Fix the cause and run it again, then end with your summary.",
  ].join("\n\n");
}

interface CheckRun {
  command: string;
  passed: boolean;
  output: string;
}

function pullBody(handoffId: string, words: string, check: CheckRun | null): string {
  const checkLine = check
    ? `Check: \`${check.command}\` ${check.passed ? "passed" : "failed"}.`
    : "No check found: the repository has no .agents/check, verify or test script.";
  const output =
    check && !check.passed
      ? [
          "<details><summary>Last lines of the check</summary>",
          "",
          "```",
          check.output.slice(-BODY_OUTPUT_MAX),
          "```",
          "</details>",
        ].join("\n")
      : "";
  return [
    words || "(The run wrote no summary.)",
    "---",
    checkLine,
    output,
    `Made in tiny-agents' sandbox, hand-off ${handoffId}.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

class RoundStopped extends Error {}

type RoundStep = (script: string, timeoutMs: number, stdin?: string) => Promise<Ran>;

type Published = { url: string } | { none: true } | { error: string };

export function startSandboxWorker(deps: SandboxWorkerDeps): SandboxWorker {
  const workLimitMs = deps.workLimitMs ?? WORK_LIMIT_MS;
  const chains = new Map<string, Promise<void>>();
  const swept = new Map<string, number>();

  function queue(handoffId: string, work: () => Promise<void>): Promise<void> {
    const next = (chains.get(handoffId) ?? Promise.resolve())
      .then(work)
      .catch((error: unknown) =>
        logger.warn({ error, handoffId }, "Sandbox hand-off: a step failed"),
      )
      .finally(() => {
        if (chains.get(handoffId) === next) chains.delete(handoffId);
      });
    chains.set(handoffId, next);
    return next;
  }

  async function finishWith(handoffId: string, round: HandoffRunRow, report: WorkerReport) {
    if (reportRound(handoffId, round.id, report)) deps.reported?.();
  }

  async function prepare(handoffId: string): Promise<void> {
    const state = await sandboxStateOf(handoffId);
    if (state?.sandbox.phase !== "preparing") return;
    const round = await openRoundOf(handoffId);
    if (!round) return;
    const repo = repoRef(state.handoff.repo ?? "");
    const connection = deps.connection();
    if (!repo || !connection) {
      const why = repo ? "no sandbox is set up" : "it names no repository as owner/name";
      return finishWith(handoffId, round, failedReport(`The sandbox could not start: ${why}.`));
    }
    try {
      const checkout = await sh(
        connection,
        prepareScript(repo, handoffId, state.sandbox.branch),
        PREPARE_TIMEOUT_MS,
      );
      if (checkout.code !== 0) {
        return finishWith(
          handoffId,
          round,
          failedReport(failure("Preparing the checkout", checkout)),
        );
      }
      await setSandboxFacts(handoffId, {
        base: valueOf(checkout.stdout, "base") ?? null,
        dir: valueOf(checkout.stdout, "dir") ?? null,
        removedAt: null,
      });
      const setup = await sh(connection, setupScript(handoffId), SETUP_TIMEOUT_MS);
      if (setup.code !== 0) {
        return finishWith(
          handoffId,
          round,
          failedReport(failure("Setting up the checkout", setup)),
        );
      }
    } catch (error) {
      return finishWith(
        handoffId,
        round,
        failedReport(`The sandbox failed while preparing the checkout: ${errorText(error)}`),
      );
    }
    if (!(await movePhase(handoffId, ["preparing"], "working", { workStartedAt: new Date() }))) {
      return;
    }
    await work(handoffId);
  }

  async function work(handoffId: string): Promise<void> {
    const state = await sandboxStateOf(handoffId);
    const round = await openRoundOf(handoffId);
    if (state?.sandbox.phase !== "working" || !round) return;
    const { handoff, sandbox } = state;
    const requestId = `code-work-${round.id}`;
    const dir = sandbox.dir ?? `~/Code/.runs/${handoffId}`;
    try {
      if (sandbox.conversationId) {
        await deps.runtime.submit(Number(sandbox.conversationId), {
          requestId,
          text: sandbox.prompt ? followUpText(sandbox.prompt, dir) : workText(handoff, sandbox),
        });
        return;
      }
      const brief = workText(handoff, sandbox);
      await deps.channel.startUnattended({
        botId: handoff.botId,
        requestId,
        text: sandbox.prompt ? `${brief}\n\n${followUpText(sandbox.prompt, dir)}` : brief,
        guidance: GUIDANCE,
        budgetTokens: UNATTENDED_TOKEN_BUDGET,
        tools: RUN_TOOLS,
        allow: RUN_ALLOWED,
        created: (conversationId) =>
          setSandboxFacts(handoffId, { conversationId: String(conversationId) }),
      });
    } catch (error) {
      await finishWith(
        handoffId,
        round,
        failedReport(`The sandbox run could not start: ${errorText(error)}`),
      );
    }
  }

  async function wordsOf(conversationId: string | null, cutShort: boolean): Promise<string> {
    if (!conversationId) return "";
    const state = await deps.runtime.readChat(Number(conversationId));
    const turn = cutShort ? { status: "none" as const } : lastTurnOf(state);
    const last = state.messages.findLast(
      (message) => message.role === "assistant" && message.status !== "streaming",
    );
    const text =
      turn.status === "failed" ? `The model failed: ${turn.error}` : (last?.text.trim() ?? "");
    return text.length > SUMMARY_MAX ? `${text.slice(0, SUMMARY_MAX).trimEnd()}…` : text;
  }

  async function publish(
    run: RoundStep,
    repo: RepoRef,
    state: { handoff: HandoffRow; sandbox: SandboxRunRow },
    body: string,
    draft: boolean,
  ): Promise<Published> {
    const { handoff, sandbox } = state;
    const base = sandbox.base ?? "main";
    const committed = await run(
      commitScript(handoff.id, base),
      GIT_TIMEOUT_MS,
      goalLine(handoff.brief),
    );
    if (committed.code !== 0) return { error: failure("Committing the change", committed) };
    if (Number(valueOf(committed.stdout, "ahead") ?? "0") === 0) return { none: true };
    const pushed = await run(pushScript(handoff.id, sandbox.branch), GIT_TIMEOUT_MS);
    if (pushed.code !== 0) return { error: failure("Pushing the branch", pushed) };
    const open = await run(openPullScript(repo, handoff.id, sandbox.branch), GIT_TIMEOUT_MS);
    const existing = open.code === 0 ? PULL_URL.exec(open.stdout)?.[0] : undefined;
    if (existing) {
      if (!draft) await run(readyPullScript(existing), GIT_TIMEOUT_MS);
      return { url: existing };
    }
    const title = goalLine(handoff.brief);
    const created = await run(
      createPullScript(repo, handoff.id, { branch: sandbox.branch, base, title, draft }),
      GIT_TIMEOUT_MS,
      body,
    );
    const url = PULL_URL.exec(created.stdout)?.[0];
    if (created.code !== 0 || !url) return { error: failure("Opening the pull request", created) };
    return { url };
  }

  async function finish(handoffId: string): Promise<void> {
    const state = await sandboxStateOf(handoffId);
    if (state?.sandbox.phase !== "finishing") return;
    const round = await openRoundOf(handoffId);
    if (!round) return;
    const { handoff, sandbox } = state;
    const repo = repoRef(handoff.repo ?? "");
    const connection = deps.connection();
    if (!repo || !connection) {
      return finishWith(handoffId, round, failedReport("No sandbox is set up to finish the run."));
    }
    const run: RoundStep = async (...step) => {
      if (!(await roundIsOpen(round.id))) throw new RoundStopped();
      return sh(connection, ...step);
    };
    const dir = sandbox.dir ?? `~/Code/.runs/${handoffId}`;
    const startedAt = sandbox.workStartedAt?.getTime() ?? 0;
    const timedOut = Date.now() - startedAt >= workLimitMs;
    try {
      const words = await wordsOf(sandbox.conversationId, timedOut);
      const probe = await run(probeScript(handoffId), GIT_TIMEOUT_MS);
      const command = checkCommandOf(probe.stdout);
      let check: CheckRun | null = null;
      if (command) {
        const ran = await run(checkScript(handoffId, command), CHECK_TIMEOUT_MS);
        check = {
          command,
          passed: ran.code === 0,
          output: lastLines(ran.output, CHECK_TAIL_LINES),
        };
        const before = await failedChecks(round.id);
        await recordCheck(round.id, check);
        if (!check.passed && before < MAX_CHECK_FIXES && !timedOut && sandbox.conversationId) {
          if (await movePhase(handoffId, ["finishing"], "working")) {
            await deps.runtime.submit(Number(sandbox.conversationId), {
              requestId: `code-fix-${round.id}-${before + 1}`,
              text: fixText(command, check.output, before + 1, dir),
            });
          }
          return;
        }
      }
      const lead = timedOut ? `Stopped at the ${WORK_LIMIT_TEXT} limit. ` : "";
      const published = await publish(
        run,
        repo,
        state,
        pullBody(handoffId, words, check),
        check?.passed !== true,
      );
      if ("error" in published) {
        return finishWith(handoffId, round, {
          ...failedReport(`${lead}${published.error}`),
          checks: check ? [{ command: check.command, passed: check.passed }] : [],
        });
      }
      if ("none" in published) {
        return finishWith(handoffId, round, {
          ...failedReport(
            `${lead}It changed no files, so there is no pull request.${words ? `\n\n${words}` : ""}`,
          ),
          checks: check ? [{ command: check.command, passed: check.passed }] : [],
        });
      }
      await finishWith(handoffId, round, {
        status: check?.passed === false ? "failed" : "done",
        summary: `${lead}${words || "(The run wrote no summary.)"}`,
        threads: [],
        pullRequests: [{ url: published.url, merged: false }],
        checks: check ? [{ command: check.command, passed: check.passed }] : [],
      });
    } catch (error) {
      if (error instanceof RoundStopped) return;
      await finishWith(
        handoffId,
        round,
        failedReport(`The sandbox failed while finishing the run: ${errorText(error)}`),
      );
    }
  }

  async function timeUp(handoffId: string, conversationId: string): Promise<void> {
    if (!(await movePhase(handoffId, ["working"], "finishing"))) return;
    await deps.runtime
      .abort(Number(conversationId))
      .catch((error: unknown) =>
        logger.warn({ error, handoffId }, "Sandbox hand-off: aborting the run failed"),
      );
    await finish(handoffId);
  }

  async function settleTurn(handoffId: string, conversationId: number): Promise<void> {
    const chat = await deps.runtime.readChat(conversationId);
    if (chat.busy || chat.queued.length > 0) return;
    if (!(await movePhase(handoffId, ["working"], "finishing"))) return;
    await finish(handoffId);
  }

  async function sweepOne(handoff: HandoffRow): Promise<void> {
    const at = Date.now();
    if (at - (swept.get(handoff.id) ?? 0) < SWEEP_EVERY_MS) return;
    swept.set(handoff.id, at);
    for (const pull of pullsOf(handoff)) {
      const fact = await deps.github.read(pull.url).catch(keepCheckoutWhenPullIsUnreadable);
      if (!fact || fact.state === "open" || fact.state === "draft") return;
    }
    const repo = repoRef(handoff.repo ?? "");
    const connection = deps.connection();
    if (!repo || !connection) return;
    const removed = await sh(connection, removeScript(repo, handoff.id), GIT_TIMEOUT_MS);
    if (removed.code === 0) await setSandboxFacts(handoff.id, { removedAt: new Date() });
    else
      logger.warn(
        { handoffId: handoff.id, output: removed.output },
        "Sandbox: removing a checkout failed",
      );
  }

  function begin(handoffId: string): void {
    void queue(handoffId, () => prepare(handoffId));
  }

  return {
    ready: () => deps.connection() !== undefined,
    begin,

    async advance(handoffId) {
      if (chains.has(handoffId)) return;
      const state = await sandboxStateOf(handoffId);
      if (!state) return;
      const { phase, conversationId, workStartedAt } = state.sandbox;
      if (phase === "preparing") void queue(handoffId, () => prepare(handoffId));
      if (phase === "finishing") void queue(handoffId, () => finish(handoffId));
      if (phase !== "working") return;
      if (!conversationId) {
        void queue(handoffId, () => work(handoffId));
        return;
      }
      if (Date.now() - (workStartedAt?.getTime() ?? 0) >= workLimitMs) {
        void queue(handoffId, () => timeUp(handoffId, conversationId));
      }
    },

    async turnEnded(conversationId) {
      const state = await sandboxOfConversation(String(conversationId));
      if (state?.sandbox.phase !== "working") return;
      await queue(state.handoff.id, () => settleTurn(state.handoff.id, conversationId));
    },

    async send(handoff, message, key) {
      const state = await sandboxStateOf(handoff.id);
      if (!state) return { error: `${handoff.id} has no sandbox run.` };
      const { phase, conversationId, dir, branch } = state.sandbox;
      if (phase === "preparing") {
        return { error: `${handoff.id} is still preparing its checkout. Send this once it works.` };
      }
      if (phase === "finishing") {
        return { error: `${handoff.id} is running its checks. Send this once it reports.` };
      }
      if (phase === "working" && conversationId) {
        await deps.runtime.submit(Number(conversationId), {
          requestId: `code-send-${key}`,
          text: followUpText(message, dir ?? `~/Code/.runs/${handoff.id}`),
          whenBusy: "followUp",
        });
        return undefined;
      }
      const sendKey = `${handoff.id}-reply-${key}`;
      if (openSandboxRound(handoff.id, { sendKey, branch, prompt: message })) {
        begin(handoff.id);
      }
      return undefined;
    },

    async stop(handoff) {
      if (handoff.status !== "running" && handoff.status !== "needs_user") return false;
      const state = await sandboxStateOf(handoff.id);
      if (!stopSandbox(handoff.id)) return false;
      const conversationId = state?.sandbox.conversationId;
      if (conversationId) {
        await deps.runtime
          .abort(Number(conversationId))
          .catch((error: unknown) =>
            logger.warn(
              { error, handoffId: handoff.id },
              "Sandbox hand-off: aborting the run failed",
            ),
          );
      }
      return true;
    },

    async discard({ handoffId, repo }) {
      await chains.get(handoffId);
      const ref = repoRef(repo);
      if (!ref) return;
      const connection = deps.connection();
      if (!connection) throw new Error(`Checkout ${handoffId} not removed: no sandbox connection.`);
      const removed = await sh(connection, removeScript(ref, handoffId), GIT_TIMEOUT_MS);
      if (removed.code !== 0) throw new Error(failure(`Removing checkout ${handoffId}`, removed));
    },

    async sweep() {
      for (const { handoff } of await leftCheckouts()) {
        if (chains.has(handoff.id)) continue;
        await sweepOne(handoff).catch((error: unknown) =>
          logger.warn({ error, handoffId: handoff.id }, "Sandbox: tidying a checkout failed"),
        );
      }
    },

    async settled() {
      while (chains.size > 0) await Promise.allSettled([...chains.values()]);
    },
  };
}

function keepCheckoutWhenPullIsUnreadable(error: unknown): null {
  logger.warn({ error }, "Sandbox: reading a pull request failed; keeping its checkout");
  return null;
}
