import { z } from "zod";
import { shQuote, type SandboxConnection } from "@tiny-agents/sandbox";
import type { HandoffPullState, PullCi, PullFacts } from "../../../shared/api/handoff-result";
import { sandboxConnection } from "../../../server/api/sandbox/sandbox-host";
import { GitHubUnreadable, type PullReader } from "./handoffs.verify";
import { errorText } from "@tiny-agents/std";

const GH_TIMEOUT_MS = 30_000;
const GH_MAX_BYTES = 1_000_000;
const FIELDS = "state,isDraft,mergedAt,headRefOid,statusCheckRollup,autoMergeRequest";
const PULL_URL = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+\/?$/;

const RED: ReadonlySet<string> = new Set([
  "FAILURE",
  "ERROR",
  "CANCELLED",
  "TIMED_OUT",
  "ACTION_REQUIRED",
  "STARTUP_FAILURE",
]);
const GREEN: ReadonlySet<string> = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);

const Check = z.object({
  __typename: z.string().optional(),
  status: z.string().nullish(),
  conclusion: z.string().nullish(),
  state: z.string().nullish(),
});

const PullView = z.object({
  state: z.enum(["OPEN", "CLOSED", "MERGED"]),
  isDraft: z.boolean(),
  mergedAt: z.string().nullish(),
  headRefOid: z.string(),
  statusCheckRollup: z.array(Check).nullish(),
  autoMergeRequest: z.unknown().nullish(),
});

function outcomeOf(check: z.infer<typeof Check>): string {
  if (check.__typename === "StatusContext") return check.state ?? "PENDING";
  return check.status === "COMPLETED" ? (check.conclusion ?? "") : "PENDING";
}

function ciOf(checks: readonly z.infer<typeof Check>[]): PullCi {
  if (checks.length === 0) return "none";
  const outcomes = checks.map(outcomeOf);
  if (outcomes.some((outcome) => RED.has(outcome))) return "red";
  return outcomes.every((outcome) => GREEN.has(outcome)) ? "green" : "pending";
}

function stateOf(view: z.infer<typeof PullView>): HandoffPullState {
  if (view.state === "MERGED" || view.mergedAt) return "merged";
  if (view.state === "CLOSED") return "closed";
  return view.isDraft ? "draft" : "open";
}

function firstLine(text: string): string {
  return text.trim().split("\n")[0]?.trim() || "it gave no reason";
}

export function sandboxPullReader(
  connection: () => SandboxConnection | undefined = () => sandboxConnection(),
): PullReader {
  return {
    async read(url) {
      if (!PULL_URL.test(url)) throw new GitHubUnreadable(`${url} is not a GitHub pull request`);
      const sandbox = connection();
      if (!sandbox) throw new GitHubUnreadable("no sandbox is set up to run gh");
      let ran;
      try {
        ran = await sandbox.exec(`gh pr view ${shQuote(url)} --json ${FIELDS}`, {
          timeoutMs: GH_TIMEOUT_MS,
          maxBytes: GH_MAX_BYTES,
        });
      } catch (error) {
        throw new GitHubUnreadable(`the sandbox could not run gh (${errorText(error)})`, {
          cause: error,
        });
      }
      if (ran.exitCode !== 0) {
        throw new GitHubUnreadable(`gh failed on ${url}: ${firstLine(ran.stderr)}`);
      }
      let parsed;
      try {
        parsed = PullView.safeParse(JSON.parse(ran.stdout.toString("utf8")));
      } catch {
        parsed = undefined;
      }
      if (!parsed?.success) throw new GitHubUnreadable(`gh gave an unexpected answer for ${url}`);
      const view = parsed.data;
      return {
        url,
        state: stateOf(view),
        headSha: view.headRefOid,
        ci: ciOf(view.statusCheckRollup ?? []),
        autoMerge: view.autoMergeRequest != null,
      } satisfies PullFacts;
    },
  };
}
