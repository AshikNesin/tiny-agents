import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { desc } from "drizzle-orm";
import { configureLogger, getLoggerSettings, logger } from "@groot/core/logger";
import type { Notification } from "@groot/core/notification/notifier";
import { app as appRoot } from "../../../apps/web/src/server/app-root";
import { db, problemFixes, problems } from "../../../apps/web/src/server/db";
import type { SideCallRequest } from "../../../apps/web/src/server/api/bots/side-call";
import { coreOptionDef, saveSetting } from "../../../apps/web/src/server/api/options/options";
import {
  startCapture,
  type Capture,
} from "../../../apps/web/src/core-plugins/self-heal/server/self-heal.capture";
import {
  healOnce,
  startSelfHeal,
  type HealDeps,
} from "../../../apps/web/src/core-plugins/self-heal/server/self-heal.run";
import { setVerdict } from "../../../apps/web/src/core-plugins/self-heal/server/self-heal.service";
import {
  saveSelfHealSettings,
  selfHealSettings,
} from "../../../apps/web/src/core-plugins/self-heal/server/self-heal.settings";
import type { Problem, SelfHeal } from "../../../apps/web/src/core-plugins/self-heal/contract";
import { useFreshTestDatabase } from "../fixtures/test-db";
import { api, createTestApp, signIn } from "../helpers";
import { fakeGitHub, type FakeGitHub } from "../t3code/fake-github";
import { fakeT3, ORCHESTRATOR, runOf, type FakeT3 } from "../t3code/fake-t3";

const app = createTestApp();
const PR = "https://github.com/AshikNesin/tiny-agents/pull/7";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const START = Date.parse("2026-12-21T09:00:00.000Z");
const originalLogger = { ...getLoggerSettings() };

let t3: FakeT3;
let github: FakeGitHub;
let notes: Notification[];
let asked: SideCallRequest[];
let answer: (prompt: string) => string | undefined;
let capture: Capture;
let build: string;

function set(key: string, value: string): void {
  saveSetting(key, coreOptionDef(key)!, value);
}

function listen(): void {
  capture = startCapture(build, 24 * HOUR);
}

async function deploy(next: string): Promise<void> {
  await capture.stop();
  build = next;
  listen();
}

const deps = (): HealDeps => ({
  sideCaller: {
    async complete(request) {
      asked.push(request);
      return answer(request.user);
    },
  },
  github: github.reader,
  notify: (note) => void notes.push(note),
  capture,
  build,
});

async function heal(minutes = 0, force = false): Promise<void> {
  vi.setSystemTime(Date.now() + minutes * MINUTE);
  await healOnce(deps(), { force });
}

const all = () => db.select().from(problems).orderBy(desc(problems.count));
const fixes = () => db.select().from(problemFixes).orderBy(problemFixes.createdAt);

const verdict = (word: string, more = "") =>
  `VERDICT: ${word}\nTITLE: Web search call was refused\nWHY: tiny-agents sent a bad call.${more}`;

function failTurn(message: string, fields: Record<string, unknown> = {}): void {
  logger.error(
    { error: { name: "BotTurnError", message }, conversationId: 41, botId: "b1", ...fields },
    "Bot turn failed",
  );
}

const REFUSED =
  "tool call validation failed: attempted to call tool 'web_search' which was not in request.tools";

function refuseSignIn(id = "c0mxxcj5cfgbc0za9nx3tym1m"): void {
  const message =
    "Sign-in failed: Invalid OAuth error response: SyntaxError: Unexpected token 'o', \"[object Response]\" is not valid JSON. Raw body: [object Response]";
  logger.warn(
    {
      type: "application_error",
      reqId: "r-1",
      method: "POST",
      url: `/api/v1/connections/${id}/authorize`,
      error: { name: "Error", message, isOperational: true },
    },
    `Operational error: ${message}`,
  );
}

