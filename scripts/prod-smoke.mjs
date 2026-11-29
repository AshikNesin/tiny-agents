#!/usr/bin/env node
import { execFile, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BOOT_TIMEOUT_MS = 60_000;
const REQUEST_TIMEOUT_MS = 10_000;
const SHUTDOWN_TIMEOUT_MS = 15_000;
const OWNER = { email: "smoke@example.com", password: randomUUID(), name: "Smoke" };

export function sweepPaths(routes) {
  const paths = routes
    .filter((route) => route.method === "GET" && route.path.startsWith("/api/"))
    .map((route) => route.path)
    .filter((route) => !route.includes(":") && !route.includes("*"));
  return [...new Set(paths)].toSorted();
}

export function errorLines(log) {
  return log.split("\n").filter((line) => {
    const json = /^\{.*\}$/.test(line.trim());
    if (json) return /"level":\s*(?:"(?:error|fatal)"|(?:50|60)\b)/.test(line);
    return /\b\w*Error\b|\bUnhandled\b|\buncaught\b/i.test(line);
  });
}

function serverFailure(method, route, answer) {
  if (answer.status !== 0 && answer.status < 500) return null;
  const status = answer.status === 0 ? "no answer" : answer.status;
  return `${method} ${route} ${status} ${answer.text.replaceAll(/\s+/g, " ").slice(0, 200)}`;
}

async function request(base, method, route, { cookie, body } = {}) {
  const headers = { origin: base };
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  try {
    const response = await fetch(`${base}${route}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const streaming = response.headers.get("content-type")?.startsWith("text/event-stream");
    const text = streaming ? "" : await response.text();
    if (streaming) await response.body?.cancel();
    return { status: response.status, text, headers: response.headers };
  } catch (error) {
    return { status: 0, text: String(error?.cause ?? error), headers: new Headers() };
  }
}

async function sweep(base, paths, cookie) {
  const answers = await Promise.all(
    paths.map(async (route) => ({ route, answer: await request(base, "GET", route, { cookie }) })),
  );
  return answers.flatMap(({ route, answer }) => serverFailure("GET", route, answer) ?? []);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function listRoutes(file) {
  if (file) return Promise.resolve(JSON.parse(readFileSync(file, "utf8")));
  return new Promise((resolve, reject) => {
    execFile(
      "pnpm",
      ["exec", "tsx", "scripts/routes.ts", "--json"],
      { cwd: REPO, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) reject(new Error(`pnpm routes --json failed: ${stderr || error.message}`));
        else resolve(JSON.parse(stdout.trim().split("\n").at(-1)));
      },
    );
  });
}

export function bootEnv({ work, data, base, port }) {
  const quoted = (value) => `"${value}"`;
  return {
    PATH: process.env.PATH,
    HOME: work,
    NODE_ENV: "production",
    PORT: String(port),
    RP_NAME: "Smoke",
    RP_ID: "localhost",
    ORIGIN: base,
    JWT_SECRET_KEY: "ci-boot-secret-key-0123456789abcdef0123456789",
    ADMIN_AUTH_KEY: "ci-admin-key-0123456789abcdef0123456789",
    DATABASE_URL: `file:${path.join(data, "app.db")}`,
    DATA_DIR: quoted(data),
    AGENT_DB_PATH: quoted(path.join(data, "agent.db")),
    TZ: quoted("UTC"),
    BROWSER_IDLE_MINUTES: quoted("5"),
    SANDBOX_HOST: quoted("127.0.0.1"),
    SANDBOX_USER: quoted("smoke"),
  };
}

function sessionCookie(headers) {
  return headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

async function waitForReady(base, exited) {
  const deadline = Date.now() + BOOT_TIMEOUT_MS;
  const server = { gone: false };
  exited.then(() => {
    server.gone = true;
  });
  while (Date.now() < deadline && !server.gone) {
    const answer = await request(base, "GET", "/ready");
    if (answer.status === 200) return "ready";
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return server.gone ? "exited" : "timeout";
}

async function waitForExit(exited) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(resolve, SHUTDOWN_TIMEOUT_MS, null);
  });
  const exit = await Promise.race([exited, timeout]);
  clearTimeout(timer);
  return exit;
}

async function smoke({ dir, routesFile }) {
  const started = Date.now();
  const failures = [];
  const check = (ok, line) => {
    console.log(`${ok ? "✓" : "✗"} ${line}`);
    if (!ok) failures.push(line);
    return ok;
  };
  const work = mkdtempSync(path.join(tmpdir(), "prod-smoke-"));
  const data = path.join(work, "data");
  mkdirSync(data);
  const port = await freePort();
  const base = `http://localhost:${port}`;
  const table = listRoutes(routesFile).then(
    (routes) => ({ routes }),
    (error) => ({ routes: [], error: String(error) }),
  );
  const before = new Set(readdirSync(dir));

  const server = spawn(process.execPath, [path.join("dist", "server", "bundle.js")], {
    cwd: dir,
    env: bootEnv({ work, data, base, port }),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  server.stdout.on("data", (chunk) => (log += chunk));
  server.stderr.on("data", (chunk) => (log += chunk));
  const exited = new Promise((resolve) =>
    server.on("exit", (code, signal) => resolve({ code, signal })),
  );

  const boot = await waitForReady(base, exited);
  if (!check(boot === "ready", `/ready answered 200 (${boot})`)) {
    server.kill("SIGKILL");
    console.log(log.split("\n").slice(-40).join("\n"));
    return { failures, seconds: Math.round((Date.now() - started) / 1000) };
  }

  const index = await request(base, "GET", "/");
  check(index.text.includes('id="root"'), `GET / serves the SPA index (${index.status})`);
  const asset = /\/assets\/[^"]+\.js/.exec(index.text)?.[0];
  const assetAnswer = asset ? await request(base, "GET", asset) : { status: 0 };
  check(assetAnswer.status === 200, `GET ${asset ?? "<no asset in index>"} ${assetAnswer.status}`);
  const fallback = await request(base, "GET", "/chats/deep/link");
  check(fallback.text.includes('id="root"'), `SPA fallback (${fallback.status})`);

  const setup = await request(base, "POST", "/api/v1/auth/setup", { body: OWNER });
  check(setup.status === 201, `POST /api/v1/auth/setup ${setup.status}`);
  const cookie = sessionCookie(setup.headers);
  const me = await request(base, "GET", "/api/v1/auth/me", { cookie });
  check(me.status === 200, `GET /api/v1/auth/me with the session cookie ${me.status}`);

  const { routes, error } = await table;
  check(!error, `route table listed${error ? `: ${error}` : ""}`);
  const paths = sweepPaths(routes);
  const swept = await sweep(base, paths, cookie);
  for (const line of swept) check(false, line);
  check(swept.length === 0, `${paths.length} GET API routes answered below 500`);

  const created = await request(base, "POST", "/api/v1/skills", { cookie, body: SKILL });
  const id = /"id":"([^"]+)"/.exec(created.text)?.[1];
  check(created.status === 201 && id, `POST /api/v1/skills ${created.status}`);
  const deleted = await request(base, "DELETE", `/api/v1/skills/${id}`, { cookie });
  check(deleted.status === 200, `DELETE /api/v1/skills/:id ${deleted.status} ${deleted.text}`);

  server.kill("SIGTERM");
  const exit = await waitForExit(exited);
  if (!exit) server.kill("SIGKILL");
  check(
    exit?.code === 0,
    `SIGTERM shuts down cleanly (${exit ? JSON.stringify(exit) : "still up"})`,
  );

  writeFileSync(path.join(work, "server.log"), log);
  const errors = errorLines(log);
  for (const line of errors.slice(0, 8)) console.log(`  ${line.slice(0, 400)}`);
  check(errors.length === 0, `${errors.length} error lines in the server log`);
  for (const file of ["app.db", "agent.db"]) {
    check(existsSync(path.join(data, file)), `${file} created inside DATA_DIR`);
  }
  const stray = readdirSync(dir).filter((entry) => !before.has(entry));
  check(stray.length === 0, `nothing written to the build directory ${stray.join(" ")}`);
  for (const entry of stray) rmSync(path.join(dir, entry), { recursive: true, force: true });
  if (failures.length === 0) rmSync(work, { recursive: true, force: true });
  else console.log(`server log and data: ${work}`);
  return { failures, seconds: Math.round((Date.now() - started) / 1000) };
}

const SKILL = { name: "smoke-skill", description: "Production smoke", body: "Say hi." };

async function main() {
  const args = process.argv.slice(2);
  const at = args.indexOf("--routes");
  const routesFile = at === -1 ? undefined : path.resolve(args[at + 1]);
  const target = args.find((arg, i) => !arg.startsWith("--") && (at === -1 || i !== at + 1));
  const dir = path.resolve(target ?? ".");
  const { failures, seconds } = await smoke({ dir, routesFile });
  if (failures.length > 0) {
    console.error(`::error::Production smoke failed ${failures.length} checks in ${seconds}s`);
    process.exit(1);
  }
  console.log(`Production smoke passed in ${seconds}s`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
