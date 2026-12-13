import type { Context } from "@earendil-works/chord/context";
import { Type } from "typebox";
import {
  section,
  type JsonObject,
  type ToolExecutionApi,
  type ToolExecutionResult,
} from "@earendil-works/pi-durable";
import { z } from "zod";
import { gateApproved, type GateHooks, type GatePlan } from "../approvals";
import type { Capability } from "../capabilities";
import { durableMemo, toJson } from "../durable-json";
import { defineToolkit, tool } from "../toolkit";
import {
  hasGrant,
  VAULT_RULE,
  VAULT_TARGET_KINDS,
  vaultGrant,
  VaultError,
  VaultTargetMovedError,
  type SecretField,
  type SecretValues,
  type VaultBroker,
  type VaultCard,
  type VaultItemMeta,
  type VaultPlan,
  type VaultUse,
} from "../vault";
import { fail } from "./result";
import {
  bindVaultSecretsToProxy,
  type BoundVaultProxySession,
  type ProxyVaultBindingSpec,
  type VaultEgressProxy,
} from "./vault-proxy";

const VAULT_APPROVAL_TTL_MS = 10 * 60_000;

export const VAULT_SECTION_KEY = "vault_manifest";

const MAX_MANIFEST_ITEMS = 25;

export interface VaultToolSinks {
  fillSecret?: (
    args: {
      handle: string;
      field?: "login" | "password" | "username" | "card" | "code";
      include_totp?: boolean;
      ref?: string;
      window_class?: string;
      window_title?: string;
    },
    api: ToolExecutionApi,
    context: Context,
  ) => Promise<{ text: string; details?: JsonObject; isError?: boolean }>;
  request?: (
    args: {
      origin?: string;
      title: string;
      purpose: string;
      fields: readonly Record<string, unknown>[];
    },
    api: ToolExecutionApi,
    context: Context,
  ) => Promise<{ text: string; details?: JsonObject; isError?: boolean }>;
  capture?: (
    args: {
      handle: string;
      label: string;
      kind?: "api_key" | "login";
      triggerRef?: string;
      ref?: string;
      selector?: string;
      clipboard?: boolean;
      username?: string;
      allowedHosts?: string[];
    },
    api: ToolExecutionApi,
    context: Context,
  ) => Promise<{ text: string; details?: JsonObject; isError?: boolean }>;
}

export interface VaultToolkitOptions {
  broker?: VaultBroker;
  proxy?: VaultEgressProxy;
  sinks?: VaultToolSinks;
}

function compactItemLine(item: VaultItemMeta): string {
  const details: string[] = [item.kind];
  if (item.origins.length > 0) details.push(`→ ${item.origins.join(", ")}`);
  if (item.allowedHosts.length > 0) details.push(`→ ${item.allowedHosts.join(", ")}`);
  if (item.username) details.push(`user:${item.username}`);
  if (item.card) details.push(`${item.card.brand} ••${item.card.last4}`);
  if (item.hasTotp) details.push("totp");
  if (item.kind === "api_key" && item.approval !== "every_use") details.push("ro-auto");
  else if (item.approval === "every_use") details.push("ask");
  const hint = item.whenToUse ? ` — ${item.whenToUse}` : "";
  return `- ${item.handle} (${details.join("; ")}): ${item.label}${hint}`;
}

export function renderVaultManifest(items: readonly VaultItemMeta[]): string | undefined {
  if (items.length === 0) return undefined;
  const shown = items.slice(0, MAX_MANIFEST_ITEMS).map(compactItemLine);
  const remaining = items.length - shown.length;
  if (remaining > 0) {
    shown.push(`(+${remaining} more; call vault_list with query, tool or origin to search)`);
  }
  return [
    "Vault handles available to you (opaque handles only; never ask for or repeat raw secrets):",
    ...shown,
  ].join("\n");
}

function matchesQuery(item: VaultItemMeta, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [
    item.handle,
    item.label,
    item.kind,
    item.username ?? "",
    item.whenToUse ?? "",
    ...item.origins,
    ...item.allowedHosts,
    ...item.tools,
  ].some((field) => field.toLowerCase().includes(needle));
}