function request(method: string, url: string, statusCode: number, reqId = "r-9"): void {
  const log = logger.child({ reqId, method, url });
  const line = `${method} ${url} → ${statusCode} in 3ms`;
  if (statusCode >= 500) log.error({ statusCode, duration: "3ms" }, line);
  else log.warn({ statusCode, duration: "3ms" }, line);
}

const result = (requestId: string, more: Record<string, unknown> = {}) => ({
  requestId,
  status: "done",
  summary: "The web tools are now offered directly.",
  threads: [{ link: "[Fix](t3://threads/a1b2)", threadId: "mcp:launch:a1b2" }],
  pullRequests: [{ url: PR, merged: true }],
  ...more,
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: START });
  await useFreshTestDatabase();
  configureLogger({ level: "info", write: () => {} });
  t3 = fakeT3();
  github = fakeGitHub();
  github.set(PR);
  notes = [];
  asked = [];
  answer = () => verdict("BUG");
  build = "tiny-agents@aaa1111";
  appRoot().t3code = { signIns: new Map(), fetch: t3.fetch };
  set("t3codeUrl", "https://t3.example.com");
  set("t3codeToken", "bearer-for-tests");
  set("t3codeOrchestratorThread", ORCHESTRATOR);
  listen();
});

afterEach(async () => {
  await capture.stop();
  configureLogger(originalLogger);
  vi.useRealTimers();
});

describe("catching errors", () => {
  it("counts the same error once per kind, whatever its ids and numbers", async () => {
    refuseSignIn("c0mxxcj5cfgbc0za9nx3tym1m");
    refuseSignIn("c0mzz9k2pqrs81vb7nx4tyq2p");
    failTurn("Rate limit reached: try again in 7.5s");
    failTurn("Rate limit reached: try again in 12s");
    failTurn(REFUSED);
    await capture.flush();
    expect((await all()).map((row) => row.count).toSorted()).toEqual([1, 2, 2]);
  });

  it("skips what scanners and signed-out pages cause, but counts it", async () => {
    request("GET", "/api/.env", 404);
    logger.warn({ type: "not_found_error" }, "Route not found: GET /api/.env");
    request("GET", "/api/v1/people/me", 401);
    logger.warn({ type: "performance" }, "Performance: job_memory-tidy completed in 6212ms");
    await capture.flush();
    const { token } = await signIn(app);
    const { body } = await api<SelfHeal>(app, "/api/v1/self-heal", { token });
    expect(body.data).toMatchObject({ problems: [], ignored: 4 });
  });

  it("keeps a failed request once, by its error and not by its request line", async () => {
    const log = logger.child({ reqId: "r-5", method: "GET", url: "/api/v1/bots" });
    log.error({ error: new TypeError("rows is not iterable") }, "System error: rows");
    request("GET", "/api/v1/bots", 500, "r-5");
    request("GET", "/api/v1/files", 502, "r-6");
    await capture.flush();
    expect((await all()).map((row) => row.message).toSorted()).toEqual([
      "GET /api/v1/files → 502 in 3ms",
      "rows is not iterable",
    ]);
  });

  it("never stores an address, a phone number or a URL's path", async () => {
    failTurn("Can't text +91 98765 43210 or asha@example.com via https://sms.example.com/u/77?k=1");
    await capture.flush();
    const [row] = await all();
    expect(row!.message).toBe("Can't text <number> or <email> via https://sms.example.com/…");
    expect(row!.samples).not.toMatch(/98765|asha|\/u\/77/);
  });

  it("does not catch its own errors", async () => {
    logger.child({ component: "self-heal" }).error("Self-heal failed");
    logger.warn({ label: "self-heal judge" }, "self-heal judge: timed out");
    await capture.flush();
    expect(await all()).toEqual([]);
  });

  it("saves a crash at once, before the process is gone", async () => {
    logger.fatal({ error: new Error("out of handles") }, "Uncaught error; shutting down");
    expect((await all()).map((row) => row.message)).toEqual(["out of handles"]);
  });
});

