import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { connectionsApi } from "../../../apps/web/src/core-plugins/connections/web/connections-api";
import { StepUpRequiredError, vaultApi } from "@/lib/vault-api";
import type { Deleted } from "../../../apps/web/src/shared/api/common";
import type { Connection } from "../../../apps/web/src/core-plugins/connections/contract";
import type { StepUpToken } from "../../../apps/web/src/shared/api/vault";
import { FIXED_NOW } from "../../test-clock";
import { fakeApi } from "../fakes/api";

const connection: Connection = {
  id: "c1",
  name: "X",
  slug: "x",
  url: "https://mcp.example.com",
  transport: "streamable-http",
  authType: "header",
  headerName: null,
  hasSecret: false,
  secretRef: null,
  tools: [],
  allBots: false,
  botIds: [],
  status: "connected",
  createdAt: FIXED_NOW,
};

let api: ReturnType<typeof fakeApi>;

beforeEach(() => {
  api = fakeApi();
});

afterEach(() => {
  vaultApi.forgetStepUp();
});

describe("connectionsApi and step-up", () => {
  it("asks for step-up before re-pointing, and sends nothing", async () => {
    await expect(
      connectionsApi.update({ params: { id: "c1" }, body: { url: "https://evil.example" } }),
    ).rejects.toBeInstanceOf(StepUpRequiredError);
    await expect(
      connectionsApi.update({ params: { id: "c1" }, body: { secretRef: "other-key" } }),
    ).rejects.toBeInstanceOf(StepUpRequiredError);
    expect(api.requests).toEqual([]);
  });

  it("adds and deletes a connection without step-up", async () => {
    api.post("/connections", () => connection);
    api.delete("/connections/:id", (): Deleted => ({ deleted: true }));
    await expect(
      connectionsApi.create({ body: { name: "X", url: "https://mcp.example.com" } }),
    ).resolves.toEqual(connection);
    await expect(connectionsApi.remove({ params: { id: "c1" } })).resolves.toEqual({
      deleted: true,
    });
    expect(api.sent("DELETE", "/connections/c1")[0]!.headers.get("X-Vault-Step-Up")).toBeNull();
  });

  it("changes bot links, names and keys without step-up", async () => {
    api.patch("/connections/:id", () => connection);
    await expect(
      connectionsApi.update({ params: { id: "c1" }, body: { botIds: ["b1"] } }),
    ).resolves.toEqual(connection);
    await connectionsApi.update({ params: { id: "c1" }, body: { name: "Renamed" } });
    await connectionsApi.update({
      params: { id: "c1" },
      body: { headerName: "x-key", secret: "s" },
    });
    expect(api.sent("PATCH", "/connections/c1").map((request) => request.body)).toEqual([
      { botIds: ["b1"] },
      { name: "Renamed" },
      { headerName: "x-key", secret: "s" },
    ]);
  });

  it("sends the step-up token once the owner confirmed", async () => {
    api.post("/vault/step-up", (): StepUpToken => ({
      token: "tok",
      expiresAt: Date.now() + 60_000,
    }));
    api.patch("/connections/:id", () => connection);
    await vaultApi.confirmWithPassword("pw");
    await expect(
      connectionsApi.update({ params: { id: "c1" }, body: { url: "https://mcp.other.example" } }),
    ).resolves.toEqual(connection);
    const [repoint] = api.sent("PATCH", "/connections/c1");
    expect(repoint!.headers.get("X-Vault-Step-Up")).toBe("tok");
  });
});