function describeItem(item: VaultItemMeta): string {
  const lines = [`- ${item.handle} (${item.kind}): ${item.label}`];
  if (item.username) lines.push(`  username: ${item.username}`);
  if (item.origins.length > 0) lines.push(`  fills on: ${item.origins.join(", ")}`);
  if (item.allowedHosts.length > 0) lines.push(`  sends to: ${item.allowedHosts.join(", ")}`);
  if (item.card) lines.push(`  card: ${item.card.brand} ending ${item.card.last4}`);
  if (item.hasTotp) lines.push("  one-time codes: yes (browser_enter_code)");
  if (item.tools.length > 0) lines.push(`  tools: ${item.tools.join(", ")}`);
  if (item.whenToUse) lines.push(`  when to use: ${item.whenToUse}`);
  return lines.join("\n");
}

export type IntendedUse = Omit<VaultUse, "granted" | "conversation">;

export interface IntendedUses {
  uses: readonly IntendedUse[];
  everyUse?: boolean;
  confine?: () => { refuse: string; reason: string } | undefined;
  card?: JsonObject;
}

const CARD_TARGET_CHARS = 20_000;

const vaultUse = z.object({
  handle: z.string(),
  tool: z.string(),
  targetKind: z.enum(VAULT_TARGET_KINDS),
  target: z.string(),
  conversation: z.number(),
  granted: z.boolean(),
});

const plannedMemo = durableMemo<VaultUse | { uses: VaultUse[] }>(
  "vault:use",
  z.union([vaultUse, z.object({ uses: z.array(vaultUse) })]),
);

async function plannedUses(api: ToolExecutionApi, context: Context): Promise<VaultUse[]> {
  const memo = await plannedMemo.read(api, context);
  return !memo ? [] : "uses" in memo ? memo.uses : [memo];
}

async function withGrants(
  intended: readonly IntendedUse[],
  api: ToolExecutionApi,
  context: Context,
): Promise<VaultUse[]> {
  const uses: VaultUse[] = [];
  for (const use of intended) {
    uses.push({
      ...use,
      conversation: Number(api.conversationId),
      granted: await hasGrant(api, vaultGrant(use.handle), context),
    });
  }
  return uses;
}

function cardOf(cards: readonly VaultCard[]): VaultCard {
  const [first] = cards;
  const card: VaultCard =
    cards.length === 1
      ? { ...first }
      : {
          handle: cards.map((c) => c.handle).join(", "),
          label: cards.map((c) => c.label).join(", "),
          kind: first.kind,
          tool: first.tool,
          target: first.target,
          ...(first.bot ? { bot: first.bot } : {}),
        };
  if (card.target.length > CARD_TARGET_CHARS) {
    card.target = `${card.target.slice(0, CARD_TARGET_CHARS)}…`;
  }
  return card;
}

export function vaultGatePlan<TArgs>(
  broker: VaultBroker,
  askWithoutUse: boolean,
  useOf: (
    args: TArgs,
    api: ToolExecutionApi,
    context: Context,
  ) => Promise<IntendedUse | IntendedUses | { refuse: string } | undefined>,
): GateHooks<TArgs> {
  return {
    async plan(args, api, context, toolAsks): Promise<GatePlan> {
      let intended: IntendedUses | { refuse: string } | undefined;
      let uses: VaultUse[] = [];
      try {
        const of = await useOf(args, api, context);
        intended = !of || "refuse" in of || "uses" in of ? of : { uses: [of] };
        if (intended && "uses" in intended) uses = await withGrants(intended.uses, api, context);
      } catch (error) {
        return {
          refuse: error instanceof Error ? error.message : safeMessage(error),
          ask: false,
        };
      }
      if (intended && "refuse" in intended) return { refuse: intended.refuse, ask: false };
      if (!intended || uses.length === 0) return { ask: askWithoutUse && toolAsks };
      await plannedMemo.keep(api, uses.length === 1 ? uses[0] : { uses }, context);
      const plans: Exclude<VaultPlan, { refused: string }>[] = [];
      for (const use of uses) {
        const plan = await broker.plan(use);
        if (plan.refused) return { refuse: plan.message, ask: false };
        plans.push(plan);
      }
      const confined = intended.confine?.();
      if (confined) {
        for (const use of uses) await broker.record(use, "refused_policy", confined.reason);
        return { refuse: confined.refuse, ask: false };
      }
      const ask =
        intended.everyUse === true ||
        plans.some((plan) => plan.approve) ||
        (toolAsks && !uses.every((use) => use.granted));
      if (!ask) return { ask: false };
      const grantable = !intended.everyUse && plans.length === 1 && plans[0].grantable;
      return {
        ask: true,
        details: {
          vault: toJson({ ...cardOf(plans.map((plan) => plan.card)), ...intended.card, grantable }),
        },
        ...(grantable ? { grant: vaultGrant(uses[0].handle) } : {}),
        expiresInMs: VAULT_APPROVAL_TTL_MS,
      };
    },
    async settled(_args, api, context, decision) {
      for (const use of await plannedUses(api, context)) await broker.record(use, decision);
    },
  };
}

