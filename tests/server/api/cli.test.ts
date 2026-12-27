import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { definePlugin } from "../../../packages/plugin/src/index";
import type { McpCaller } from "../../../packages/core/src/mcp/mcp.routes";
import { createMcpServer } from "../../../apps/web/src/server/mcp/server";
import { HINT, HINT_AFTER_MS, runInBrowser } from "../../../packages/cli/src/call";
import { runCli } from "../../../packages/cli/src/cli";
import { createLoginStore } from "../../../packages/cli/src/store";
import type { AgentRuntime } from "../../../packages/agent/src/runtime";
import { nodeRequestListener } from "../../../apps/web/src/server/node-listener";
import { appEnv } from "../../../apps/web/src/server/env";
import { getBrowserSessions } from "../../../apps/web/src/server/api/live/browser.sessions";
import {
  plugins,
  pluginToolsets,
  startPlugins,
  type McpToolOffer,
  type McpToolResult,
  type StartedPlugins,
} from "../../../apps/web/src/server/plugins";
import type { Assistant } from "../../../apps/web/src/core-plugins/assistants/contract";
import { closeAppRuntime, openAppRuntime, resetAppTables, seedBot, until } from "../fixtures";
import { api, createTestApp, setAppConfig, signIn } from "../helpers";

const chromiumPath = [chromium.executablePath(), "/usr/bin/chromium"].find(
  (path) => path && existsSync(path),
);
const only = (id: string) => plugins().filter((plugin) => plugin.id === id);
const app = createTestApp();

