import { describe, expect, it } from "vite-plus/test";
import type { HopResponse, PinnedFetch } from "../../../../packages/agent/src/node/outbound";
import { mcpFetch } from "../../../../apps/web/src/server/api/connections/mcp-fetch";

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
    const fetch = mcpFetch(false, send);

    await expect(
      fetch("https://93.184.216.34/.well-known/oauth-authorization-server", {}),
    ).rejects.toMatchObject({ reason: "private" });
    expect(sent).toEqual(["https://93.184.216.34/.well-known/oauth-authorization-server"]);
  });

  it("hands a manual-redirect request its redirect unfollowed", async () => {
    const { sent, send } = redirectingTo("http://169.254.169.254/latest/meta-data");
    const fetch = mcpFetch(false, send);

    const response = await fetch("https://93.184.216.34/mcp", { redirect: "manual" });

    expect(response.status).toBe(302);
    expect(sent).toEqual(["https://93.184.216.34/mcp"]);
  });
});