const MOVED = (actual: string) =>
  `The target is now ${actual}, not the one this call was approved for. Nothing was used.`;

export async function vaultUseFromSink<T>(
  broker: VaultBroker,
  api: ToolExecutionApi,
  context: Context,
  intended: IntendedUse,
  fields: readonly SecretField[] | ((item: VaultItemMeta) => readonly SecretField[]),
  sink: (values: SecretValues, item: VaultItemMeta) => Promise<T>,
  moved: (actual: string) => string = MOVED,
): Promise<T> {
  return vaultUseAllFromSink(
    broker,
    api,
    context,
    [intended],
    fields,
    ([values], [item]) => sink(values, item),
    moved,
  );
}

export async function vaultUseAllFromSink<T>(
  broker: VaultBroker,
  api: ToolExecutionApi,
  context: Context,
  intended: readonly IntendedUse[],
  fields: readonly SecretField[] | ((item: VaultItemMeta) => readonly SecretField[]),
  sink: (values: SecretValues[], items: VaultItemMeta[]) => Promise<T>,
  moved: (actual: string) => string = MOVED,
): Promise<T> {
  const uses = await withGrants(intended, api, context);
  const planned = await plannedUses(api, context);
  const changed = uses.find((use, i) => planned[i]?.target && planned[i].target !== use.target);
  if (changed) {
    for (const use of uses) {
      await broker.record(use, "refused_origin", "target moved after planning");
    }
    throw new VaultError("refused_origin", moved(changed.target));
  }
  const approved = await gateApproved(api, context);
  const step = (index: number, values: SecretValues[], items: VaultItemMeta[]): Promise<T> =>
    index === uses.length
      ? sink(values, items)
      : broker.use({ ...uses[index], approved }, fields, (resolved, item) =>
          step(index + 1, [...values, resolved], [...items, item]),
        );
  try {
    return await step(0, [], []);
  } catch (error) {
    if (error instanceof VaultTargetMovedError) {
      throw new VaultError("refused_origin", moved(error.actual));
    }
    throw error;
  }
}

export function safeMessage(error: unknown): string {
  if (error instanceof VaultError) return error.message;
  return "The vault use failed.";
}

