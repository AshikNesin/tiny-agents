import { Type } from "typebox";
import type { ToolExecutionApi } from "@earendil-works/pi-durable";
import { z } from "zod";
import { isUnattendedConversation } from "../approvals";
import { durableMemo, toJson } from "../durable-json";
import { secretRedactor } from "../redact";
import { tool } from "../toolkit";
import { SecretValue, VAULT_RULE, VaultTargetMovedError, type VaultBroker } from "../vault";
import {
  assertRefShape,
  describeBrowserError,
  parseExemptHosts,
} from "@tiny-agents/sandbox/browser";
import type { BrowserPage } from "./browser-page";
import { fail } from "./result";

const HANDLE_PATTERN = /^[a-z0-9][a-z0-9-]{0,47}$/;
const HOST_PATTERN = /^[a-z0-9.-]+(:\d+)?$/i;
const HEADER_NAME_PATTERN = /^[A-Za-z0-9-]+$/;
const SAVE_APPROVAL_TTL_MS = 10 * 60_000;

const ORIGIN_MOVED = (origin: string) =>
  `The page is now on ${origin}, not the origin this call was approved for. Nothing was saved.`;

const saveOriginMemo = durableMemo<string>("vault:save-origin", z.string());

function maskSecret(secret: SecretValue): string {
  const raw = secret.reveal();
  if (raw.length >= 12) return `${raw.slice(0, 3)}••••${raw.slice(-4)} (${raw.length} chars)`;
  return `•••• (${raw.length} chars)`;
}

function validateSaveOrigin(origin: string, allowedPrivateHosts?: string): URL | string {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return "Open the page holding the secret in the browser first.";
  }
  const exempt = parseExemptHosts(allowedPrivateHosts);
  if (parsed.protocol !== "https:" && !exempt.has(parsed.hostname.toLowerCase())) {
    return "Secrets can only be saved from an https page.";
  }
  return parsed;
}

function normalizeSaveHosts(
  hosts: readonly string[] | undefined,
  fallbackHost: string,
): string[] | string {
  const list = hosts && hosts.length > 0 ? hosts : [fallbackHost];
  const normalized: string[] = [];
  for (const raw of list) {
    const host = raw.trim().toLowerCase();
    if (!HOST_PATTERN.test(host)) return `Invalid host "${raw}".`;
    if (!normalized.includes(host)) normalized.push(host);
  }
  return normalized;
}

export interface BrowserSaveSecretOptions {
  vault?: VaultBroker;
  allowedPrivateHosts?: string;
}

