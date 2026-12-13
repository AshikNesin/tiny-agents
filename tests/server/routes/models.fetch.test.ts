import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import {
  guardedFetch,
  OutboundRefusedError,
} from "../../../apps/web/src/server/api/models/models.fetch";

let server: Server;
let origin = "";

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === "/to-metadata") {
      res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" }).end();
      return;
    }
    if (req.url === "/to-loop") {
      res.writeHead(302, { location: "/to-loop" }).end();
      return;
    }
    if (req.url === "/to-answer") {
      res.writeHead(302, { location: "/answer" }).end();
      return;
    }
    if (req.url === "/answer") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, path: req.url }));
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
afterEach(() => vi.unstubAllGlobals());

const PUBLIC_BASE = "http://203.0.113.9/v1";

const resolveTestNet: () => Promise<string[]> = async () => ["203.0.113.9"];

describe("guardedFetch", () => {
  it("refuses a redirect to a private address when the account allows none", async () => {
    const send = vi.fn(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: "http://169.254.169.254/latest/meta-data/" },
        }),
    );
    await expect(
      guardedFetch(
        `${PUBLIC_BASE}/chat/completions`,
        { method: "POST", body: "{}" },
        { allowPrivateNetwork: false, resolveHost: resolveTestNet, send },
      ),
    ).rejects.toThrow(OutboundRefusedError);
  });

  it("pins DNS: a host whose lookup is refused never connects", async () => {
    const send = vi.fn(async () => new Response("should not be reached"));
    await expect(
      guardedFetch(
        "https://rebind.example/chat/completions",
        { method: "POST", body: "{}" },
        { allowPrivateNetwork: false, resolveHost: async () => [], send },
      ),
    ).rejects.toThrow(OutboundRefusedError);
    expect(send).not.toHaveBeenCalled();
  });

  it("refuses a redirect hop whose fresh lookup turns private", async () => {
    let lookups = 0;
    const send = vi.fn(
      async () => new Response(null, { status: 302, headers: { location: "/again" } }),
    );
    await expect(
      guardedFetch(
        "https://rebind.example/chat/completions",
        { method: "POST", body: "{}" },
        {
          allowPrivateNetwork: false,
          resolveHost: async () => {
            lookups += 1;
            return lookups === 1 ? ["93.184.216.34"] : ["127.0.0.1"];
          },
          send,
        },
      ),
    ).rejects.toThrow(OutboundRefusedError);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("strips provider credentials when a redirect changes origin", async () => {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const send = vi.fn(
      async ({ href: url }: URL, _addresses: readonly string[], init: RequestInit) => {
        const headers: Record<string, string> = {};
        new Headers(init.headers).forEach((value, key) => {
          headers[key] = value;
        });
        calls.push({ url, headers });
        if (url === `${PUBLIC_BASE}/chat/completions`) {
          return new Response(null, {
            status: 302,
            headers: { location: "https://elsewhere.example/v2" },
          });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    );
    const response = await guardedFetch(
      `${PUBLIC_BASE}/chat/completions`,
      {
        method: "POST",
        body: "{}",
        headers: { authorization: "Bearer sk-secret", "x-api-key": "sk-secret" },
      },
      { allowPrivateNetwork: false, resolveHost: resolveTestNet, send },
    );
    expect(response.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(calls[0]!.headers.authorization).toBe("Bearer sk-secret");
    expect(calls[1]!.headers.authorization).toBeUndefined();
    expect(calls[1]!.headers["x-api-key"]).toBeUndefined();
  });

  it("keeps credentials on a same-origin redirect", async () => {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const send = vi.fn(
      async ({ href: url }: URL, _addresses: readonly string[], init: RequestInit) => {
        const headers: Record<string, string> = {};
        new Headers(init.headers).forEach((value, key) => {
          headers[key] = value;
        });
        calls.push({ url, headers });
        if (url === `${PUBLIC_BASE}/chat/completions`) {
          return new Response(null, { status: 302, headers: { location: `${PUBLIC_BASE}/v2` } });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    );
    const response = await guardedFetch(
      `${PUBLIC_BASE}/chat/completions`,
      {
        method: "POST",
        body: "{}",
        headers: { authorization: "Bearer sk-secret" },
      },
      { allowPrivateNetwork: false, resolveHost: resolveTestNet, send },
    );
    expect(response.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.headers.authorization).toBe("Bearer sk-secret");
  });

  it("refuses a redirect that downgrades to http when the account allows none", async () => {
    const send = vi.fn(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: "http://203.0.113.9/plaintext" },
        }),
    );
    await expect(
      guardedFetch(
        "https://203.0.113.9/chat/completions",
        { method: "POST", body: "{}" },
        { allowPrivateNetwork: false, resolveHost: resolveTestNet, send },
      ),
    ).rejects.toThrow(OutboundRefusedError);
  });

  it("still follows a redirect that stays public, and one to a private address the account allows", async () => {
    const calls: string[] = [];
    const send = vi.fn(async ({ href: url }: URL) => {
      calls.push(url);
      if (url === `${PUBLIC_BASE}/chat/completions`) {
        return new Response(null, { status: 302, headers: { location: `${PUBLIC_BASE}/v2` } });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    const response = await guardedFetch(
      `${PUBLIC_BASE}/chat/completions`,
      { method: "POST", body: "{}" },
      { allowPrivateNetwork: false, resolveHost: resolveTestNet, send },
    );
    expect(response.status).toBe(200);
    expect(calls).toEqual([`${PUBLIC_BASE}/chat/completions`, `${PUBLIC_BASE}/v2`]);
  });

  it("follows a same-origin redirect on a private endpoint the account allows", async () => {
    const response = await guardedFetch(
      `${origin}/to-answer`,
      { method: "POST", body: "{}" },
      { allowPrivateNetwork: true },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, path: "/answer" });
  });

  it("changes the method on a redirect as the Fetch standard does", async () => {
    const calls: { url: string; method: string; body: string | null }[] = [];
    const send = vi.fn(
      async ({ href: url }: URL, _addresses: readonly string[], init: RequestInit) => {
        calls.push({ url, method: String(init.method), body: (init.body as string) ?? null });
        if (url.endsWith("/put")) {
          return new Response(null, {
            status: 302,
            headers: { location: `${PUBLIC_BASE}/put-moved` },
          });
        }
        if (url.endsWith("/put-moved")) {
          return new Response(null, { status: 303, headers: { location: `${PUBLIC_BASE}/done` } });
        }
        return new Response("{}", { status: 200 });
      },
    );
    const response = await guardedFetch(
      `${PUBLIC_BASE}/put`,
      { method: "PUT", body: '{"a":1}' },
      { allowPrivateNetwork: false, resolveHost: resolveTestNet, send },
    );
    expect(response.status).toBe(200);
    expect(calls).toEqual([
      { url: `${PUBLIC_BASE}/put`, method: "PUT", body: '{"a":1}' },
      { url: `${PUBLIC_BASE}/put-moved`, method: "PUT", body: '{"a":1}' },
      { url: `${PUBLIC_BASE}/done`, method: "GET", body: null },
    ]);
  });

  it("gives up after five hops", async () => {
    await expect(
      guardedFetch(`${origin}/to-loop`, { method: "GET" }, { allowPrivateNetwork: true }),
    ).rejects.toThrow("Too many redirects.");
  });
});
