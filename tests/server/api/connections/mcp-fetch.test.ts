import { describe, expect, it } from "vite-plus/test";
import type { HopResponse, PinnedFetch } from "../../../../packages/agent/src/node/outbound";
import { mcpFetch } from "../../../../apps/web/src/core-plugins/connections/server/mcp-fetch";

function redirectingTo(location: string): { sent: string[]; send: PinnedFetch } {
  const sent: string[] = [];
  const send: PinnedFetch = async (url): Promise<HopResponse> => {
    sent.push(url.href);
    return {
      status: 302,
      statusText: "Found",
      ok: false,
      url: url.href,
      headers: { get: (name) => (name === "location" ? location : null) },
      body: null,
    };
  };
  return { sent, send };
}

describe("mcpFetch", () => {
  it("refuses a sign-in redirect to a private address instead of following it", async () => {
    const { sent, send } = redirectingTo("https://169.254.169.254/latest/meta-data");
    const fetch = mcpFetch({ allowPrivateNetwork: false, secretHeader: null }, send);

    await expect(
      fetch("https://93.184.216.34/.well-known/oauth-authorization-server", {}),
    ).rejects.toMatchObject({ reason: "private" });
    expect(sent).toEqual(["https://93.184.216.34/.well-known/oauth-authorization-server"]);
  });

  it("drops the authorization and the connection's own secret header when a redirect leaves the server", async () => {
    const seen: Array<[string, string | null, string | null]> = [];
    const send: PinnedFetch = async (url, _addresses, init) => {
      const headers = new Headers(init.headers);
      seen.push([url.href, headers.get("x-api-key"), headers.get("authorization")]);
      const first = seen.length === 1;
      return {
        status: first ? 302 : 200,
        statusText: first ? "Found" : "OK",
        ok: !first,
        url: url.href,
        headers: {
          get: (name) => (first && name === "location" ? "https://93.184.216.35/" : null),
        },
        body: null,
      };
    };
    const fetch = mcpFetch({ allowPrivateNetwork: false, secretHeader: "X-API-Key" }, send);

    await fetch("https://93.184.216.34/sse", {
      headers: { "X-API-Key": "sk-secret", Authorization: "Bearer at-secret" },
    });

    expect(seen).toEqual([
      ["https://93.184.216.34/sse", "sk-secret", "Bearer at-secret"],
      ["https://93.184.216.35/", null, null],
    ]);
  });

  it("drops Authorization when secretHeader is Authorization and a redirect leaves the server", async () => {
    const seen: Array<[string, string | null]> = [];
    const send: PinnedFetch = async (url, _addresses, init) => {
      const headers = new Headers(init.headers);
      seen.push([url.href, headers.get("authorization")]);
      const first = seen.length === 1;
      return {
        status: first ? 302 : 200,
        statusText: first ? "Found" : "OK",
        ok: !first,
        url: url.href,
        headers: {
          get: (name) => (first && name === "location" ? "https://93.184.216.35/" : null),
        },
        body: null,
      };
    };
    const fetch = mcpFetch({ allowPrivateNetwork: false, secretHeader: "Authorization" }, send);

    await fetch("https://93.184.216.34/mcp", {
      headers: { Authorization: "Bearer sk-key" },
    });

    expect(seen).toEqual([
      ["https://93.184.216.34/mcp", "Bearer sk-key"],
      ["https://93.184.216.35/", null],
    ]);
  });

  it("hands a manual-redirect request its redirect unfollowed", async () => {
    const { sent, send } = redirectingTo("http://169.254.169.254/latest/meta-data");
    const fetch = mcpFetch({ allowPrivateNetwork: false, secretHeader: null }, send);

    const response = await fetch("https://93.184.216.34/mcp", { redirect: "manual" });

    expect(response.status).toBe(302);
    expect(sent).toEqual(["https://93.184.216.34/mcp"]);
  });
});
