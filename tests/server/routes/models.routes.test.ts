import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { generateToken } from "@groot/core/utils/jwt.utils";
import { hashPassword } from "@groot/core/utils/password.utils";
import {
  bots,
  db,
  modelRoles,
  models,
  providers,
  users,
  vaultItems,
  vaultValues,
} from "../../../apps/web/src/server/db";
import { setVaultBackendsForTests } from "../../../apps/web/src/server/api/vault/backends";
import { createLocalBackend } from "../../../apps/web/src/server/api/vault/backends/local";
import {
  clearStatusCache,
  forgetAppCredential,
} from "../../../apps/web/src/server/api/vault/vault.service";
import {
  clearStepUpsForTests,
  issueStepUp,
} from "../../../apps/web/src/server/api/vault/vault.stepup";
import {
  bindModelRuntime,
  FAUX_PROVIDER_ID,
  reloadModels,
  vaultCredentials,
} from "../../../apps/web/src/server/api/models/models.config";
import { bindProviderKinds } from "../../../apps/web/src/server/api/models/models.endpoint";
import { pluginProviderKinds, type AppPlugin } from "../../../apps/web/src/server/plugins";
import { definePlugin } from "../../../packages/plugin/src/index";
import { api, createTestApp } from "../helpers";
import { closeAppRuntime, openAppRuntime } from "../fixtures";

const SENTINEL = "sk-sentinel-Qz81LmWw";
const PASSWORD = "owner-password-models";

let server: Server;
let endpoint: string;
let seen: { path: string; auth?: string }[] = [];
let listed = ["model-a", "model-b"];
let completions: { method: string; model: string }[] = [];

const SSE_CHUNKS = [
  {
    id: "chatcmpl-1",
    object: "chat.completion.chunk",
    created: 1,
    model: "model-a",
    choices: [{ index: 0, delta: { role: "assistant", content: "OK" }, finish_reason: null }],
  },
  {
    id: "chatcmpl-1",
    object: "chat.completion.chunk",
    created: 1,
    model: "model-a",
    choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  },
];

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push({
      path: req.url ?? "",
      ...(req.headers.authorization ? { auth: req.headers.authorization } : {}),
    });
    if (req.headers.authorization !== `Bearer ${SENTINEL}`) {
      res.writeHead(401).end("{}");
      return;
    }
    if (req.url === "/v1/models") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: listed.map((id) => ({ id })) }));
      return;
    }
    if (req.url === "/redirect/models") {
      res.writeHead(302, { location: "http://169.254.169.254/" }).end();
      return;
    }
    if (req.url === "/redirect/chat/completions") {
      res.writeHead(302, { location: "/v1/chat/completions" }).end();
      return;
    }
    if (req.url === "/metadata-redirect/chat/completions") {
      res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" }).end();
      return;
    }
    if (req.url === "/v1/chat/completions") {
      if (req.method !== "POST") {
        res.writeHead(405).end();
        return;
      }
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        completions.push({
          method: req.method ?? "",
          model: String(JSON.parse(Buffer.concat(chunks).toString("utf8")).model),
        });
        res.writeHead(200, { "content-type": "text/event-stream" });
        for (const chunk of SSE_CHUNKS) res.write(`data: ${JSON.stringify(chunk)}\n\n`);
        res.write("data: [DONE]\n\n");
        res.end();
      });
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const app = createTestApp();
let token: string;
let user: { id: number; email: string };

beforeAll(async () => {
  const [row] = await db
    .insert(users)
    .values({
      email: "models-owner@example.com",
      password: await hashPassword(PASSWORD),
      name: "O",
    })
    .returning();
  user = { id: row!.id, email: row!.email };
  token = await generateToken({ userId: user.id, email: user.email });
});

beforeEach(async () => {
  await db.delete(vaultValues);
  const backend = createLocalBackend();
  setVaultBackendsForTests(new Map([["local", backend]]));
  clearStatusCache();
  clearStepUpsForTests();
  forgetAppCredential();
  seen = [];
  listed = ["model-a", "model-b"];
  bindModelRuntime(await openAppRuntime());
});

