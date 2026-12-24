import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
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
import { signSessionToken } from "@groot/core/session/token";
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

const ANTHROPIC_EVENTS = [
  {
    type: "message_start",
    message: {
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "claude",
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    },
  },
  { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
  { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "OK" } },
  { type: "content_block_stop", index: 0 },
  {
    type: "message_delta",
    delta: { stop_reason: "end_turn", stop_sequence: null },
    usage: { output_tokens: 1 },
  },
  { type: "message_stop" },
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
  token = await signSessionToken({ userId: user.id, email: user.email });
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
  it("discovers without saving, then creates an account without step-up", async () => {
    const found = await call("/models/discover", {
      method: "POST",
      stepUp: await stepUp(),
      json: { ...connection, baseUrl: endpoint },
    });
    expect(found.status).toBe(200);
    expect(found.body.data.models.map((m: Data) => m.upstreamId)).toEqual(["model-a", "model-b"]);
    expect(await db.$count(providers, eq(providers.name, "Local"))).toBe(0);

    const created = await createAccount("");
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
    expect(oauth.body.error?.message).toBe(
      "That is a Claude.ai sign-in token, not an API key. tiny-agents never stores it: use an Anthropic API key.",
    );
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

  it("connects tiny-ai-gateway without a key, and calls an alias of Claude on the Messages API", async () => {
    const calls: { path: string; headers: IncomingHttpHeaders; model?: string }[] = [];
    const entry = (id: string, upstream: string, format: string) => ({
      id,
      object: "model",
      owned_by: id === upstream ? upstream.split("/")[0] : "tiny-ai-gateway",
      format,
      upstream,
    });
    const gateway = createServer(async (req, res) => {
      const call: (typeof calls)[number] = { path: req.url ?? "", headers: req.headers };
      calls.push(call);
      if (req.url === "/v1/models") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            data: [
              entry("smart", "anthropic/claude-haiku-4-5", "anthropic"),
              entry("wise", "anthropic/claude-haiku-4-5", "anthropic"),
              entry("openai/gpt-5", "openai/gpt-5", "openai"),
            ],
          }),
        );
        return;
      }
      if (req.method !== "POST") {
        res.writeHead(404).end();
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      call.model = String(JSON.parse(Buffer.concat(chunks).toString("utf8")).model);
      res.writeHead(200, { "content-type": "text/event-stream" });
      for (const event of ANTHROPIC_EVENTS) {
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      }
      res.end();
    });
    await new Promise<void>((resolve) => gateway.listen(0, "127.0.0.1", resolve));
    try {
      const root = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;
      const created = await call("/models/providers", {
        method: "POST",
        json: {
          kind: "auto",
          baseUrl: root,
          allowPrivateNetwork: true,
          name: "Gateway",
          models: ["smart"],
        },
      });
      expect(created.status).toBe(201);
      expect(created.body.data).toMatchObject({
        kind: "tiny-ai-gateway",
        baseUrl: root,
        credential: null,
        models: [{ upstreamId: "smart", compat: { api: "anthropic-messages" } }],
      });

      const added = await call(`/models/providers/${created.body.data.id}/models`, {
        method: "POST",
        json: { upstreamId: "wise" },
      });
      expect(added.body.data.compat).toMatchObject({ api: "anthropic-messages" });

      calls.length = 0;
      const tested = await call("/models/test", {
        method: "POST",
        json: { modelId: added.body.data.id },
      });
      expect(tested.body.data).toMatchObject({ ok: true });
      expect(calls.map(({ path, model }) => [path.split("?")[0], model])).toEqual([
        ["/v1/messages", "wise"],
      ]);
      expect(calls[0]!.headers["x-app-name"]).toBe("tiny-agents");
      expect(calls[0]!.headers.authorization).toBeUndefined();
      expect(calls[0]!.headers["x-api-key"]).toBeUndefined();
    } finally {
      await new Promise<void>((resolve) => gateway.close(() => resolve()));
    }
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
    });
    expect(moved.status).toBe(200);
    expect((await db.select().from(bots))[0]?.modelId).toBe("test-model");
    expect((await db.select().from(modelRoles))[0]?.modelId).toBe("test-model");
    expect(await db.$count(vaultItems)).toBe(0);
  });

  it("moves the classifier role to a classifier or chat model, and bots only to a chat model", async () => {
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

    const movedToClassifier = await call(`/models/${clef!.id}?moveTo=${jev!.id}`, {
      method: "DELETE",
    });
    expect(movedToClassifier.status).toBe(200);
    expect(await roleOf("classifier")).toBe(jev!.id);

    await db.insert(bots).values({ name: "Uses it", modelId: chatId, conversationId: "77002" });
    const onClassifier = await call(`/models/${chatId}?moveTo=${jev!.id}`, { method: "DELETE" });
    expect(onClassifier.status).toBe(400);
    expect(message(onClassifier)).toBe("Move them to a chat model.");

    const movedAccount = await call(`/models/providers/${account.id}?moveTo=test-model`, {
      method: "DELETE",
      stepUp: token1,
    });
    expect(movedAccount.status).toBe(200);
    expect((await db.select().from(bots))[0]?.modelId).toBe("test-model");
    expect(await roleOf("classifier")).toBe("test-model");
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

  it("sets roles and reports fallbacks; classifier accepts chat or classifier, other roles need chat", async () => {
    const created = (await createAccount(await stepUp())).body.data;
    const modelId = created.models[0].id as string;
    const [jev] = await db
      .insert(models)
      .values([
        {
          providerId: created.id as string,
          upstreamId: "typesafe/jev",
          name: "Jev",
          type: "classifier",
          source: "manual",
          contextWindow: 32_000,
          maxOutputTokens: 0,
          imageInput: false,
          reasoning: false,
        },
      ])
      .returning();
    const set = await call("/models/roles", {
      method: "PUT",
      json: { chat_title: modelId, classifier: modelId },
    });
    expect(set.status).toBe(200);
    expect(set.body.data.roles.chat_title).toEqual({ modelId, fallback: false });
    expect(set.body.data.roles.classifier).toEqual({ modelId, fallback: false });
    expect(set.body.data.roles.vision.fallback).toBe(true);
    const wrong = await call("/models/roles", { method: "PUT", json: { chat_title: jev!.id } });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error?.message).toBe("Pick a chat model.");
    const reset = await call("/models/roles", {
      method: "PUT",
      json: { chat_title: null, classifier: null },
    });
    expect(reset.body.data.roles.chat_title.fallback).toBe(true);
    expect(reset.body.data.roles.classifier.fallback).toBe(true);
    expect(reset.body.data.roles.classifier.modelId).toBeTruthy();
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

  it("refuses the removed Claude plan kind", async () => {
    const response = await call("/models/providers", {
      method: "POST",
      stepUp: await stepUp(),
      json: { kind: "claude-plan", allowPrivateNetwork: false, models: [] },
    });
    expect(response.status).toBe(400);
    expect(await db.$count(providers, eq(providers.kind, "claude-plan"))).toBe(0);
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