export function createBrowserSaveSecretTool(
  options: BrowserSaveSecretOptions,
  page: BrowserPage,
  plannedOrigin: (api: ToolExecutionApi) => Promise<string | undefined>,
) {
  const broker = options.vault;
  if (!broker?.save) return undefined;

  return tool({
    name: "browser_save_secret",
    label: "Saved a secret to the vault",
    askLabel: "save a secret to the vault",
    summary: "Capture an API key or password from the page straight into the vault.",
    vault: true,
    description:
      "Capture a secret (such as a newly generated API key or password) directly from the current " +
      "browser page into the vault without the value ever entering the conversation. Optionally pass " +
      "`triggerRef` (for example a Generate or Copy button) to click atomically before reading from " +
      "`ref`, `selector`, or `clipboard: true`. Always asks the owner to approve before capturing. " +
      "Returns only the saved handle and a masked preview. " +
      VAULT_RULE,
    parameters: Type.Object({
      handle: Type.String({
        minLength: 1,
        maxLength: 48,
        description: "New lowercase vault handle (letters, digits, dashes)",
      }),
      label: Type.String({ minLength: 1, maxLength: 120 }),
      kind: Type.Optional(
        Type.Union([Type.Literal("api_key"), Type.Literal("login")], {
          description: "Default: api_key",
        }),
      ),
      triggerRef: Type.Optional(
        Type.String({
          minLength: 2,
          maxLength: 32,
          description: "Optional Generate/Copy button ref clicked atomically before capturing",
        }),
      ),
      ref: Type.Optional(
        Type.String({
          minLength: 2,
          maxLength: 32,
          description: "Ref of the element holding the secret",
        }),
      ),
      selector: Type.Optional(
        Type.String({
          minLength: 1,
          maxLength: 300,
          description: "CSS selector of the element holding the secret (useful after triggerRef)",
        }),
      ),
      clipboard: Type.Optional(
        Type.Boolean({
          description: "Read the secret from the browser clipboard (e.g. after clicking Copy)",
        }),
      ),
      username: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
      allowedHosts: Type.Optional(
        Type.Array(Type.String({ minLength: 1, maxLength: 253 }), { maxLength: 20 }),
      ),
      inject: Type.Optional(
        Type.Object({
          name: Type.String({ minLength: 1, maxLength: 100 }),
          format: Type.Optional(Type.String({ maxLength: 200 })),
        }),
      ),
    }),
    replay: "unsafe",
    execute: async (args, api, context) => {
      try {
        const handle = args.handle.trim().toLowerCase();
        if (!HANDLE_PATTERN.test(handle)) {
          return fail("Handle must use lowercase letters, digits and dashes (max 48).");
        }
        if (!args.ref && !args.selector && !args.clipboard) {
          return fail("Specify ref, selector, or clipboard: true to capture the secret.");
        }
        if (args.triggerRef) assertRefShape(args.triggerRef);
        if (args.ref) assertRefShape(args.ref);
        if (args.inject && !HEADER_NAME_PATTERN.test(args.inject.name.trim())) {
          return fail("Header name may contain only letters, digits and dashes.");
        }

        const s = await page.actionTurn(api);
        if (!s.session.captureSecret || !s.session.origin) {
          return fail("This browser cannot capture secrets directly.");
        }
        const origin = await s.session.origin();
        const planned = await saveOriginMemo.read(api, context);
        if (planned && planned !== origin) return fail(ORIGIN_MOVED(origin));
        const parsed = validateSaveOrigin(origin, options.allowedPrivateHosts);
        if (typeof parsed === "string") return fail(parsed);

        const kind = args.kind ?? "api_key";
        const hosts =
          kind === "api_key" ? normalizeSaveHosts(args.allowedHosts, parsed.hostname) : [];
        if (typeof hosts === "string") return fail(hosts);

        let captured: { value: SecretValue; origin: string };
        try {
          captured = await s.session.captureSecret({
            origin: parsed.origin,
            ...(args.triggerRef ? { triggerRef: args.triggerRef } : {}),
            ...(args.ref ? { ref: args.ref } : {}),
            ...(args.selector ? { selector: args.selector } : {}),
            ...(args.clipboard ? { clipboard: true } : {}),
          });
        } catch (error) {
          if (error instanceof VaultTargetMovedError) return fail(ORIGIN_MOVED(error.actual));
          throw error;
        }
        secretRedactor.register(captured.value);

        const saved = await broker.save!({
          handle,
          label: args.label.replace(/\s+/g, " ").trim(),
          kind,
          origin: captured.origin,
          allowedHosts: hosts,
          ...(args.username ? { username: args.username.trim() } : {}),
          ...(args.inject
            ? {
                inject: {
                  as: "header",
                  name: args.inject.name.trim(),
                  format: args.inject.format ?? "{value}",
                },
              }
            : {}),
          value: captured.value,
          conversation: Number(api.conversationId),
        });
        await s.settle();
        const preview = maskSecret(captured.value);
        return {
          output: [
            {
              type: "text",
              text: JSON.stringify({
                saved: true,
                handle: saved.handle,
                label: saved.label,
                kind: saved.kind,
                origin: saved.origin,
                allowedHosts: saved.allowedHosts,
                preview,
              }),
            },
          ],
          details: { saved: true, handle: saved.handle, origin: saved.origin },
        };
      } catch (error) {
        return fail(describeBrowserError(error));
      }
    },
    gate: {
      async plan(args, api, context) {
        if (await isUnattendedConversation(api, context)) {
          return {
            refuse: "Nobody can approve saving a secret here: this is a scheduled routine run.",
            ask: false,
          };
        }
        const handle = args.handle.trim().toLowerCase();
        if (!HANDLE_PATTERN.test(handle)) {
          return {
            refuse: "Handle must use lowercase letters, digits and dashes (max 48).",
            ask: false,
          };
        }
        if (!args.ref && !args.selector && !args.clipboard) {
          return {
            refuse: "Specify ref, selector, or clipboard: true to capture the secret.",
            ask: false,
          };
        }
        try {
          if (args.triggerRef) assertRefShape(args.triggerRef);
          if (args.ref) assertRefShape(args.ref);
        } catch (error) {
          return { refuse: (error as Error).message, ask: false };
        }
        const origin = await plannedOrigin(api);
        if (!origin) {
          return { refuse: "Open the page holding the secret in the browser first.", ask: false };
        }
        const parsed = validateSaveOrigin(origin, options.allowedPrivateHosts);
        if (typeof parsed === "string") return { refuse: parsed, ask: false };
        const kind = args.kind ?? "api_key";
        const hosts =
          kind === "api_key" ? normalizeSaveHosts(args.allowedHosts, parsed.hostname) : [];
        if (typeof hosts === "string") return { refuse: hosts, ask: false };

        const existing = await broker.list({ conversation: Number(api.conversationId) });
        if (existing.some((item) => item.handle === handle)) {
          return {
            refuse: `Handle "${handle}" already exists in the vault. Pick a new handle.`,
            ask: false,
          };
        }
        await saveOriginMemo.keep(api, parsed.origin, context);
        return {
          ask: true,
          details: {
            vault: toJson({
              handle,
              label: args.label.replace(/\s+/g, " ").trim(),
              kind,
              tool: "browser_save_secret",
              target: parsed.origin,
              ...(hosts.length > 0 ? { hosts } : {}),
              ...(args.username ? { username: args.username.trim() } : {}),
              grantable: false,
            }),
          },
          expiresInMs: SAVE_APPROVAL_TTL_MS,
        };
      },
    },
  });
}