afterEach(async () => {
  vi.unstubAllEnvs();
  bindProviderKinds(undefined);
  bindModelRuntime(undefined);
  await closeAppRuntime();
  await db.delete(bots);
  await db.delete(modelRoles);
  const ours = await db.select().from(providers);
  for (const row of ours.filter((p) => p.id !== FAUX_PROVIDER_ID)) {
    await db.delete(providers).where(eq(providers.id, row.id));
  }
  await db.delete(vaultItems);
});

// oxlint-disable-next-line typescript/no-explicit-any
type Data = any;

function call(
  path: string,
  init: { method?: string; json?: unknown; stepUp?: string; headers?: Record<string, string> } = {},
) {
  return api<Data>(app, `/api/v1${path}`, {
    method: init.method ?? "GET",
    token,
    ...(init.json !== undefined ? { json: init.json } : {}),
    headers: { ...(init.stepUp ? { "X-Vault-Step-Up": init.stepUp } : {}), ...init.headers },
  });
}

async function stepUp(): Promise<string> {
  return issueStepUp(user.id).token;
}

const connection = {
  kind: "openai-chat",
  apiKey: SENTINEL,
  allowPrivateNetwork: true,
};

async function createAccount(stepUpToken: string, extra: Record<string, unknown> = {}) {
  return call("/models/providers", {
    method: "POST",
    stepUp: stepUpToken,
    json: { ...connection, baseUrl: endpoint, name: "Local", models: ["model-a"], ...extra },
  });
}

async function assertNoSentinel(): Promise<void> {
  const dumps = [
    JSON.stringify(await db.select().from(providers)),
    JSON.stringify(await db.select().from(models)),
    JSON.stringify(await db.select().from(vaultItems)),
    JSON.stringify(await db.select().from(vaultValues)),
    JSON.stringify((await call("/models/providers")).body),
    JSON.stringify((await call("/models")).body),
  ];
  for (const dump of dumps) expect(dump).not.toContain(SENTINEL);
}