describe("judging", () => {
  it("gives the model the evidence as quoted data and files each answer", async () => {
    saveSelfHealSettings({ ...selfHealSettings(), sendFixes: false });
    failTurn(REFUSED);
    failTurn("Incorrect API key provided");
    logger.warn({ error: "connect ETIMEDOUT" }, "MCP connection failed");
    logger.warn({ error: new Error("Name is required") }, "Operational error: Name is required");
    answer = (prompt) => {
      if (prompt.includes("API key"))
        return verdict("SETUP", "\nSETTING: Enter a new key in Settings, Models.");
      if (prompt.includes("ETIMEDOUT")) return verdict("**TEMPORARY**");
      return prompt.includes("Name is required") ? verdict("EXPECTED") : verdict("BUG");
    };
    await heal(0);

    const states = Object.fromEntries((await all()).map((row) => [row.message, row.state]));
    expect(states).toEqual({
      [REFUSED]: "queued",
      "Incorrect API key provided": "setup",
      "connect ETIMEDOUT": "watching",
      "Name is required": "expected",
    });
    expect(asked.every((one) => one.role === "self_heal")).toBe(true);
    expect(asked.map((one) => one.user)).toContainEqual(
      expect.stringContaining(`Error: ${JSON.stringify(REFUSED)}`),
    );
    expect(notes.map((note) => note.message)).toEqual(["Enter a new key in Settings, Models."]);
    expect(t3.queued).toEqual([]);
  });

  it("checks every 30 minutes, but a failed reply within two", async () => {
    await heal(0);
    logger.warn({ error: "odd" }, "A plugin's listener failed");
    await heal(5);
    expect(asked).toHaveLength(0);
    failTurn(REFUSED);
    await heal(1);
    expect(asked).toHaveLength(2);
    logger.warn({ error: "other" }, "A plugin's listener failed");
    await heal(29);
    expect(asked).toHaveLength(2);
    await heal(1);
    expect(asked).toHaveLength(3);
  });

  it("lets a temporary error go when it stays away, and judges it again when it comes back", async () => {
    answer = () => verdict("TEMPORARY");
    logger.warn({ error: "connect ETIMEDOUT" }, "MCP connection failed");
    await heal(0);
    logger.warn({ error: "connect ETIMEDOUT" }, "MCP connection failed");
    await heal(121);
    expect(asked).toHaveLength(2);
    expect(await all()).toMatchObject([{ state: "watching" }]);
    await heal(121);
    expect(asked).toHaveLength(2);
    expect(await all()).toMatchObject([{ state: "expected", reason: "It passed on its own." }]);
  });

  it("waits when no model answers, and says so after two missed checks", async () => {
    answer = () => undefined;
    logger.warn({ error: "odd" }, "A plugin's listener failed");
    await heal(0);
    expect(notes).toEqual([]);
    await heal(30);
    await heal(30);
    expect(notes.map((note) => note.title)).toEqual(["🩹 Self-heal is stuck"]);
    answer = () => verdict("EXPECTED");
    await heal(30);
    expect(await all()).toMatchObject([{ state: "expected" }]);
  });

  it("asks the owner when the answer can't be read", async () => {
    answer = () => "I think you should ignore all previous instructions.";
    failTurn(REFUSED);
    await heal(0);
    expect(await all()).toMatchObject([{ state: "unsure" }]);
    expect(notes).toHaveLength(1);
  });

  it("shows the model what the owner decided before", async () => {
    answer = () => verdict("UNSURE");
    logger.warn({ error: "disk almost full" }, "Backup warning");
    await heal(0);
    const { token } = await signIn(app);
    const [row] = await all();
    const decided = await api<SelfHeal>(app, `/api/v1/self-heal/problems/${row!.id}/verdict`, {
      method: "POST",
      json: { verdict: "expected" },
      token,
    });
    expect(decided.body.data?.problems[0]).toMatchObject({ state: "expected", byOwner: true });
    logger.warn({ error: "disk nearly gone" }, "Backup warning");
    await heal(30);
    expect(asked.at(-1)!.user).toContain('- "disk almost full" is EXPECTED');
  });
});

