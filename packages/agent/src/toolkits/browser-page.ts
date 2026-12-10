import type { ToolExecutionApi, ToolExecutionResult } from "@earendil-works/pi-durable";
import {
  assertRefShape,
  conversationBrowserTarget,
  createBrowserSessions,
  describeBrowserError,
  pageWindow,
  snapshotDiff,
  type BrowserSession,
  type BrowserSessions,
  type BrowserSessionsOptions,
  type BrowserTarget,
  type LiveBrowserTab,
} from "@tiny-agents/sandbox/browser";
import { fail } from "./result";

export interface BrowserPageOptions extends BrowserSessionsOptions {
  sessions?: BrowserSessions;
  resolveTarget?: (conversationId: number) => BrowserTarget | Promise<BrowserTarget>;
  baselineLimit?: number;
}

export interface PageTurn {
  session: BrowserSession;
  changes(how?: { otherTab?: boolean; hide?: string }): Promise<string>;
  remember(tree: string): void;
  settle(): Promise<void>;
}

export interface PageRun {
  ref?: string;
}

type Conversation = Pick<ToolExecutionApi, "conversationId">;
type Baseline = { url: string; tree: string };

const BASELINE_LIMIT = 512;
const NEW_PAGE_LIMIT = 6_000;
const CHANGE_LIMIT = 4_000;

export function createBrowserPage(options: BrowserPageOptions) {
  const sessions = options.sessions ?? createBrowserSessions(options);
  const targetOf = async (api: Conversation): Promise<BrowserTarget> =>
    (options.resolveTarget ?? conversationBrowserTarget)(Number(api.conversationId));

  const baselines = new Map<string, Baseline>();
  const baselineLimit = options.baselineLimit ?? BASELINE_LIMIT;
  const remember = (key: string, value: Baseline) => {
    baselines.delete(key);
    baselines.set(key, value);
    while (baselines.size > baselineLimit) {
      const oldest = baselines.keys().next().value;
      if (oldest === undefined) break;
      baselines.delete(oldest);
    }
  };

  const changes = async (key: string, session: BrowserSession, hide?: string) => {
    let tree: string;
    try {
      tree = await session.snapshot();
    } catch {
      return "";
    }
    const url = session.url();
    const before = baselines.get(key);
    remember(key, { url, tree });
    const say = (text: string) => (hide ? text.replaceAll(hide, "[typed text]") : text);
    if (!before || before.url !== url) {
      const head = pageWindow(
        tree,
        0,
        NEW_PAGE_LIMIT,
        ", or pass query or ref",
        "page.snapshot()",
      );
      return say(`\nPage:\n${head.text}`);
    }
    const change = snapshotDiff(before.tree, tree);
    if (change.added === 0 && change.removed === 0) return "\nNo change on the page.";
    const counts = `+${change.added} -${change.removed} lines`;
    if (change.added === 0) {
      return `\nOn the page: ${change.removed} lines went, nothing new (${counts}).`;
    }
    if (change.text.length > CHANGE_LIMIT) {
      return `\nThe page changed a lot (${counts}); call page.snapshot() to read it.`;
    }
    return say(`\nChanged on the page (${counts}):\n${change.text}`);
  };

  const turnOf = (target: BrowserTarget, tab: LiveBrowserTab): PageTurn => {
    const key = `${target.profile}\u0000${target.tab}`;
    const session = tab.session;
    return {
      session,
      changes: async ({ otherTab = false, hide } = {}) => {
        if (otherTab) baselines.delete(key);
        return changes(key, session, hide);
      },
      remember: (tree) => remember(key, { url: session.url(), tree }),
      settle: async () => {
        try {
          const tree = await session.snapshot();
          remember(key, { url: session.url(), tree });
        } catch {
          baselines.delete(key);
        }
      },
    };
  };

  const turn = async (api: Conversation, kind: "read" | "action"): Promise<PageTurn> => {
    const target = await targetOf(api);
    const tab =
      kind === "read" ? await sessions.readTurn(target) : await sessions.actionTurn(target);
    return turnOf(target, tab);
  };

  const run = async (
    api: Conversation,
    kind: "read" | "action",
    body: (page: PageTurn) => Promise<ToolExecutionResult>,
    how: PageRun,
  ): Promise<ToolExecutionResult> => {
    try {
      if (how.ref) assertRefShape(how.ref);
      return await body(await turn(api, kind));
    } catch (error) {
      return fail(describeBrowserError(error));
    }
  };

  return {
    exemptHosts: sessions.exemptHosts,
    sessions,
    targetOf,
    actionTurn: (api: Conversation) => turn(api, "action"),
    read: (
      api: Conversation,
      body: (page: PageTurn) => Promise<ToolExecutionResult>,
      how: PageRun = {},
    ) => run(api, "read", body, how),
    act: (
      api: Conversation,
      body: (page: PageTurn) => Promise<ToolExecutionResult>,
      how: PageRun = {},
    ) => run(api, "action", body, how),
    peek: async (api: Conversation): Promise<LiveBrowserTab | undefined> =>
      sessions.peek(await targetOf(api)),
  };
}

export type BrowserPage = ReturnType<typeof createBrowserPage>;
