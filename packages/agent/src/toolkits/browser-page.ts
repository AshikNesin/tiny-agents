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

type BrowserPool =
  | (Partial<BrowserSessionsOptions> & { sessions: BrowserSessions })
  | (BrowserSessionsOptions & { sessions?: undefined });

export type BrowserPageOptions = BrowserPool & {
  resolveTarget?: (conversationId: number) => BrowserTarget | Promise<BrowserTarget>;
  baselineLimit?: number;
};

export interface PageTurn {
  session: BrowserSession;
  changes(how?: { otherTab?: boolean; hide?: string }): Promise<string>;
  remember(tree: string): void;
  settle(): Promise<void>;
  ownerHolds(): boolean;
  sharedNote: string;
}

export interface PageRun {
  ref?: string;
}

type Conversation = Pick<ToolExecutionApi, "conversationId">;
type Baseline = { url: string; tree: string };

const BASELINE_LIMIT = 512;
const NEW_PAGE_LIMIT = 6_000;
const CHANGE_LIMIT = 4_000;
const SHARED_TAB_MS = 5 * 60_000;

export function createBrowserPage(options: BrowserPageOptions) {
  const sessions =
    options.sessions === undefined ? createBrowserSessions(options) : options.sessions;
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

  const lastChat = new Map<string, { conversation: string; at: number }>();
  const now = () => options.clock?.now() ?? Date.now();
  const noteChat = (key: string, conversation: string): string => {
    const at = now();
    const last = lastChat.get(key);
    lastChat.delete(key);
    lastChat.set(key, { conversation, at });
    while (lastChat.size > baselineLimit) {
      const oldest = lastChat.keys().next().value;
      if (oldest === undefined) break;
      lastChat.delete(oldest);
    }
    if (!last || last.conversation === conversation || at - last.at > SHARED_TAB_MS) return "";
    const seconds = Math.max(1, Math.round((at - last.at) / 1000));
    return (
      `\nNote: another chat is using this browser tab too (it acted ${seconds}s ago). ` +
      "The page may change between your calls, and what you do here changes its page; " +
      "don't undo its work, and ask the owner if you both need the tab."
    );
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
      const head = pageWindow(tree, 0, NEW_PAGE_LIMIT, ", or pass query or ref", "page.snapshot()");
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

  const keyOf = (target: BrowserTarget) => `${target.profile}\u0000${target.tab}`;

  const turnOf = (target: BrowserTarget, tab: LiveBrowserTab, sharedNote: string): PageTurn => {
    const key = keyOf(target);
    const session = tab.session;
    return {
      session,
      sharedNote,
      ownerHolds: () => tab.browser.driver === "human",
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
    return turnOf(target, tab, noteChat(keyOf(target), String(api.conversationId)));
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

export async function currentOrigin(session: BrowserSession): Promise<string> {
  if (!session.origin || !session.fillSecret) {
    throw new Error("This browser can't fill vault values.");
  }
  return session.origin();
}
