import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { nodeRequestListener } from "../../../apps/web/src/server/node-listener";
import { app as appRoot } from "../../../apps/web/src/server/app-root";
import {
  coreOptionDef,
  option,
  saveHiddenSecret,
  saveSetting,
} from "../../../apps/web/src/server/api/options/options";
import { keepSignedIn } from "../../../apps/web/src/core-plugins/t3code/server/t3code.status";
import { t3code } from "../../../apps/web/src/core-plugins/t3code/server/t3code.client";
import type { T3CodeStatusData } from "../../../apps/web/src/core-plugins/t3code/contract";
import { api, createTestApp, type TestApp } from "../helpers";
import { authToken } from "../fixtures";
import { FIXED_NOW } from "../../test-clock";
import { ORCHESTRATOR } from "./fake-t3";

const NOW = Date.parse(FIXED_NOW);
const DAY = 86_400_000;

interface Grant {
  expiresIn: number;
  refreshToken?: string;
}

async function startFakeT3() {
  const issued = new Map<string, { challenge: string; clientId: string; redirect: string }>();
  const grants: Grant[] = [];
  const tokenRequests: Record<string, string>[] = [];
  const accepted = new Set<string>();
  const t3 = new Hono();
  let origin = "";
  let nextToken = 0;
  const grant = () => {
    const next = grants.shift() ?? { expiresIn: 30 * 86_400 };
    const token = `t3-access-${++nextToken}`;
    accepted.clear();
    accepted.add(token);
    return {
      access_token: token,
      token_type: "Bearer",
      expires_in: next.expiresIn,
      ...(next.refreshToken ? { refresh_token: next.refreshToken } : {}),
    };
  };
  t3.get("/.well-known/oauth-protected-resource/mcp", (c) =>
    c.json({
      resource: `${origin}/mcp`,
      authorization_servers: [origin],
      scopes_supported: ["orchestration:read", "orchestration:operate"],
    }),
  );
  t3.get("/.well-known/oauth-authorization-server", (c) =>
    c.json({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/mcp/authorize`,
      token_endpoint: `${origin}/oauth/mcp/token`,
      registration_endpoint: `${origin}/oauth/mcp/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
    }),
  );
  t3.post("/oauth/mcp/register", async (c) => {
    const body = await c.req.json<{ redirect_uris: string[] }>();
    return c.json({ ...body, client_id: "signed-client-1" }, 201);
  });
  t3.post("/oauth/mcp/token", async (c) => {
    const form = (await c.req.parseBody()) as Record<string, string>;
    tokenRequests.push(form);
    if (form.grant_type === "refresh_token") {
      if (form.refresh_token !== "refresh-1" || form.client_id !== "signed-client-1") {
        return c.json({ error: "invalid_grant" }, 400);
      }
      return c.json(grant());
    }
    const asked = issued.get(String(form.code));
    issued.delete(String(form.code));
    const verifier = createHash("sha256").update(String(form.code_verifier)).digest("base64url");
    if (
      form.grant_type !== "authorization_code" ||
      !asked ||
      asked.challenge !== verifier ||
      asked.clientId !== form.client_id ||
      asked.redirect !== form.redirect_uri ||
      form.resource !== `${origin}/mcp`
    ) {
      return c.json({ error: "invalid_grant" }, 400);
    }
    return c.json(grant());
  });
  t3.post("/mcp", async (c) => {
    const body = await c.req.json<{ id?: number; method: string }>();
    const bearer = (c.req.header("authorization") ?? "").replace(/^Bearer /, "");
    if (!accepted.has(bearer)) return c.json({ jsonrpc: "2.0", id: body.id }, 401);
    if (body.method === "initialize") {
      return c.json({ jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2025-06-18" } });
    }
    if (body.method === "notifications/initialized") return c.body(null, 202);
    return c.json({
      jsonrpc: "2.0",
      id: body.id,
      result: { isError: false, structuredContent: { thread: { status: "idle" } } },
    });
  });
  const server: Server = createServer(nodeRequestListener(t3.fetch));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    origin,
    grants,
    tokenRequests,
    revoke: () => accepted.clear(),
    approve(authorizationUrl: string): { code: string; state: string } {
      const url = new URL(authorizationUrl);
      const code = `code-${issued.size + 1}`;
      issued.set(code, {
        challenge: url.searchParams.get("code_challenge")!,
        clientId: url.searchParams.get("client_id")!,
        redirect: url.searchParams.get("redirect_uri")!,
      });
      return { code, state: url.searchParams.get("state")! };
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

let app: TestApp;
let t3: Awaited<ReturnType<typeof startFakeT3>>;
let owner: string;

function save(key: string, value: string) {
  saveSetting(key, coreOptionDef(key)!, value);
}

const token = () => option("t3codeToken");

async function startSignIn(as = owner) {
  const res = await api<{ authorizationUrl: string }>(app, "/api/v1/t3code/sign-in", {
    method: "POST",
    token: as,
  });
  expect(res.status).toBe(200);
  return res.body.data!.authorizationUrl;
}

async function callback(query: Record<string, string>, as?: string) {
  const res = await app.request(
    `/api/v1/t3code/oauth/callback?${new URLSearchParams(query)}`,
    as ? { headers: { authorization: `Bearer ${as}` } } : {},
  );
  expect(res.status).toBe(200);
  const html = await res.text();
  const message = /postMessage\((\{.*?\}), location\.origin\)/.exec(html)?.[1];
  return JSON.parse(message!) as { type: string; id?: string; error?: string };
}

async function signIn(grant: Grant) {
  t3.grants.push(grant);
  expect(await callback(t3.approve(await startSignIn()), owner)).toEqual({
    type: "tiny-agents:oauth",
    id: "t3code",
  });
}

const status = async () =>
  (await api<T3CodeStatusData>(app, "/api/v1/t3code", { token: owner })).body.data!;

beforeEach(async () => {
  app = createTestApp();
  t3 = await startFakeT3();
  owner = await authToken("owner@example.com", 1);
  appRoot().t3code = { signIns: new Map() };
  save("t3codeToken", "");
  saveHiddenSecret("t3codeSignIn", "");
  save("t3codeUrl", t3.origin);
  save("t3codeOrchestratorThread", ORCHESTRATOR);
});

afterEach(async () => {
  for (const key of ["t3codeToken", "t3codeUrl", "t3codeOrchestratorThread"]) save(key, "");
  saveHiddenSecret("t3codeSignIn", "");
  appRoot().t3code = { signIns: new Map() };
  await t3.close();
});

describe("signing in to T3 Code from Settings", () => {
  it("sends the owner to T3 Code's page with PKCE for its /mcp, then saves the token it grants", async () => {
    const authorizationUrl = await startSignIn();
    const url = new URL(authorizationUrl);
    expect(`${url.origin}${url.pathname}`).toBe(`${t3.origin}/oauth/mcp/authorize`);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("resource")).toBe(`${t3.origin}/mcp`);
    expect(url.searchParams.get("redirect_uri")).toMatch(/\/api\/v1\/t3code\/oauth\/callback$/);

    const message = await callback(t3.approve(authorizationUrl), owner);
    expect(message).toEqual({ type: "tiny-agents:oauth", id: "t3code" });
    expect(token()).toBe("t3-access-1");
    expect(await status()).toMatchObject({
      ready: true,
      problem: null,
      signedIn: true,
      renews: false,
      tokenExpiresAt: new Date(NOW + 30 * DAY).toISOString(),
      baseUrl: t3.origin,
    });
  });

  it("uses a sign-in once: a replayed callback saves nothing", async () => {
    const approved = t3.approve(await startSignIn());
    await callback(approved, owner);
    save("t3codeToken", "");
    expect((await callback(approved, owner)).error).toBe(
      "This sign-in is unknown or expired. Click Sign in again.",
    );
    expect(token()).toBeUndefined();
  });

  it("finishes when T3 Code's page sends the popup back without the session cookie, as a cross-site redirect does", async () => {
    const approved = t3.approve(await startSignIn());
    expect(await callback(approved)).toEqual({ type: "tiny-agents:oauth", id: "t3code" });
    expect(token()).toBe("t3-access-1");
  });

  it("refuses a callback signed in as someone other than who started it", async () => {
    const approved = t3.approve(await startSignIn());
    const other = await authToken("other@example.com", 2);
    expect((await callback(approved, other)).error).toBe(
      "Someone else started this sign-in. Click Sign in again yourself.",
    );
    expect(token()).toBeUndefined();
  });

  it("passes on T3 Code's refusal and saves nothing", async () => {
    const { state } = t3.approve(await startSignIn());
    const message = await callback(
      { state, error: "access_denied", error_description: "The owner declined." },
      owner,
    );
    expect(message).toEqual({
      type: "tiny-agents:oauth",
      id: "t3code",
      error: "The owner declined.",
    });
    expect(token()).toBeUndefined();
  });

  it("asks for the server URL before it can sign in", async () => {
    save("t3codeUrl", "");
    const res = await api(app, "/api/v1/t3code/sign-in", { method: "POST", token: owner });
    expect(res.status).toBe(400);
    expect(res.body.error?.message).toBe("Save the T3 Code server URL first, then sign in.");
  });
});

describe("keeping the T3 Code sign-in alive", () => {
  it("renews the token before it ends when T3 Code gave a refresh token", async () => {
    await signIn({ expiresIn: 30 * 86_400, refreshToken: "refresh-1" });
    expect(await status()).toMatchObject({ ready: true, problem: null, renews: true });

    await keepSignedIn(NOW + 20 * DAY);
    expect(token()).toBe("t3-access-1");

    await keepSignedIn(NOW + 29.5 * DAY);
    expect(token()).toBe("t3-access-2");
    expect(t3.tokenRequests.at(-1)).toMatchObject({
      grant_type: "refresh_token",
      refresh_token: "refresh-1",
      client_id: "signed-client-1",
    });
    expect(await status()).toMatchObject({ ready: true, problem: null, renews: true });
  });

  it("renews and retries once when T3 Code refuses the token mid-call", async () => {
    await signIn({ expiresIn: 30 * 86_400, refreshToken: "refresh-1" });
    t3.revoke();
    await t3code().check();
    expect(token()).toBe("t3-access-2");
    expect(await status()).toMatchObject({ ready: true, problem: null });
  });

  it("warns the owner to sign in again in the last three days when the token cannot renew", async () => {
    await signIn({ expiresIn: 2 * 86_400 });
    expect(await status()).toMatchObject({
      ready: true,
      problem: "sign_in",
      renews: false,
      detail:
        "The T3 Code sign-in ends on 2026-11-08. Sign in again before then, or coding work stops.",
    });
    await keepSignedIn();
    expect(token()).toBe("t3-access-1");
    expect(appRoot().t3code.warnedExpiry).toBe(NOW + 2 * DAY);
  });

  it("says the sign-in is over when T3 Code refuses the token and nothing can renew it", async () => {
    await signIn({ expiresIn: 30 * 86_400 });
    t3.revoke();
    const checked = await api<T3CodeStatusData>(app, "/api/v1/t3code/check", {
      method: "POST",
      token: owner,
    });
    expect(checked.body.data).toMatchObject({
      ready: false,
      problem: "sign_in",
      detail:
        "T3 Code refused the token (HTTP 401): it is wrong, expired or revoked. Sign in again from Settings → Use from other apps. If T3 Code asks for a pairing code, run `t3 auth pairing create` on the T3 Code machine.",
    });
  });

  it("names what is missing before anything is set up", async () => {
    expect(await status()).toMatchObject({
      ready: false,
      problem: "not_set_up",
      signedIn: false,
      detail: "T3 Code is not set up. Add its server URL and sign in.",
    });
    await signIn({ expiresIn: 30 * 86_400 });
    save("t3codeOrchestratorThread", "");
    expect(await status()).toMatchObject({
      ready: false,
      problem: "no_orchestrator",
      detail: "T3 Code has no orchestrator thread to hand work to. Add its thread id.",
    });
  });

  it("exposes baseUrl stripped of trailing slashes, credentials, query, and hash", async () => {
    save("t3codeUrl", "https://user:secret@t3.example.com/sub/?token=abc#frag");
    expect((await status()).baseUrl).toBe("https://t3.example.com/sub");

    save("t3codeUrl", "https://t3.example.com///");
    expect((await status()).baseUrl).toBe("https://t3.example.com");

    save("t3codeUrl", "");
    expect((await status()).baseUrl).toBeNull();
  });
});
