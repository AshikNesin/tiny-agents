import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { errorLines, sweepPaths } from "../../../scripts/prod-smoke.mjs";

const SCRIPT = path.join(process.cwd(), "scripts", "prod-smoke.mjs");

type Fault = "none" | "delete-500" | "get-500" | "literal-quotes";

const ROUTES = [
  { method: "GET", path: "/health" },
  { method: "GET", path: "/api/v1/bots" },
  { method: "GET", path: "/api/v1/bots/:id" },
  { method: "GET", path: "/api/v1/events" },
  { method: "POST", path: "/api/v1/skills" },
  { method: "DELETE", path: "/api/v1/skills/:id" },
];

const fakeBundle = (fault: Fault) => `
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const fault = ${JSON.stringify(fault)};
const unquote = (value) => (fault === "literal-quotes" ? value : value.replace(/^"(.*)"$/, "$1"));
const agentDb = unquote(process.env.AGENT_DB_PATH);
fs.mkdirSync(path.dirname(agentDb), { recursive: true });
fs.writeFileSync(agentDb, "");
fs.writeFileSync(path.join(path.dirname(agentDb), "secrets.json"), "{}");
fs.writeFileSync(process.env.DATABASE_URL.slice("file:".length), "");
const index = '<div id="root"></div><script type="module" src="/assets/index-abc.js"></script>';
const server = http.createServer((req, res) => {
  const send = (status, body, type = "application/json", headers = {}) => {
    res.writeHead(status, { "content-type": type, ...headers });
    res.end(body);
  };
  if (req.url === "/ready") return send(200, "{}");
  if (req.url === "/assets/index-abc.js") return send(200, "", "text/javascript");
  if (req.method === "POST" && req.url === "/api/v1/auth/setup") {
    return send(201, "{}", "application/json", { "set-cookie": "session=s1; Path=/; HttpOnly" });
  }
  if (!req.url.startsWith("/api/")) return send(200, index, "text/html");
  if (req.headers.cookie !== "session=s1") return send(401, "{}");
  if (req.url === "/api/v1/auth/me") return send(200, "{}");
  if (req.url === "/api/v1/bots/:id") return send(500, "{}");
  if (req.url === "/api/v1/bots") return send(fault === "get-500" ? 500 : 200, "[]");
  if (req.url === "/api/v1/events") {
    res.writeHead(200, { "content-type": "text/event-stream" });
    return res.write(": open\\n\\n");
  }
  if (req.method === "POST" && req.url === "/api/v1/skills") return send(201, '{"data":{"id":"sk1"}}');
  if (req.method === "DELETE" && req.url === "/api/v1/skills/sk1") {
    if (fault !== "delete-500") return send(200, '{"data":{"deleted":true}}');
    console.log(JSON.stringify({ level: "error", msg: "Cannot read properties of undefined (reading 'window')" }));
    return send(500, '{"error":"reading window"}');
  }
  return send(404, "{}");
});
server.listen(Number(process.env.PORT));
process.on("SIGTERM", () => {
  server.closeAllConnections();
  server.close(() => process.exit(0));
});
`;

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function runSmoke(fault: Fault): Promise<{ code: number | null; output: string }> {
  const build = mkdtempSync(path.join(tmpdir(), "prod-smoke-build-"));
  dirs.push(build);
  mkdirSync(path.join(build, "dist", "server"), { recursive: true });
  writeFileSync(path.join(build, "dist", "server", "bundle.js"), fakeBundle(fault));
  const routes = path.join(build, "routes.json");
  writeFileSync(routes, JSON.stringify(ROUTES));
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, build, "--routes", routes], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("exit", (code) => {
      for (const work of output.match(/server log and data: (\S+)/g) ?? []) {
        dirs.push(work.slice("server log and data: ".length));
      }
      resolve({ code, output });
    });
  });
}

describe("the production smoke", () => {
  it("passes a build whose routes all answer, with param routes and streams left alone", async () => {
    const { code, output } = await runSmoke("none");
    expect(output).toContain("✓ 2 GET API routes answered below 500");
    expect(output).toContain("✓ DELETE /api/v1/skills/:id 200");
    expect(output).toContain("Production smoke passed");
    expect(code).toBe(0);
  });

  it("fails when a DELETE on a created resource answers 500, and on its error log line", async () => {
    const { code, output } = await runSmoke("delete-500");
    expect(output).toContain("✗ DELETE /api/v1/skills/:id 500");
    expect(output).toContain("✗ 1 error lines in the server log");
    expect(code).toBe(1);
  });

  it("fails when a GET route from the route table answers 500", async () => {
    const { code, output } = await runSmoke("get-500");
    expect(output).toContain("✗ GET /api/v1/bots 500");
    expect(code).toBe(1);
  });

  it("fails when a quoted AGENT_DB_PATH puts agent.db outside the data dir", async () => {
    const { code, output } = await runSmoke("literal-quotes");
    expect(output).toContain("✗ agent.db created inside DATA_DIR");
    expect(output).toContain('✗ nothing written to the build directory "');
    expect(code).toBe(1);
  });
});

describe("the smoke's verdicts", () => {
  it("sweeps GET API routes without params", () => {
    expect(sweepPaths(ROUTES)).toEqual(["/api/v1/bots", "/api/v1/events"]);
  });

  it("counts error and fatal log lines and uncaught errors, not info lines or warnings", () => {
    const log = [
      '{"level":"info","msg":"GET /health → 200 in 4ms"}',
      '{"level":"error","msg":"DELETE /api/v1/skills/x → 500 in 7ms"}',
      '{"level":60,"msg":"boom"}',
      "(node:1) ExperimentalWarning: SQLite is an experimental feature",
      "TypeError: Cannot read properties of undefined (reading 'window')",
    ].join("\n");
    expect(errorLines(log)).toEqual([
      '{"level":"error","msg":"DELETE /api/v1/skills/x → 500 in 7ms"}',
      '{"level":60,"msg":"boom"}',
      "TypeError: Cannot read properties of undefined (reading 'window')",
    ]);
  });
});