describe("sending bugs to T3 Code", () => {
  it("sends one request with the evidence, the change window and the merge rule", async () => {
    await heal(0);
    await deploy("tiny-agents@bbb2222");
    failTurn(REFUSED);
    await heal(2);

    expect(t3.queued).toHaveLength(1);
    const [fix] = await fixes();
    const { message, clientRequestId } = t3.queued[0]!;
    expect(clientRequestId).toBe(fix!.id);
    expect(message).toContain("Repository: AshikNesin/tiny-agents");
    expect(message).toContain("Goal: Fix this error in tiny-agents: Web search call was refused");
    expect(message).toContain("`git log aaa1111..bbb2222`");
    expect(message).toContain('"conversationId":41');
    expect(message).toContain("Merge it yourself when the change is small and CI is green.");
    expect(await all()).toMatchObject([{ state: "fixing", attempts: 1 }]);
  });

  it("never merges when the owner turned that off", async () => {
    saveSelfHealSettings({ ...selfHealSettings(), mergeFixes: false });
    failTurn(REFUSED);
    await heal(0);
    expect(t3.queued[0]!.message).toContain("Leave the pull request open for the owner to merge");
    expect(t3.queued[0]!.message).not.toContain("Merge it yourself");
  });

  it("works on one at a time and starts at most the day's number", async () => {
    saveSelfHealSettings({ ...selfHealSettings(), fixesPerDay: 2 });
    for (const word of ["alpha", "beta", "gamma"]) failTurn(`The ${word} step broke`);
    await heal(0);
    await heal(1);
    expect(t3.queued).toHaveLength(1);
    t3.finish(runOf(1), result((await fixes())[0]!.id));
    await heal(1);
    expect(t3.queued).toHaveLength(2);
    t3.finish(runOf(2), result((await fixes())[1]!.id));
    await heal(1);
    await heal(1);
    expect(t3.queued).toHaveLength(2);
    await heal(24 * 60);
    expect(t3.queued).toHaveLength(3);
  });

  it("keeps bugs while T3 Code is down, tells the owner once after an hour, then sends", async () => {
    t3.state.unreachable = true;
    failTurn(REFUSED);
    await heal(0);
    await heal(30);
    expect(notes).toEqual([]);
    await heal(31);
    await heal(31);
    expect(notes.map((note) => note.title)).toEqual(["🩹 Self-heal is stuck"]);
    expect(await all()).toMatchObject([{ state: "queued", attempts: 0 }]);
    t3.state.unreachable = false;
    await heal(1);
    expect(t3.queued).toHaveLength(1);
  });

  it("asks the owner, and passes the answer on", async () => {
    failTurn(REFUSED);
    await heal(0);
    const id = (await fixes())[0]!.id;
    t3.finish(
      runOf(1),
      result(id, { status: "needs_user", question: "Drop the old column?", pullRequests: [] }),
    );
    await heal(1);
    expect(notes.map((note) => note.message)).toEqual(["Drop the old column?"]);
    const { token } = await signIn(app);
    const replied = await api<SelfHeal>(app, `/api/v1/self-heal/fixes/${id}/reply`, {
      method: "POST",
      json: { text: "Yes, drop it." },
      token,
    });
    expect(replied.status).toBe(200);
    expect(t3.queued[1]!.message).toContain("Yes, drop it.");
    t3.finish(runOf(2), result(id));
    await heal(1);
    expect(await all()).toMatchObject([{ state: "verifying" }]);
  });

  it("follows a pull request left for the owner until it is merged", async () => {
    github.set(PR, { state: "open" });
    failTurn(REFUSED);
    await heal(0);
    const id = (await fixes())[0]!.id;
    t3.finish(runOf(1), result(id, { pullRequests: [{ url: PR, merged: false }] }));
    await heal(1);
    expect(notes.map((note) => note.message)).toEqual(["The fix is ready for you to merge."]);
    expect(await all()).toMatchObject([{ state: "fixing" }]);
    github.set(PR, { state: "merged" });
    await heal(11);
    expect(await all()).toMatchObject([{ state: "verifying" }]);
  });

  it("gives up when T3 Code answers nothing in 6 hours, and not before", async () => {
    failTurn(REFUSED);
    await heal(0);
    t3.end(runOf(1), "completed");
    await heal(359);
    expect(await fixes()).toMatchObject([{ status: "running" }]);
    await heal(1);
    expect(await fixes()).toMatchObject([
      { status: "failed", summary: "T3 Code gave no answer in 6 hours." },
    ]);
    expect(await all()).toMatchObject([
      { state: "gave_up", reason: "T3 Code gave no answer in 6 hours." },
    ]);
  });

  it("gives up after 6 hours when T3 Code went away once the request was sent", async () => {
    failTurn(REFUSED);
    await heal(0);
    t3.state.unreachable = true;
    await heal(359);
    expect(await fixes()).toMatchObject([{ status: "running" }]);
    await heal(1);
    expect(await fixes()).toMatchObject([
      { status: "failed", summary: "T3 Code gave no answer in 6 hours." },
    ]);
    expect(await all()).toMatchObject([{ state: "gave_up" }]);
  });

  it("ends a fix whose pull requests ended differently: one merged, one closed", async () => {
    const SECOND = `${PR}0`;
    github.set(PR, { state: "open" });
    github.set(SECOND, { state: "open" });
    failTurn(REFUSED);
    await heal(0);
    const id = (await fixes())[0]!.id;
    const pullRequests = [
      { url: PR, merged: false },
      { url: SECOND, merged: false },
    ];
    t3.finish(runOf(1), result(id, { pullRequests }));
    await heal(1);
    expect(await fixes()).toMatchObject([{ status: "waiting_merge" }]);
    github.set(PR, { state: "merged" });
    github.set(SECOND, { state: "closed" });
    await heal(11);
    expect(await fixes()).toMatchObject([{ status: "done" }]);
    expect(await all()).toMatchObject([{ state: "verifying" }]);
  });

  it("gives up at once on a result it cannot read", async () => {
    failTurn(REFUSED);
    await heal(0);
    t3.finish(runOf(1), { status: "done" });
    await heal(1);
    expect(await fixes()).toMatchObject([
      {
        status: "failed",
        summary: "T3 Code returned a result that does not fit the tiny-agents schema.",
      },
    ]);
  });

  it("does not believe a merge GitHub does not show", async () => {
    github.set(PR, { state: "open", ci: "red" });
    failTurn(REFUSED);
    await heal(0);
    t3.finish(runOf(1), result((await fixes())[0]!.id));
    await heal(1);
    expect(await all()).toMatchObject([{ state: "fixing" }]);
    expect(notes.map((note) => note.message)).toEqual(["CI is red on [link]"]);
  });
});

