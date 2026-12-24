import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { eq, ne } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";
import { db, kv, models, providers } from "../../../apps/web/src/server/db";
import {
  createAccount,
  deleteAccount,
  GATEWAY_DELETED,
} from "../../../apps/web/src/server/api/models/models.service";
import { createAccountSchema } from "../../../apps/web/src/server/api/models/models.schema";
import { connectTailnetGateway } from "../../../apps/web/src/server/api/models/models.tailnet";

let server: Server;
let baseUrl: string;
let listed: string[] = [];
let apps: (string | string[] | undefined)[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    apps.push(req.headers["x-app-name"]);
    res
      .writeHead(200)
      .end(JSON.stringify({ data: listed.map((id) => ({ id, owned_by: "tiny-ai-gateway" })) }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  listed = ["smart", "openai/gpt-5"];
  apps = [];
});

afterEach(async () => {
  await db.delete(providers).where(ne(providers.kind, "faux"));
  await db.delete(kv).where(eq(kv.key, GATEWAY_DELETED));
});

const keyless = async () => ({ baseUrl, keyless: true });
const own = () => db.select().from(providers).where(ne(providers.kind, "faux"));

describe("connecting the tailnet's tiny-ai-gateway", () => {
  it("connects it with every model it lists when no provider is set, naming the app", async () => {
    expect(await connectTailnetGateway(keyless)).toBe(true);
    const [account] = await own();
    expect(account).toMatchObject({
      name: "tiny-ai-gateway",
      kind: "tiny-ai-gateway",
      baseUrl,
      discovery: "follow",
      allowPrivateNetwork: true,
      credentialItemId: null,
      status: "ok",
    });
    const rows = await db.select().from(models).where(eq(models.providerId, account!.id));
    expect(rows.map((row) => row.upstreamId).sort()).toEqual(["openai/gpt-5", "smart"]);
    expect(new Set(apps)).toEqual(new Set(["tiny-agents"]));
    expect(await connectTailnetGateway(keyless)).toBe(false);
    expect(await own()).toHaveLength(1);
  });

  it("leaves the owner's own provider as the only one", async () => {
    await createAccount(
      createAccountSchema.parse({
        kind: "openai-chat",
        baseUrl: "https://llm.example.com/v1",
        allowPrivateNetwork: true,
        discovery: "manual",
        models: ["mine"],
      }),
    );
    expect(await connectTailnetGateway(keyless)).toBe(false);
    expect((await own()).map((row) => row.kind)).toEqual(["openai-chat"]);
  });

  it("does not bring back a gateway the owner deleted", async () => {
    await connectTailnetGateway(keyless);
    const [account] = await own();
    await deleteAccount(account!.id, undefined);
    expect(await connectTailnetGateway(keyless)).toBe(false);
    expect(await own()).toEqual([]);
  });

  it.each([
    ["wants a key", async () => ({ baseUrl, keyless: false }), ["smart"]],
    ["lists no models", keyless, []],
    ["is not there", async () => undefined, ["smart"]],
  ])("adds nothing when the gateway %s", async (_, search, models) => {
    listed = models;
    expect(await connectTailnetGateway(search)).toBe(false);
    expect(await own()).toEqual([]);
  });
});
