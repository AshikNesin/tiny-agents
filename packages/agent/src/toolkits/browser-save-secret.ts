import { Type, type Static } from "typebox";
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

const SaveParameters = Type.Object({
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
});

interface SaveRequest {
  handle: string;
  label: string;
  kind: "api_key" | "login";
  username?: string;
  inject?: { as: "header"; name: string; format: string };
  source: { triggerRef?: string; ref?: string; selector?: string; clipboard?: true };
  allowedHosts?: string[];
}

function readSaveRequest(args: Static<typeof SaveParameters>): SaveRequest | { refuse: string } {
  const handle = args.handle.trim().toLowerCase();
  if (!HANDLE_PATTERN.test(handle)) {
    return { refuse: "Handle must use lowercase letters, digits and dashes (max 48)." };
  }
  if (!args.ref && !args.selector && !args.clipboard) {
    return { refuse: "Specify ref, selector, or clipboard: true to capture the secret." };
  }
  try {
    if (args.triggerRef) assertRefShape(args.triggerRef);
    if (args.ref) assertRefShape(args.ref);
  } catch (error) {
    return { refuse: (error as Error).message };
  }
  const header = args.inject?.name.trim();
  if (header !== undefined && !HEADER_NAME_PATTERN.test(header)) {
    return { refuse: "Header name may contain only letters, digits and dashes." };
  }
  return {
    handle,
    label: args.label.replace(/\s+/g, " ").trim(),
    kind: args.kind ?? "api_key",
    ...(args.username ? { username: args.username.trim() } : {}),
    ...(header !== undefined
      ? { inject: { as: "header", name: header, format: args.inject?.format ?? "{value}" } }
      : {}),
    source: {
      ...(args.triggerRef ? { triggerRef: args.triggerRef } : {}),
      ...(args.ref ? { ref: args.ref } : {}),
      ...(args.selector ? { selector: args.selector } : {}),
      ...(args.clipboard ? { clipboard: true } : {}),
    },
    ...(args.allowedHosts ? { allowedHosts: args.allowedHosts } : {}),
  };
}

function saveTargetOf(
  request: SaveRequest,
  origin: string,
  allowedPrivateHosts: string | undefined,
): { origin: string; hosts: string[] } | { refuse: string } {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return { refuse: "Open the page holding the secret in the browser first." };
  }
  const exempt = parseExemptHosts(allowedPrivateHosts);
  if (parsed.protocol !== "https:" && !exempt.has(parsed.hostname.toLowerCase())) {
    return { refuse: "Secrets can only be saved from an https page." };
  }
  if (request.kind !== "api_key") return { origin: parsed.origin, hosts: [] };
  const hosts = normalizeSaveHosts(request.allowedHosts, parsed.hostname);
  return typeof hosts === "string" ? { refuse: hosts } : { origin: parsed.origin, hosts };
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
    parameters: SaveParameters,
    replay: "unsafe",
    execute: async (args, api, context) => {
      try {
        const request = readSaveRequest(args);
        if ("refuse" in request) return fail(request.refuse);

        const s = await page.actionTurn(api);
        if (!s.session.captureSecret || !s.session.origin) {
          return fail("This browser cannot capture secrets directly.");
        }
        const origin = await s.session.origin();
        const planned = await saveOriginMemo.read(api, context);
        if (planned && planned !== origin) return fail(ORIGIN_MOVED(origin));
        const target = saveTargetOf(request, origin, options.allowedPrivateHosts);
        if ("refuse" in target) return fail(target.refuse);

        let captured: { value: SecretValue; origin: string };
        try {
          captured = await s.session.captureSecret({ origin: target.origin, ...request.source });
        } catch (error) {
          if (error instanceof VaultTargetMovedError) return fail(ORIGIN_MOVED(error.actual));
          throw error;
        }
        secretRedactor.register(captured.value);

        const { handle, label, kind, username, inject } = request;
        const saved = await broker.save!({
          handle,
          label,
          kind,
          origin: captured.origin,
          allowedHosts: target.hosts,
          ...(username !== undefined ? { username } : {}),
          ...(inject ? { inject } : {}),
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
        const request = readSaveRequest(args);
        if ("refuse" in request) return { ...request, ask: false };
        const origin = await plannedOrigin(api);
        if (!origin) {
          return { refuse: "Open the page holding the secret in the browser first.", ask: false };
        }
        const target = saveTargetOf(request, origin, options.allowedPrivateHosts);
        if ("refuse" in target) return { ...target, ask: false };

        const { handle, label, kind, username } = request;
        const existing = await broker.list({ conversation: Number(api.conversationId) });
        if (existing.some((item) => item.handle === handle)) {
          return {
            refuse: `Handle "${handle}" already exists in the vault. Pick a new handle.`,
            ask: false,
          };
        }
        await saveOriginMemo.keep(api, target.origin, context);
        return {
          ask: true,
          details: {
            vault: toJson({
              handle,
              label,
              kind,
              tool: "browser_save_secret",
              target: target.origin,
              ...(target.hosts.length > 0 ? { hosts: target.hosts } : {}),
              ...(username !== undefined ? { username } : {}),
              grantable: false,
            }),
          },
          expiresInMs: SAVE_APPROVAL_TTL_MS,
        };
      },
    },
  });
}