describe("models routes", () => {
  it("discovers without saving, then creates an account with step-up", async () => {
    const found = await call("/models/discover", {
      method: "POST",
      stepUp: await stepUp(),
      json: { ...connection, baseUrl: endpoint },
    });
    expect(found.status).toBe(200);
    expect(found.body.data.models.map((m: Data) => m.upstreamId)).toEqual(["model-a", "model-b"]);
    expect(await db.$count(providers, eq(providers.name, "Local"))).toBe(0);

    expect((await createAccount("")).status).toBe(403);
    const created = await createAccount(await stepUp());
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({
      name: "Local",
      kind: "openai-chat",
      status: "ok",
      credential: { hint: "sk-…LmWw", backend: "local" },
      models: [
        expect.objectContaining({ upstreamId: "model-a", enabled: true, source: "discovered" }),
      ],
    });
    const [item] = await db.select().from(vaultItems);
    expect(item).toMatchObject({ audience: "app", kind: "api_key" });
    expect(JSON.parse(item!.hostsJson)).toEqual([new URL(endpoint).host]);
    await assertNoSentinel();
  });

  it("says Claude plan models need the claude-code plugin while it is off", async () => {
    const created = await call("/models/providers", {
      method: "POST",
      stepUp: await stepUp(),
      json: { kind: "claude-plan", allowPrivateNetwork: false, models: [] },
    });
    const checked = await call(`/models/providers/${created.body.data.id}/refresh`, {
      method: "POST",
    });
    expect(checked.status).toBe(400);
    expect(checked.body.error?.message).toBe(
      "Claude plan models need the claude-code plugin: add claude-code to PLUGINS and restart.",
    );
  });

  it("connects a Claude plan with no models until Claude Code can list them", async () => {
    vi.stubEnv("PLUGINS", "claude-code");
    const found = await call("/models/discover", {
      method: "POST",
      stepUp: await stepUp(),
      json: { kind: "claude-plan", allowPrivateNetwork: false },
    });
    expect(found.status).toBe(200);
    expect(found.body.data.models).toEqual([]);
    const created = await call("/models/providers", {
      method: "POST",
      stepUp: await stepUp(),
      json: { kind: "claude-plan", allowPrivateNetwork: false, models: [] },
    });
    expect(created.status).toBe(201);
    expect(created.body.data.models).toEqual([]);
    const checked = await call(`/models/providers/${created.body.data.id}/refresh`, {
      method: "POST",
    });
    expect(checked.status).toBe(400);
    expect(checked.body.error?.message).toMatch(/no sandbox/i);
  });

  it("sets and clears the Claude plan's max turns without step-up, for that account only", async () => {
    const plan = (
      await call("/models/providers", {
        method: "POST",
        stepUp: await stepUp(),
        json: { kind: "claude-plan", allowPrivateNetwork: false, models: [] },
      })
    ).body.data;
    const set = await call(`/models/providers/${plan.id}`, {
      method: "PATCH",
      headers: { "If-Match": String(plan.version) },
      json: { maxTurns: 250 },
    });
    expect(set.status).toBe(200);
    expect(set.body.data.settings).toMatchObject({ maxTurns: 250 });
    const tooMany = await call(`/models/providers/${plan.id}`, {
      method: "PATCH",
      headers: { "If-Match": String(set.body.data.version) },
      json: { maxTurns: 1_001 },
    });
    expect(tooMany.status).toBe(400);
    const unlimited = await call(`/models/providers/${plan.id}`, {
      method: "PATCH",
      headers: { "If-Match": String(set.body.data.version) },
      json: { maxTurns: "unlimited" },
    });
    expect(unlimited.status).toBe(200);
    expect(unlimited.body.data.settings).toMatchObject({ maxTurns: "unlimited" });
    const cleared = await call(`/models/providers/${plan.id}`, {
      method: "PATCH",
      headers: { "If-Match": String(unlimited.body.data.version) },
      json: { maxTurns: null },
    });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data.settings.maxTurns).toBeUndefined();
    const other = (await createAccount(await stepUp())).body.data;
    const refused = await call(`/models/providers/${other.id}`, {
      method: "PATCH",
      headers: { "If-Match": String(other.version) },
      json: { maxTurns: 50 },
    });
    expect(refused.status).toBe(400);
  });

  it("puts a new account's models in the picker at once, without a restart", async () => {
    await createAccount(await stepUp());
    const listedModels = (await call("/models")).body.data.models as Data[];
    expect(listedModels.map((m) => m.name)).toContain("model-a");
    expect(listedModels.find((m) => m.name === "model-a")).toMatchObject({
      providerName: "Local",
      available: true,
    });
  });

  it("refuses a private endpoint unless the account opts in, and an http one for a public host", async () => {
    const privateOne = await call("/models/discover", {
      method: "POST",
      stepUp: await stepUp(),
      json: { ...connection, baseUrl: endpoint, allowPrivateNetwork: false },
    });
    expect(privateOne.status).toBe(400);
    expect(seen).toEqual([]);
    const plainHttp = await call("/models/discover", {
      method: "POST",
      stepUp: await stepUp(),
      json: { ...connection, baseUrl: "http://example.com/v1", allowPrivateNetwork: false },
    });
    expect(plainHttp.status).toBe(400);
    expect(plainHttp.body.error?.message).toMatch(/https/);
  });

  it("never follows a redirect", async () => {
    const response = await call("/models/discover", {
      method: "POST",
      stepUp: await stepUp(),
      json: { ...connection, baseUrl: endpoint.replace("/v1", "/redirect") },
    });
    expect(response.status).toBe(400);
    expect(response.body.error?.message).toMatch(/redirect/);
  });

  it("probes an endpoint with discover or test without step-up: no stored value goes out", async () => {
    const found = await call("/models/discover", {
      method: "POST",
      json: { ...connection, baseUrl: endpoint },
    });
    expect(found.status).toBe(200);
    const tested = await call("/models/test", {
      method: "POST",
      json: { ...connection, baseUrl: endpoint, upstreamId: "model-a" },
    });
    expect(tested.status).toBe(200);
  });

  it("replaces an account's key without step-up, but re-pointing it needs one", async () => {
    const created = (await createAccount(await stepUp())).body.data;
    const path = `/models/providers/${created.id}/connection`;
    const rekeyed = await call(path, { method: "PUT", json: { apiKey: SENTINEL } });
    expect(rekeyed.status).toBe(200);
    const moved = await call(path, {
      method: "PUT",
      json: { baseUrl: "https://elsewhere.example" },
    });
    expect(moved.status).toBe(403);
    expect(moved.body.error?.details).toEqual({ code: "step_up_required" });
  });

  it("refuses a completion to a private address unless the account allows one", async () => {
    const local = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const refused = await call("/models/test", {
      method: "POST",
      stepUp: await stepUp(),
      json: {
        kind: "openai-chat",
        apiKey: SENTINEL,
        baseUrl: `${local}/v1`,
        upstreamId: "model-a",
        allowPrivateNetwork: false,
      },
    });
    expect(refused.status).toBe(400);
    expect(refused.body.error?.message).toMatch(/private/);
  }, 30_000);

  it("refuses a saved model's completion redirected to a private address, honoring the account's flag", async () => {
    bindModelRuntime(undefined);
    await closeAppRuntime();
    bindModelRuntime(await openAppRuntime({ credentials: vaultCredentials }));
    const local = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const created = (
      await createAccount(await stepUp(), {
        baseUrl: `${local}/metadata-redirect`,
        allowPrivateNetwork: true,
        discovery: "manual",
        models: ["model-a"],
      })
    ).body.data;
    await db
      .update(providers)
      .set({ allowPrivateNetwork: false })
      .where(eq(providers.id, created.id));
    await reloadModels();
    const refused = await call("/models/test", {
      method: "POST",
      stepUp: await stepUp(),
      json: { modelId: created.models[0].id },
    });
    expect(refused.status).toBe(200);
    expect(refused.body.data.ok).toBe(false);
    expect(refused.body.data.error).toMatch(/private/);
  }, 30_000);

  it("says when the endpoint refuses the key, and refuses a Claude.ai token outright", async () => {
    const rejected = await call("/models/discover", {
      method: "POST",
      stepUp: await stepUp(),
      json: { ...connection, baseUrl: endpoint, apiKey: "sk-wrong" },
    });
    expect(rejected.status).toBe(400);
    expect(rejected.body.error?.code).toBe("key_rejected");
    const oauth = await call("/models/discover", {
      method: "POST",
      stepUp: await stepUp(),
      json: { ...connection, baseUrl: endpoint, apiKey: "sk-ant-oat01-abc" },
    });
    expect(oauth.status).toBe(400);
    expect(seen.some((s) => s.auth?.includes("sk-ant-oat"))).toBe(false);
  });

  it("renames and disables with If-Match, and 412s a stale version", async () => {
    const created = (await createAccount(await stepUp())).body.data;
    const renamed = await call(`/models/providers/${created.id}`, {
      method: "PATCH",
      headers: { "If-Match": String(created.version) },
      json: { name: "Local · Work", enabled: false },
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body.data).toMatchObject({ name: "Local · Work", enabled: false });
    const stale = await call(`/models/providers/${created.id}`, {
      method: "PATCH",
      headers: { "If-Match": String(created.version) },
      json: { name: "Again" },
    });
    expect(stale.status).toBe(412);
    const model = ((await call("/models")).body.data.models as Data[]).find(
      (m) => m.name === "model-a",
    );
    expect(model).toMatchObject({ available: false, unavailableReason: "disabled" });
  });

  it("marks a model the endpoint stopped listing, keeping its row", async () => {
    const created = (await createAccount(await stepUp())).body.data;
    listed = ["model-b"];
    const refreshed = await call(`/models/providers/${created.id}/refresh`, { method: "POST" });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.data.account.models[0]).toMatchObject({
      upstreamId: "model-a",
      missing: true,
    });
    expect(refreshed.body.data.available.map((m: Data) => m.upstreamId)).toEqual(["model-b"]);
  });

  it("connects a gateway from its URL and key alone, then adds the models it lists later", async () => {
    const origin = endpoint.replace(/\/v1$/, "");
    const found = await call("/models/discover", {
      method: "POST",
      json: { ...connection, kind: "auto", baseUrl: origin },
    });
    expect(found.status).toBe(200);
    expect(found.body.data).toMatchObject({ kind: "openai-chat", baseUrl: endpoint });

    const created = await call("/models/providers", {
      method: "POST",
      stepUp: await stepUp(),
      json: { ...connection, kind: "auto", baseUrl: origin, name: "Gateway", discovery: "follow" },
    });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({
      kind: "openai-chat",
      baseUrl: endpoint,
      discovery: "follow",
      status: "ok",
    });
    expect(created.body.data.models.map((m: Data) => m.upstreamId)).toEqual(["model-a", "model-b"]);

    listed = ["model-a", "model-c"];
    const refreshed = await call(`/models/providers/${created.body.data.id}/refresh`, {
      method: "POST",
    });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.data.account.models.map((m: Data) => [m.upstreamId, m.missing])).toEqual([
      ["model-a", false],
      ["model-b", true],
      ["model-c", false],
    ]);
    expect(refreshed.body.data.available).toEqual([]);
    await assertNoSentinel();
  });

  it("says when no model list answers at a URL given without its kind", async () => {
    const missing = await call("/models/discover", {
      method: "POST",
      json: { ...connection, kind: "auto", baseUrl: `${endpoint}/nothing-here` },
    });
    expect(missing.status).toBe(400);
    expect(missing.body.error?.message).toMatch(
      /^Couldn't find an OpenAI- or Anthropic-compatible model list/,
    );
  });

  it("suggests the models the endpoint lists that the account lacks, without touching its status", async () => {
    const created = (await createAccount(await stepUp())).body.data;
    listed = ["model-a", "model-b", "model-c"];
    const available = await call(`/models/providers/${created.id}/available`);
    expect(available.status).toBe(200);
    expect(available.body.data.models.map((m: Data) => m.upstreamId)).toEqual([
      "model-b",
      "model-c",
    ]);
    const account = ((await call("/models/providers")).body.data.accounts as Data[]).find(
      (a) => a.id === created.id,
    );
    expect(account?.checkedAt).toBe(created.checkedAt);
    const faux = ((await call("/models/providers")).body.data.accounts as Data[]).find(
      (a) => a.kind === "faux",
    );
    if (faux) {
      expect((await call(`/models/providers/${faux.id}/available`)).body.data.models).toEqual([]);
    }
  });

  it("refuses to delete a model or account in use until its bots move", async () => {
    const token1 = await stepUp();
    const created = (await createAccount(token1)).body.data;
    const modelId = created.models[0].id as string;
    await db.insert(bots).values({ name: "Uses it", modelId, conversationId: "77001" });
    await call("/models/roles", { method: "PUT", json: { chat_title: modelId } });

    const refused = await call(`/models/providers/${created.id}`, {
      method: "DELETE",
      stepUp: token1,
    });
    expect(refused.status).toBe(409);
    expect(JSON.stringify(refused.body)).toContain("Uses it");
    expect((await call(`/models/${modelId}`, { method: "DELETE" })).status).toBe(409);

    const moved = await call(`/models/providers/${created.id}?moveTo=test-model`, {
      method: "DELETE",
      stepUp: token1,
    });
    expect(moved.status).toBe(200);
    expect((await db.select().from(bots))[0]?.modelId).toBe("test-model");
    expect((await db.select().from(modelRoles))[0]?.modelId).toBe("test-model");
    expect(await db.$count(vaultItems)).toBe(0);
  });

  it("moves the classifier role and the Claude plan's fallback only where they could be set", async () => {
    const token1 = await stepUp();
    const account = (await createAccount(token1)).body.data;
    const chatId = account.models[0].id as string;
    const classifier = (upstreamId: string) => ({
      providerId: account.id as string,
      upstreamId,
      name: upstreamId,
      type: "classifier",
      source: "manual",
      contextWindow: 32_000,
      maxOutputTokens: 0,
      imageInput: false,
      reasoning: false,
    });
    const [clef, jev] = await db
      .insert(models)
      .values([classifier("@cf/clef"), classifier("typesafe/jev")])
      .returning();
    const roleOf = async (role: string) =>
      (await db.select().from(modelRoles).where(eq(modelRoles.role, role)))[0]?.modelId;
    const message = (response: { body: Data }) => response.body.error?.message as string;
    expect(
      (await call("/models/roles", { method: "PUT", json: { classifier: clef!.id } })).status,
    ).toBe(200);

    const onChat = await call(`/models/${clef!.id}?moveTo=${chatId}`, { method: "DELETE" });
    expect(onChat.status).toBe(400);
    expect(message(onChat)).toBe("The classifier role needs a classifier model.");
    expect(await roleOf("classifier")).toBe(clef!.id);
    const moved = await call(`/models/${clef!.id}?moveTo=${jev!.id}`, { method: "DELETE" });
    expect(moved.status).toBe(200);
    expect(await roleOf("classifier")).toBe(jev!.id);

    await db.insert(bots).values({ name: "Uses it", modelId: chatId, conversationId: "77002" });
    const onClassifier = await call(`/models/${chatId}?moveTo=${jev!.id}`, { method: "DELETE" });
    expect(onClassifier.status).toBe(400);
    expect(message(onClassifier)).toBe("Move them to a chat model.");
    const mixed = await call(`/models/providers/${account.id}?moveTo=test-model`, {
      method: "DELETE",
      stepUp: token1,
    });
    expect(mixed.status).toBe(400);
    expect(message(mixed)).toBe("Move the classifier role to another classifier model first.");

    const plan = (
      await call("/models/providers", {
        method: "POST",
        stepUp: token1,
        json: { kind: "claude-plan", allowPrivateNetwork: false, models: [] },
      })
    ).body.data;
    const [sonnet] = await db
      .insert(models)
      .values({
        providerId: plan.id,
        upstreamId: "claude-sonnet",
        name: "Sonnet",
        type: "chat",
        source: "discovered",
        contextWindow: 200_000,
        maxOutputTokens: 64_000,
        imageInput: true,
        reasoning: true,
      })
      .returning();
    const fallback = await call(`/models/providers/${plan.id}`, {
      method: "PATCH",
      headers: { "If-Match": String(plan.version) },
      json: { fallbackModelId: chatId },
    });
    expect(fallback.status).toBe(200);
    const fallbackOf = async () =>
      JSON.parse(
        (await db.select().from(providers).where(eq(providers.id, plan.id)))[0]!.settingsJson,
      ).fallbackModelId;

    const offPi = await call(`/models/${chatId}?moveTo=${sonnet!.id}`, { method: "DELETE" });
    expect(offPi.status).toBe(400);
    expect(message(offPi)).toBe("The fallback must be a chat model that runs on pi.");
    expect(await fallbackOf()).toBe(chatId);
    expect((await db.select().from(bots))[0]?.modelId).toBe(chatId);
    const onPi = await call(`/models/${chatId}?moveTo=test-model`, { method: "DELETE" });
    expect(onPi.status).toBe(200);
    expect(await fallbackOf()).toBe("test-model");
    expect((await db.select().from(bots))[0]?.modelId).toBe("test-model");
  });

  it("asks for a new key when the endpoint's host changes", async () => {
    const token1 = await stepUp();
    const created = (await createAccount(token1)).body.data;
    const moved = await call(`/models/providers/${created.id}/connection`, {
      method: "PUT",
      stepUp: token1,
      json: { baseUrl: endpoint.replace("127.0.0.1", "localhost") },
    });
    expect(moved.status).toBe(400);
    expect(moved.body.error?.message).toMatch(/new endpoint/);
  });

  it("sets roles and reports which are fallbacks; a classifier role needs a classifier", async () => {
    const created = (await createAccount(await stepUp())).body.data;
    const modelId = created.models[0].id as string;
    const set = await call("/models/roles", { method: "PUT", json: { chat_title: modelId } });
    expect(set.status).toBe(200);
    expect(set.body.data.roles.chat_title).toEqual({ modelId, fallback: false });
    expect(set.body.data.roles.vision.fallback).toBe(true);
    const wrong = await call("/models/roles", { method: "PUT", json: { classifier: modelId } });
    expect(wrong.status).toBe(400);
    const reset = await call("/models/roles", { method: "PUT", json: { chat_title: null } });
    expect(reset.body.data.roles.chat_title.fallback).toBe(true);
  });

  it("adds, edits and deletes a model by hand", async () => {
    const created = (await createAccount(await stepUp())).body.data;
    const added = await call(`/models/providers/${created.id}/models`, {
      method: "POST",
      json: { upstreamId: "custom-x", name: "Custom X", overrides: { contextWindow: 32_000 } },
    });
    expect(added.status).toBe(201);
    expect(added.body.data).toMatchObject({
      name: "Custom X",
      contextWindow: 32_000,
      source: "manual",
    });
    const edited = await call(`/models/${added.body.data.id}`, {
      method: "PATCH",
      json: { enabled: false, overrides: { imageInput: true } },
    });
    expect(edited.body.data).toMatchObject({ enabled: false, imageInput: true });
    expect((await call(`/models/${added.body.data.id}`, { method: "DELETE" })).status).toBe(200);
  });

  it("keeps an account's max turns when its connection is edited, and stores no key for a kind that takes none", async () => {
    const rules = (connectionless: boolean): AppPlugin =>
      definePlugin({
        id: "tiny-kind",
        surface: {
          providerKinds: [{ kind: "openai-chat", connectionless, maxTurns: true }],
        },
      });
    const turnsPlugin = rules(false);
    bindProviderKinds(pluginProviderKinds([turnsPlugin], [turnsPlugin]));
    const token = await stepUp();
    const created = (await createAccount(token)).body.data;
    const turns = await call(`/models/providers/${created.id}`, {
      method: "PATCH",
      headers: { "If-Match": String(created.version) },
      json: { maxTurns: 40 },
    });
    expect(turns.status).toBe(200);
    const edited = await call(`/models/providers/${created.id}/connection`, {
      method: "PUT",
      stepUp: token,
      json: { settings: {} },
    });
    expect(edited.status).toBe(200);
    expect(edited.body.data.settings).toMatchObject({ maxTurns: 40 });

    const keyless = rules(true);
    bindProviderKinds(pluginProviderKinds([keyless], [keyless]));
    const keyed = await call("/models/providers", {
      method: "POST",
      stepUp: await stepUp(),
      json: {
        kind: "openai-chat",
        apiKey: SENTINEL,
        allowPrivateNetwork: false,
        discovery: "manual",
        models: ["model-a"],
      },
    });
    expect(keyed.status).toBe(400);
    expect(keyed.body.error?.message).toBe("The OpenAI Chat account takes no key.");
    const keylessAccount = await call("/models/providers", {
      method: "POST",
      stepUp: await stepUp(),
      json: {
        kind: "openai-chat",
        allowPrivateNetwork: false,
        discovery: "manual",
        models: ["model-a"],
      },
    });
    expect(keylessAccount.status).toBe(201);
    const [saved] = await db
      .select()
      .from(providers)
      .where(eq(providers.id, keylessAccount.body.data.id));
    expect(saved?.credentialItemId).toBeNull();
  });

  it("gives a provider kind the rules its plugin declares, without the core naming it", async () => {
    const gemini = { kind: "gemini", allowPrivateNetwork: false, models: [] };
    const create = async () =>
      call("/models/providers", { method: "POST", stepUp: await stepUp(), json: gemini });
    const keyed = await create();
    expect(keyed.status).toBe(400);
    expect(keyed.body.error?.message).toBe("Enter the API key.");

    const kindPlugin: AppPlugin = definePlugin({
      id: "tiny-kind",
      surface: {
        providerKinds: [
          {
            kind: "gemini",
            connectionless: true,
            singleAccount: true,
            maxTurns: true,
            listModels: async () => [
              {
                upstreamId: "tiny-1",
                name: "Tiny 1",
                type: "chat",
                contextWindow: 8_000,
                maxOutputTokens: 1_000,
                imageInput: false,
                reasoning: false,
                compat: null,
                known: false,
              },
            ],
          },
        ],
      },
    });
    bindProviderKinds(pluginProviderKinds([kindPlugin], [kindPlugin]));

    const account = await create();
    expect(account.status).toBe(201);
    expect(account.body.data).toMatchObject({ kind: "gemini", baseUrl: null, models: [] });
    const second = await create();
    expect(second.status).toBe(409);
    expect(second.body.error?.message).toBe("There is already a Gemini account.");
    const turns = await call(`/models/providers/${account.body.data.id}`, {
      method: "PATCH",
      headers: { "If-Match": String(account.body.data.version) },
      json: { maxTurns: 40 },
    });
    expect(turns.status).toBe(200);
    expect(turns.body.data.settings).toMatchObject({ maxTurns: 40 });
    const refreshed = await call(`/models/providers/${account.body.data.id}/refresh`, {
      method: "POST",
    });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.data.account.models.map((m: Data) => m.name)).toEqual(["Tiny 1"]);

    bindProviderKinds(pluginProviderKinds([kindPlugin], []));
    const off = await call(`/models/providers/${account.body.data.id}/refresh`, {
      method: "POST",
    });
    expect(off.status).toBe(400);
    expect(off.body.error?.message).toBe(
      "Gemini models need the tiny-kind plugin: add tiny-kind to PLUGINS and restart.",
    );
  });

  it("rejects unknown fields", async () => {
    const response = await call("/models/discover", {
      method: "POST",
      stepUp: await stepUp(),
      json: { ...connection, baseUrl: endpoint, extra: true },
    });
    expect(response.status).toBe(400);
  });
});
