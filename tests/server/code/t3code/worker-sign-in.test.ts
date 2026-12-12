import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { nodeRequestListener } from "../../../../apps/web/src/server/node-listener";
import { readSetting, saveSetting } from "../../../../apps/web/src/server/api/options/options";
import { workerOptionDef } from "../../../../apps/web/src/server/api/options/worker-settings";
import {
  callbackUrl,
  forgetSignInsForTests,
} from "../../../../apps/web/src/server/api/code/worker-sign-in";
import { api, createTestApp, type TestApp } from "../../helpers";
import { authToken } from "../../fixtures";

async function startFakeT3() {
  const issued = new Map<string, { challenge: string; clientId: string; redirect: string }>();
  const t3 = new Hono();
  let origin = "";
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
      grant_types_supported: ["authorization_code"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
    }),
  );
  t3.post("/oauth/mcp/register", async (c) => {
    const body = await c.req.json<{ redirect_uris: string[] }>();
    return c.json({ ...body, client_id: "signed-client-1" }, 201);
  });
  t3.post("/oauth/mcp/token", async (c) => {
    const form = await c.req.parseBody();
    const grant = issued.get(String(form.code));
    issued.delete(String(form.code));
    const verifier = createHash("sha256").update(String(form.code_verifier)).digest("base64url");
    if (
      form.grant_type !== "authorization_code" ||
      !grant ||
      grant.challenge !== verifier ||
      grant.clientId !== form.client_id ||
      grant.redirect !== form.redirect_uri ||
      form.resource !== `${origin}/mcp`
    ) {
      return c.json({ error: "invalid_grant" }, 400);
    }
    return c.json({ access_token: "t3-access-1", token_type: "Bearer", expires_in: 2_592_000 });
  });
  const server: Server = createServer(nodeRequestListener(t3.fetch));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    origin,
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
  saveSetting(key, workerOptionDef(key)!, value);
}

const token = () => readSetting("t3codeToken", workerOptionDef("t3codeToken")!);

async function startSignIn(as = owner) {
  const res = await api<{ authorizationUrl: string }>(app, "/api/v1/code/workers/t3code/sign-in", {
    method: "POST",
    token: as,
  });
  expect(res.status).toBe(200);
  return res.body.data!.authorizationUrl;
}

async function callback(query: Record<string, string>, as?: string) {
  const res = await app.request(
    `/api/v1/code/workers/oauth/callback?${new URLSearchParams(query)}`,
    as ? { headers: { authorization: `Bearer ${as}` } } : {},
  );
  expect(res.status).toBe(200);
  const html = await res.text();
  const message = /postMessage\((\{.*?\}), location\.origin\)/.exec(html)?.[1];
  return JSON.parse(message!) as { type: string; id?: string; error?: string };
}

beforeEach(async () => {
  app = createTestApp();
  t3 = await startFakeT3();
  owner = await authToken("owner@example.com", 1);
  forgetSignInsForTests();
  save("t3codeToken", "");
  save("t3codeUrl", t3.origin);
});

afterEach(async () => {
  save("t3codeToken", "");
  save("t3codeUrl", "");
  await t3.close();
});

describe("signing in to T3 Code from Settings", () => {
  it("sends the owner to T3 Code's page with PKCE for its /mcp, then saves the token it grants", async () => {
    const authorizationUrl = await startSignIn();
    const url = new URL(authorizationUrl);
    expect(`${url.origin}${url.pathname}`).toBe(`${t3.origin}/oauth/mcp/authorize`);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("resource")).toBe(`${t3.origin}/mcp`);
    expect(url.searchParams.get("redirect_uri")).toBe(callbackUrl());
    expect(callbackUrl()).toMatch(/\/api\/v1\/code\/workers\/oauth\/callback$/);

    const message = await callback(t3.approve(authorizationUrl), owner);
    expect(message).toEqual({ type: "tiny-agents:oauth", id: "t3code" });
    expect(token()).toBe("t3-access-1");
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
      error: "The owner declined.",
    });
    expect(token()).toBeUndefined();
  });

  it("asks for the server URL before it can sign in", async () => {
    save("t3codeUrl", "");
    const res = await api(app, "/api/v1/code/workers/t3code/sign-in", {
      method: "POST",
      token: owner,
    });
    expect(res.status).toBe(400);
    expect(res.body.error?.message).toBe("Save the server URL first, then sign in.");
  });
});