describe("the tiny-agents command", () => {
  let folder: string;
  let server: string;
  let token: string;
  let approve: boolean;
  let env: Record<string, string | undefined>;
  let runtime: AgentRuntime;
  let started: StartedPlugins;
  let close: () => void;

  beforeEach(async () => {
    vi.stubEnv("BROWSER_ALLOWED_PRIVATE_HOSTS", "127.0.0.1");
    vi.stubEnv("BROWSER_EXECUTABLE_PATH", chromiumPath ?? "");
    folder = mkdtempSync(join(tmpdir(), "cli-"));
    env = {};
    approve = true;
    runtime = await openAppRuntime();
    for (const toolset of pluginToolsets({ env: appEnv() }, only("browser"))) {
      runtime.installCapability(toolset);
    }
    started = startPlugins({ runtime, sideCaller: undefined }, only("assistants"));
    const listener = nodeRequestListener(app.fetch);
    const home = createServer((req, res) => {
      if (req.url !== "/shop") return void listener(req, res);
      res.setHeader("content-type", "text/html");
      res.end(
        `<title>Shop</title><label>Search <input></label>` +
          `<button onclick="document.querySelector('p').textContent = 'Found ' + document.querySelector('input').value">Go</button><p></p>`,
      );
    });
    await new Promise<void>((done) => home.listen(0, "127.0.0.1", done));
    close = () => {
      home.closeAllConnections();
      home.close();
    };
    server = `http://127.0.0.1:${(home.address() as AddressInfo).port}`;
    setAppConfig({ passkey: { origin: server } });
    token = (await signIn(app)).token;
  });

  afterEach(async () => {
    await getBrowserSessions().closeAll();
    await started.stop();
    await closeAppRuntime();
    await resetAppTables();
    close();
    setAppConfig();
    vi.unstubAllEnvs();
    rmSync(folder, { recursive: true, force: true });
  });

  async function consent(url: string): Promise<void> {
    const page = await fetch(url, { redirect: "manual" });
    const request = new URL(page.headers.get("location")!, server).searchParams.get("request");
    const decision = await api<{ redirectTo: string }>(
      app,
      `/api/v1/mcp/authorizations/${request}`,
      {
        method: "POST",
        token,
        json: { approve },
      },
    );
    await fetch(decision.body.data!.redirectTo);
  }

  const errWithoutProgressHints = (err: string) =>
    err
      .split("\n")
      .filter((line) => line !== HINT)
      .join("\n");

  async function cli(...args: string[]) {
    const out: string[] = [];
    const err: string[] = [];
    const code = await runCli(args, {
      out: (line) => out.push(line),
      err: (line) => err.push(line),
      openUrl: (url) => void consent(url),
      stdin: async () => "return 6 * 7;",
      env,
      store: createLoginStore(folder),
    });
    return { code, out: out.join("\n"), err: err.join("\n") };
  }

  const assistants = async () =>
    (await api<Assistant[]>(app, "/api/v1/assistants", { token })).body.data!;

  async function giveBot(browserRun: "allow" | "ask"): Promise<Assistant> {
    const bot = await seedBot({ toolPermissions: JSON.stringify({ browser_run: browserRun }) });
    const [assistant] = await assistants();
    await api(app, `/api/v1/assistants/${assistant!.id}/bot`, {
      method: "PUT",
      token,
      json: { botId: bot.id },
    });
    return assistant!;
  }

  it("signs in through the browser and keeps the login readable by its owner only", async () => {
    const signedIn = await cli("login", server);
    expect(signedIn).toMatchObject({ code: 0 });
    expect(signedIn.out).toContain(`Signed in to ${server}`);
    expect((await cli("whoami")).out).toContain('"via":"oauth"');
    expect(statSync(join(folder, "login.json")).mode & 0o777).toBe(0o600);
  });

  it("stays the same connection when it signs in again, so its bot stays", async () => {
    await cli("login", server);
    await cli("whoami");
    await cli("login", server);
    await cli("whoami");
    expect(await assistants()).toHaveLength(1);
  });

  it("says so when the owner refuses the sign-in", async () => {
    approve = false;
    expect(await cli("login", server)).toMatchObject({
      code: 1,
      err: expect.stringContaining("The sign-in was refused"),
    });
    expect((await cli("whoami")).err).toContain("You are not signed in");
  });

  it("forgets the login on logout", async () => {
    await cli("login", server);
    await cli("logout");
    expect(await cli("whoami")).toMatchObject({ code: 1, out: "" });
  });

  it("takes an API key from the environment, and says when it has no bot", async () => {
    const key = await api<{ secret: string }>(app, "/api/v1/mcp/keys", {
      method: "POST",
      token,
      json: { name: "CI" },
    });
    env = { TINY_AGENTS_URL: server, TINY_AGENTS_KEY: key.body.data!.secret };
    expect((await cli("whoami")).out).toContain('"via":"api_key"');
    expect((await cli("browser", "snapshot")).err).toContain("has no bot with a browser");
  });

  it("refuses a plain http server that is not this computer", async () => {
    expect((await cli("login", "http://agents.example.com")).err).toContain("must use https");
  });

  it("explains a command it does not know", async () => {
    expect(await cli("browser", "fly")).toMatchObject({
      code: 2,
      err: "Unknown browser action: fly. Run tiny-agents --help.",
    });
    expect((await cli("--help")).out).toContain("tiny-agents browser open <address>");
  });

  it("keeps asking for the same call while the owner has not answered, and says so once", async () => {
    const answers: McpToolResult[] = [
      { text: "waiting", isError: true, pending: "approval" },
      { text: "waiting", isError: true, pending: "approval" },
      { text: "Script returned: Approved" },
    ];
    const asked: unknown[] = [];
    const tool: McpToolOffer = {
      name: "browser_run",
      description: "",
      inputSchema: { type: "object" },
      readOnly: false,
      call: async (args) => {
        asked.push(args);
        return answers.shift()!;
      },
    };
    const mcp = await createMcpServer({} as McpCaller, [
      definePlugin({ id: "slow", surface: { mcpTools: async () => [tool] } }),
    ]);
    const [here, there] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "t", version: "1.0.0" });
    await Promise.all([mcp.connect(there), client.connect(here)]);
    const said: string[] = [];
    const outcome = await runInBrowser(client, "return 1", (line) => said.push(line));
    expect(outcome).toEqual({ text: "Approved", images: [], failed: false });
    expect(asked).toEqual([{ code: "return 1" }, { code: "return 1" }, { code: "return 1" }]);
    expect(said).toEqual([expect.stringContaining("Waiting for your approval")]);
    await client.close();
  });

  it("says still working when a call outlasts the hint delay, and only once", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((done) => (release = done));
    const tool: McpToolOffer = {
      name: "browser_run",
      description: "",
      inputSchema: { type: "object" },
      readOnly: false,
      call: async () => {
        await gate;
        return { text: "Script returned: 42" };
      },
    };
    const mcp = await createMcpServer({} as McpCaller, [
      definePlugin({ id: "slow", surface: { mcpTools: async () => [tool] } }),
    ]);
    const [here, there] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "t", version: "1.0.0" });
    await Promise.all([mcp.connect(there), client.connect(here)]);
    vi.useFakeTimers();
    try {
      const said: string[] = [];
      const waiting = runInBrowser(client, "return 1", (line) => said.push(line));
      await vi.advanceTimersByTimeAsync(HINT_AFTER_MS);
      expect(said).toEqual([HINT]);
      release();
      expect(await waiting).toEqual({ text: "42", images: [], failed: false });
      expect(said).toEqual([HINT]);
    } finally {
      vi.useRealTimers();
      await client.close();
    }
  });

  describe.skipIf(!chromiumPath)("with a bot that has a browser", () => {
    it("opens, types, clicks, reads and saves a screenshot", async () => {
      await cli("login", server);
      await cli("whoami");
      await giveBot("allow");
      const opened = await cli("browser", "open", `${server}/shop`);
      expect(errWithoutProgressHints(opened.err)).toBe("");
      expect(opened.out).toContain('button "Go"');
      expect((await cli("browser", "type", "Search", "tea")).code).toBe(0);
      expect((await cli("browser", "click", "Go")).code).toBe(0);
      expect((await cli("browser", "snapshot", "Found")).out).toContain("Found tea");
      const file = join(folder, "shop.jpg");
      expect((await cli("browser", "shot", file)).out).toBe(`Saved ${file}`);
      expect([...readFileSync(file).subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
      expect((await cli("browser", "run", "-")).out).toContain("42");
      const failed = await cli("browser", "click", "e999");
      expect(failed).toMatchObject({ code: 1, out: "" });
      expect(failed.err).toContain("Script failed");
    }, 30_000);

    it("runs nothing until the owner approves a tool set to ask", async () => {
      await cli("login", server);
      await cli("whoami");
      const { id } = await giveBot("ask");
      const opening = cli("browser", "open", `${server}/shop`);
      const approval = await until(
        async () => (await assistants())[0]!.approvals[0],
        "the approval to be asked for",
      );
      await api(app, `/api/v1/assistants/${id}/approvals/${approval.taskId}`, {
        method: "POST",
        token,
        json: { decision: "approved" },
      });
      expect((await opening).out).toContain('button "Go"');
    }, 30_000);
  });
});