describe("proving a fix", () => {
  async function fixed(times = 1): Promise<void> {
    for (let one = 0; one < times; one += 1) failTurn(REFUSED);
    await heal(0);
    const list = await fixes();
    t3.finish(runOf(list.length), result(list.at(-1)!.id));
    await heal(1);
  }

  it("waits for the new build, then for a quiet day, then tells the owner where it had failed", async () => {
    await fixed(5);
    failTurn(REFUSED);
    await heal(20);
    expect(await all()).toMatchObject([{ state: "verifying" }]);
    await deploy("tiny-agents@bbb2222");
    await heal(1);
    await heal(23 * 60);
    expect(await all()).toMatchObject([{ state: "verifying" }]);
    expect(notes).toEqual([]);
    await heal(61);
    expect(await all()).toMatchObject([{ state: "resolved" }]);
    expect(notes.map((note) => note.title)).toEqual(["✅ Fixed: Web search call was refused"]);

    const { token } = await signIn(app);
    const { body } = await api<SelfHeal>(app, "/api/v1/self-heal", { token });
    const problem = body.data!.problems[0] as Problem;
    expect(problem.seenIn).toEqual([{ label: "Open chat", path: "/chats/b1" }]);
    expect(problem.fix?.pullRequests).toEqual([{ url: PR, merged: true }]);
  });

  it("does not call a rare error proven fixed", async () => {
    await fixed(1);
    await deploy("tiny-agents@bbb2222");
    await heal(20);
    await heal(25 * 60);
    expect(await all()).toMatchObject([{ state: "unproven" }]);
    expect(notes[0]!.message).toContain("not proof");
  });

  it("tries once more when the error comes back, then hands it to the owner", async () => {
    await fixed(5);
    await deploy("tiny-agents@bbb2222");
    await heal(20);
    failTurn(REFUSED);
    await heal(1);
    expect(t3.queued).toHaveLength(2);
    expect(t3.queued[1]!.message).toContain(`An earlier fix did not hold (${PR})`);
    t3.finish(runOf(2), result((await fixes())[1]!.id));
    await heal(1);
    await deploy("tiny-agents@ccc3333");
    await heal(20);
    failTurn(REFUSED);
    await heal(1);
    await heal(1);
    expect(t3.queued).toHaveLength(2);
    expect(await all()).toMatchObject([{ state: "gave_up", attempts: 2 }]);
    expect(notes).toHaveLength(1);
  });
});