export function createVaultToolkit(options: VaultToolkitOptions = {}): Capability {
  const broker = options.broker;
  const proxy = options.proxy;
  const sinks = options.sinks;
  const proxySessions = new Map<number, BoundVaultProxySession>();

  const vaultTool = tool({
    name: "vault",
    label: "Used the vault",
    askLabel: "use the vault",
    summary:
      "Search handles, fill credentials, request/capture secrets, or bind API keys to the proxy",
    vault: true,
    description:
      "Unified vault tool. Actions: `search` (filter handles by query/tool/origin), " +
      "`bind` (bind permitted API key handles as proxy placeholders for the sandbox), " +
      "`fill` (fill a login, card, or 2FA code into the current browser/desktop target), " +
      "`request` (open a secure owner credential sheet), `capture` (capture a newly generated secret). " +
      VAULT_RULE,
    parameters: Type.Object({
      action: Type.Union([
        Type.Literal("search"),
        Type.Literal("bind"),
        Type.Literal("fill"),
        Type.Literal("request"),
        Type.Literal("capture"),
      ]),
      query: Type.Optional(Type.String({ maxLength: 100 })),
      tool: Type.Optional(Type.String({ maxLength: 64 })),
      origin: Type.Optional(Type.String({ maxLength: 300 })),
      handle: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
      field: Type.Optional(
        Type.Union([
          Type.Literal("login"),
          Type.Literal("password"),
          Type.Literal("username"),
          Type.Literal("card"),
          Type.Literal("code"),
        ]),
      ),
      include_totp: Type.Optional(Type.Boolean()),
      ref: Type.Optional(Type.String({ minLength: 2, maxLength: 32 })),
      window_class: Type.Optional(Type.String({ maxLength: 120 })),
      window_title: Type.Optional(Type.String({ maxLength: 200 })),
      bindings: Type.Optional(
        Type.Array(
          Type.Object({
            handle: Type.String({ minLength: 1, maxLength: 64 }),
            env: Type.String({ minLength: 1, maxLength: 64 }),
            methods: Type.Optional(Type.Array(Type.String({ maxLength: 16 }))),
            pathPrefixes: Type.Optional(Type.Array(Type.String({ maxLength: 200 }))),
          }),
          { minItems: 1, maxLength: 8 },
        ),
      ),
      title: Type.Optional(Type.String({ maxLength: 80 })),
      purpose: Type.Optional(Type.String({ maxLength: 200 })),
      fields: Type.Optional(
        Type.Array(Type.Record(Type.String(), Type.Unknown()), { maxLength: 8 }),
      ),
      label: Type.Optional(Type.String({ maxLength: 120 })),
      kind: Type.Optional(Type.Union([Type.Literal("api_key"), Type.Literal("login")])),
      triggerRef: Type.Optional(Type.String({ minLength: 2, maxLength: 32 })),
      selector: Type.Optional(Type.String({ maxLength: 300 })),
      clipboard: Type.Optional(Type.Boolean()),
      username: Type.Optional(Type.String({ maxLength: 200 })),
      allowedHosts: Type.Optional(Type.Array(Type.String({ maxLength: 253 }), { maxLength: 20 })),
    }),
    replay: "unsafe",
    execute: async (args, api, context): Promise<ToolExecutionResult> => {
      if (!broker) return fail("The vault is not configured.");
      const conversation = Number(api.conversationId);
      try {
        if (args.action === "search") {
          const listed = await broker.list({
            conversation,
            ...(args.tool ? { tool: args.tool } : {}),
            ...(args.origin ? { origin: args.origin } : {}),
          });
          const items = args.query
            ? listed.filter((item) => matchesQuery(item, args.query!))
            : listed;
          if (items.length === 0) {
            return {
              output: [
                {
                  type: "text",
                  text: "No matching vault items. Ask the owner to add one on the Vault page, or use vault(action: 'request') on a sign-in page.",
                },
              ],
            };
          }
          return {
            output: [{ type: "text", text: items.map(describeItem).join("\n") }],
            details: { handles: items.map((item) => item.handle) },
          };
        }

        if (args.action === "bind") {
          if (!proxy) return fail("Proxy-custody binding is not configured for this sandbox.");
          if (!args.bindings?.length) return fail("Provide at least one { handle, env } binding.");
          const previous = proxySessions.get(conversation);
          previous?.revokeAll();
          const specs: ProxyVaultBindingSpec[] = args.bindings.map((b) => ({
            handle: b.handle,
            env: b.env,
            ...(b.methods ? { methods: b.methods } : {}),
            ...(b.pathPrefixes ? { pathPrefixes: b.pathPrefixes } : {}),
          }));
          const session = await bindVaultSecretsToProxy({
            broker,
            proxy,
            conversation,
            bindings: specs,
            readOnly: specs.every((s) =>
              (s.methods ?? ["GET"]).every(
                (m) => m.toUpperCase() === "GET" || m.toUpperCase() === "HEAD",
              ),
            ),
          });
          proxySessions.set(conversation, session);
          return {
            output: [
              {
                type: "text",
                text: JSON.stringify({
                  bound: session.boundHandles,
                  env_vars: specs.map((s) => s.env),
                  proxy_url: proxy.url,
                }),
              },
            ],
            details: { bound: session.boundHandles, envVars: specs.map((s) => s.env) },
          };
        }

        if (args.action === "fill") {
          if (!sinks?.fillSecret) {
            return fail(
              "No fill sink is attached; use browser_fill_secret or computer_fill_secret.",
            );
          }
          if (!args.handle) return fail("handle is required for vault(action: 'fill').");
          const res = await sinks.fillSecret(
            {
              handle: args.handle,
              ...(args.field ? { field: args.field } : {}),
              ...(args.include_totp !== undefined ? { include_totp: args.include_totp } : {}),
              ...(args.ref ? { ref: args.ref } : {}),
              ...(args.window_class ? { window_class: args.window_class } : {}),
              ...(args.window_title ? { window_title: args.window_title } : {}),
            },
            api,
            context,
          );
          return {
            output: [{ type: "text", text: res.text }],
            ...(res.isError ? { isError: true } : {}),
            ...(res.details ? { details: res.details } : {}),
          };
        }

        if (args.action === "request") {
          if (!sinks?.request) {
            return fail("No credential request sink is attached; use request_credentials.");
          }
          if (!args.title || !args.purpose || !args.fields?.length) {
            return fail("title, purpose, and fields are required for vault(action: 'request').");
          }
          const res = await sinks.request(
            {
              ...(args.origin ? { origin: args.origin } : {}),
              title: args.title,
              purpose: args.purpose,
              fields: args.fields,
            },
            api,
            context,
          );
          return {
            output: [{ type: "text", text: res.text }],
            ...(res.isError ? { isError: true } : {}),
            ...(res.details ? { details: res.details } : {}),
          };
        }

        if (args.action === "capture") {
          if (!sinks?.capture) {
            return fail("No secret capture sink is attached; use browser_save_secret.");
          }
          if (!args.handle || !args.label) {
            return fail("handle and label are required for vault(action: 'capture').");
          }
          const res = await sinks.capture(
            {
              handle: args.handle,
              label: args.label,
              ...(args.kind ? { kind: args.kind } : {}),
              ...(args.triggerRef ? { triggerRef: args.triggerRef } : {}),
              ...(args.ref ? { ref: args.ref } : {}),
              ...(args.selector ? { selector: args.selector } : {}),
              ...(args.clipboard !== undefined ? { clipboard: args.clipboard } : {}),
              ...(args.username ? { username: args.username } : {}),
              ...(args.allowedHosts ? { allowedHosts: args.allowedHosts } : {}),
            },
            api,
            context,
          );
          return {
            output: [{ type: "text", text: res.text }],
            ...(res.isError ? { isError: true } : {}),
            ...(res.details ? { details: res.details } : {}),
          };
        }

        return fail(`Unknown vault action "${String(args.action)}".`);
      } catch (error) {
        return fail(safeMessage(error));
      }
    },
  });

  const vaultList = tool({
    name: "vault_list",
    label: "Listed vault items",
    askLabel: "list vault items",
    summary: "List the vault items the bot may use (handles only)",
    policy: { readOnly: true },
    description:
      "List or search the owner's vault items you may use: logins, cards and API keys, by handle. " +
      "Check the ambient vault manifest in your context first; call this to filter or search large vaults. " +
      "Pass a handle to browser_fill_secret, browser_enter_code or http_request (auth) to use one; " +
      "the value goes straight into the page or request and you never see it. " +
      VAULT_RULE,
    parameters: Type.Object({
      query: Type.Optional(
        Type.String({ maxLength: 100, description: "Search handles, labels, hosts or origins" }),
      ),
      tool: Type.Optional(
        Type.String({ maxLength: 64, description: "Only items this tool may use" }),
      ),
      origin: Type.Optional(
        Type.String({
          maxLength: 300,
          description: "Only items that fill on this origin (https://github.com)",
        }),
      ),
    }),
    replay: "safe",
    execute: async (args, api) => {
      if (!broker) return fail("The vault is not configured.");
      try {
        const listed = await broker.list({
          conversation: Number(api.conversationId),
          ...(args.tool ? { tool: args.tool } : {}),
          ...(args.origin ? { origin: args.origin } : {}),
        });
        const items = args.query
          ? listed.filter((item) => matchesQuery(item, args.query!))
          : listed;
        if (items.length === 0) {
          return {
            output: [
              {
                type: "text",
                text: "No vault items you may use. Ask the owner to add one on the Vault page, or use request_credentials on a sign-in page.",
              },
            ],
          };
        }
        return {
          output: [{ type: "text", text: items.map(describeItem).join("\n") }],
          details: { handles: items.map((item) => item.handle) },
        };
      } catch (error) {
        return fail(safeMessage(error));
      }
    },
  });

  const manifest = broker
    ? section(VAULT_SECTION_KEY, async (input) => {
        try {
          const items = await broker.list({ conversation: Number(input.conversationId) });
          return renderVaultManifest(items);
        } catch {
          return undefined;
        }
      })
    : undefined;

  return defineToolkit({
    id: "vault",
    cataloged: true,
    name: "Vault",
    description: "Uses your saved logins, cards and API keys without seeing them",
    tools: [vaultTool, vaultList],
    ...(manifest ? { sections: [manifest] } : {}),
    offered: () => Boolean(broker),
    ...(broker ? {} : { setupHint: "Configure the vault (see docs/features/vault.md)." }),
  });
}
