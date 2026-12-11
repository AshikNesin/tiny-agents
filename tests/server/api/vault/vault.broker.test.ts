import { beforeEach, describe, expect, it } from "vite-plus/test";
import type { VaultUse } from "../../../../packages/agent/src/vault";
import { setVaultBackendsForTests } from "../../../../apps/web/src/server/api/vault/backends";
import { createLocalBackend } from "../../../../apps/web/src/server/api/vault/backends/local";
import { createItem } from "../../../../apps/web/src/server/api/vault/vault.admin.service";
import type { ChatReader } from "../../../../apps/web/src/server/api/bots/bots.owner";
import { createVaultBroker } from "../../../../apps/web/src/server/api/vault/vault.broker";
import { createItemSchema } from "../../../../apps/web/src/server/api/vault/vault.schema";
import { clearStatusCache } from "../../../../apps/web/src/server/api/vault/vault.service";
import { assistants, db } from "../../../../apps/web/src/server/db";
import { createTestApp, signIn } from "../../helpers";
import { resetAppTables, seedBot, whileTableIsMissing } from "../../fixtures";

const local = createLocalBackend();

beforeEach(async () => {
  await resetAppTables();
  clearStatusCache();
  setVaultBackendsForTests(new Map([["local", local]]));
  await createItem(
    createItemSchema.parse({
      kind: "api_key",
      title: "Stripe",
      values: { value: "sk_live_x" },
      policy: { handle: "stripe", hosts: ["api.stripe.com"], approval: "allowed" },
    }),
  );
});

const broker = createVaultBroker(() => ({
  readChat: async () =>
    ({ messages: [{ role: "user", text: "charge it" }] }) as unknown as Awaited<
      ReturnType<ChatReader["readChat"]>
    >,
}));

const useIn = (conversation: number): VaultUse => ({
  handle: "stripe",
  tool: "http_request",
  targetKind: "host",
  target: "api.stripe.com",
  conversation,
  granted: false,
});

describe("vault broker: who is asking", () => {
  it("asks on every use, with no standing grant, when an outside assistant drives the bot", async () => {
    const bot = await seedBot();
    const { user } = await signIn(createTestApp());
    await db
      .insert(assistants)
      .values({ userId: user.id, clientId: "api_key:1", botId: bot.id, conversationId: "424242" });

    expect(await broker.plan({ ...useIn(424_242), readOnly: true })).toMatchObject({
      approve: true,
      grantable: false,
      unattended: false,
    });
    expect(
      await broker.plan({ ...useIn(Number(bot.conversationId)), readOnly: true }),
    ).toMatchObject({ approve: false });
  });

  it("lets the owner's own chat use an allowed item without asking", async () => {
    const bot = await seedBot();
    expect(await broker.plan(useIn(Number(bot.conversationId)))).toMatchObject({
      approve: false,
      unattended: false,
    });
  });

  it("refuses an item kept from unattended use when the owner lookup fails", async () => {
    const bot = await seedBot();
    const plan = await whileTableIsMissing("bot_guests", () =>
      broker.plan(useIn(Number(bot.conversationId))),
    );
    expect(plan).toMatchObject({ refused: "refused_unattended" });
  });

  it("refuses an item kept from unattended use in a conversation no bot owns", async () => {
    expect(await broker.plan(useIn(987_654))).toMatchObject({ refused: "refused_unattended" });
  });

  it("auto-allows Tier-1 read-only host API calls on per_conversation items while asking on writes and every_use", async () => {
    const bot = await seedBot();
    const conv = Number(bot.conversationId);
    await createItem(
      createItemSchema.parse({
        kind: "api_key",
        title: "GitHub",
        values: { value: "ghp_secret_123" },
        policy: { handle: "github", hosts: ["api.github.com"], approval: "per_conversation" },
      }),
    );
    await createItem(
      createItemSchema.parse({
        kind: "api_key",
        title: "Strict Key",
        values: { value: "sk_strict_123" },
        policy: { handle: "strict", hosts: ["api.strict.com"], approval: "every_use" },
      }),
    );

    expect(
      await broker.plan({
        handle: "github",
        tool: "http_request",
        targetKind: "host",
        target: "api.github.com",
        conversation: conv,
        granted: false,
        readOnly: true,
      }),
    ).toMatchObject({ approve: false, grantable: false });

    expect(
      await broker.plan({
        handle: "github",
        tool: "http_request",
        targetKind: "host",
        target: "api.github.com",
        conversation: conv,
        granted: false,
        readOnly: false,
      }),
    ).toMatchObject({ approve: true, grantable: true });

    expect(
      await broker.plan({
        handle: "strict",
        tool: "http_request",
        targetKind: "host",
        target: "api.strict.com",
        conversation: conv,
        granted: false,
        readOnly: true,
      }),
    ).toMatchObject({ approve: true, grantable: false });
  });
});