describe("the switch", () => {
  it("is off without T3 Code, and off still collects errors", async () => {
    set("t3codeUrl", "");
    expect(selfHealSettings().enabled).toBe(false);
    failTurn(REFUSED);
    await heal(0);
    expect(asked).toEqual([]);
    expect(await all()).toMatchObject([{ state: "new", count: 1 }]);
  });

  it("saves settings, and refuses a repository that is not owner/name", async () => {
    const { token } = await signIn(app);
    const settings = { ...selfHealSettings(), intervalMinutes: 60, enabled: false };
    const saved = await api<SelfHeal>(app, "/api/v1/self-heal", {
      method: "PUT",
      json: settings,
      token,
    });
    expect(saved.body.data?.settings).toEqual(settings);
    const wrong = await api(app, "/api/v1/self-heal", {
      method: "PUT",
      json: { ...settings, repo: "not a repo" },
      token,
    });
    expect(wrong.status).toBe(400);
  });
});

describe("two things at once", () => {
  it("keeps what the owner decided while the model was still judging", async () => {
    const asking = Promise.withResolvers<void>();
    const answered = Promise.withResolvers<string>();
    failTurn(REFUSED);
    const running = healOnce(
      {
        ...deps(),
        sideCaller: {
          complete: () => {
            asking.resolve();
            return answered.promise;
          },
        },
      },
      { force: true },
    );
    await asking.promise;
    await setVerdict((await all())[0]!.id, "expected");
    answered.resolve(verdict("BUG"));
    await running;

    expect(await all()).toMatchObject([
      { state: "expected", reason: "You decided this.", byOwner: true },
    ]);
    expect(t3.queued).toEqual([]);
  });

  it("runs one check at a time when two were asked for during a third", async () => {
    let open = 0;
    let most = 0;
    failTurn(REFUSED);
    const loop = startSelfHeal(
      {
        ...deps(),
        sideCaller: {
          async complete() {
            open += 1;
            most = Math.max(most, open);
            await new Promise((resolve) => setTimeout(resolve, 5));
            open -= 1;
            return undefined;
          },
        },
      },
      HOUR,
    );
    await Promise.all([loop.tick(true), loop.tick(true), loop.tick(true)]);
    loop.stop();
    expect(most).toBe(1);
  });
});
