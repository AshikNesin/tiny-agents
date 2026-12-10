import type { Context } from "@earendil-works/chord/context";
import { Type } from "typebox";
import type { ToolExecutionApi, ToolExecutionResult, ToolPark } from "@earendil-works/pi-durable";
import { isUnattendedConversation } from "../approvals";
import {
  CREDENTIAL_REQUEST_TTL_MS,
  credentialSubject,
  CREDENTIAL_REQUESTS_PER_HOUR,
  CredentialRequestDoc,
  storedRequest,
  type CredentialField,
  type CredentialFieldType,
  type CredentialRequest,
  pendingCredentialDetails,
  credentialResultDetails,
} from "../credentials";
import { durableMemo, toJson } from "../durable-json";
import { secretRedactor } from "../redact";
import { tool } from "../toolkit";
import { SecretValue, VAULT_RULE, VaultTargetMovedError, type VaultBroker } from "../vault";
import { isParked, parkForOwner, refuseUnattended, type WaitTracker } from "../waiting";
import { z } from "zod";
import {
  assertRefShape,
  describeBrowserError,
  parseExemptHosts,
  type BrowserSession,
  type SecretFill,
  type SecretFillField,
} from "@tiny-agents/sandbox/browser";
import type { BrowserPage } from "./browser-page";
import { safeMessage, vaultUseFromSink, vaultGatePlan } from "./vault";
import { fail } from "./result";
import { errorText } from "../tool-text";

export interface BrowserVaultOptions {
  vault?: VaultBroker;
  ownerWaits?: WaitTracker;
  allowedPrivateHosts?: string;
}

async function currentOrigin(session: BrowserSession): Promise<string> {
  if (!session.origin || !session.fillSecret) {
    throw new Error("This browser can't fill vault values.");
  }
  return session.origin();
}

type FillableField = "password" | "username" | "card";

function expiryParts(value: SecretValue, wrap: (v: string) => SecretValue) {
  const [month = "", year = ""] = value.reveal().split("/");
  const full = year.length === 2 ? `20${year}` : year;
  return {
    combined: wrap(`${month}/${full.slice(-2)}`),
    month: wrap(month),
    year: wrap(full),
  };
}

const ORIGIN_MOVED = (origin: string) =>
  `The page is now on ${origin}, not the origin this call was approved for. Nothing was filled.`;

const OPEN_PAGE_FIRST = "Open the sign-in or checkout page in the browser first.";
const HANDLE_PATTERN = /^[a-z0-9][a-z0-9-]{0,47}$/;
const HOST_PATTERN = /^[a-z0-9.-]+(:\d+)?$/i;
const HEADER_NAME_PATTERN = /^[A-Za-z0-9-]+$/;
const SAVE_APPROVAL_TTL_MS = 10 * 60_000;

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

const credentialFieldSchema = Type.Object({
  key: Type.String({ minLength: 1, maxLength: 32, description: "Slug: password, email, code" }),
  label: Type.String({ minLength: 1, maxLength: 60 }),
  type: Type.Union(
    ["text", "email", "password", "otp", "card_number", "expiry", "cvc", "select"].map((t) =>
      Type.Literal(t),
    ),
  ),
  required: Type.Optional(Type.Boolean()),
  autocomplete: Type.Optional(
    Type.String({ maxLength: 40, description: "HTML autocomplete token (username, email, …)" }),
  ),
  options: Type.Optional(
    Type.Array(Type.String({ minLength: 1, maxLength: 60 }), { minItems: 1, maxItems: 20 }),
  ),
  ref: Type.Optional(Type.String({ minLength: 2, maxLength: 32 })),
});

const IDENTIFIER_TOKENS = new Set([
  "username",
  "email",
  "name",
  "given-name",
  "family-name",
  "tel",
  "organization",
  "postal-code",
  "country",
  "country-name",
  "address-line1",
  "address-line2",
  "address-level1",
  "address-level2",
  "cc-name",
  "cc-exp-month",
  "cc-exp-year",
  "cc-type",
]);

const DEFAULT_TOKEN: Record<CredentialFieldType, string> = {
  text: "username",
  email: "email",
  password: "current-password", // gitleaks:allow
  otp: "one-time-code",
  card_number: "cc-number",
  expiry: "cc-exp",
  cvc: "cc-csc",
  select: "",
};

type CredentialArgs = {
  origin?: string;
  title: string;
  purpose: string;
  fields: {
    key: string;
    label: string;
    type: string;
    required?: boolean;
    autocomplete?: string;
    options?: string[];
    ref?: string;
  }[];
};

function normalizeCredentialRequest(
  args: CredentialArgs,
  pageOrigin: string,
  allowedPrivateHosts?: string,
): CredentialRequest | string {
  let origin: URL;
  try {
    origin = new URL(pageOrigin);
  } catch {
    return "Open the sign-in page in the browser first.";
  }
  const exempt = parseExemptHosts(allowedPrivateHosts);
  if (origin.protocol !== "https:" && !exempt.has(origin.hostname.toLowerCase())) {
    return "Credentials can only be requested for an https page.";
  }
  if (args.origin && args.origin.replace(/\/+$/, "") !== origin.origin) {
    return `The page is on ${origin.origin}, not ${args.origin}. Credentials only fill on the page's own origin.`;
  }
  if (args.fields.length === 0 || args.fields.length > 8) return "Ask for 1 to 8 fields.";
  if (args.title.length > 80 || args.purpose.length > 200) return "Title or purpose is too long.";
  const keys = new Set<string>();
  const fields: CredentialField[] = [];
  for (const field of args.fields) {
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(field.key) || keys.has(field.key)) {
      return `Field key "${field.key}" must be a unique lowercase slug.`;
    }
    keys.add(field.key);
    const type = field.type as CredentialFieldType;
    const autocomplete = (field.autocomplete ?? DEFAULT_TOKEN[type]).trim().toLowerCase();
    if (
      (type === "text" || type === "email" || type === "select") &&
      !IDENTIFIER_TOKENS.has(autocomplete)
    ) {
      return `Field "${field.key}" needs an identifier autocomplete (username, email, name, postal-code, …); free-text fields are not allowed.`;
    }
    if (type === "select" && !field.options?.length) return `Field "${field.key}" needs options.`;
    if (field.ref) {
      try {
        assertRefShape(field.ref);
      } catch (error) {
        return (error as Error).message;
      }
    }
    fields.push({
      key: field.key,
      label: field.label.replace(/\s+/g, " ").trim(),
      type,
      required: field.required ?? true,
      autocomplete,
      ...(type === "select" ? { options: field.options } : {}),
      ...(field.ref ? { ref: field.ref } : {}),
    });
  }
  return {
    origin: origin.origin,
    title: args.title.replace(/\s+/g, " ").trim(),
    purpose: args.purpose.replace(/\s+/g, " ").trim(),
    fields,
  };
}

async function frameOriginOf(
  session: BrowserSession,
  request: CredentialRequest,
  allowedPrivateHosts?: string,
): Promise<string | undefined> {
  if (!session.refOrigin) return undefined;
  const frames = new Set<string>();
  for (const field of request.fields) {
    if (!field.ref) continue;
    let origin: string;
    try {
      origin = await session.refOrigin(field.ref);
    } catch (error) {
      throw new Error(
        `Could not check which site field "${field.key}" (${field.ref}) sits on: ${errorText(error)} Take a new snapshot and use a current ref.`,
        { cause: error },
      );
    }
    if (origin !== request.origin) frames.add(origin);
  }
  if (frames.size > 1) {
    throw new Error(
      "The fields sit in frames from more than one site. Ask for one frame's fields at a time.",
    );
  }
  const [frame] = frames;
  if (!frame) return undefined;
  let url: URL;
  try {
    url = new URL(frame);
  } catch {
    throw new Error(
      "The field sits in a frame with no web origin. Pick the field on the page itself.",
    );
  }
  if (
    url.protocol !== "https:" &&
    !parseExemptHosts(allowedPrivateHosts).has(url.hostname.toLowerCase())
  ) {
    throw new Error("Credentials can only be requested for an https frame.");
  }
  return url.origin;
}

export function createBrowserVaultTools(options: BrowserVaultOptions, page: BrowserPage) {
  const broker = options.vault;
  const tracker = options.ownerWaits;
  const openRequests = new Map<number, number>();
  const recentRequests = new Map<number, number[]>();

  const release = (conversation: number, taskId: number) => {
    if (openRequests.get(conversation) === taskId) openRequests.delete(conversation);
  };

  const cancelRequest = async (_args: unknown, api: ToolExecutionApi) => {
    const conversation = Number(api.conversationId);
    const taskId = Number(api.taskId);
    release(conversation, taskId);
    tracker?.remove(conversation, taskId);
  };

  const plannedOrigin = async (api: ToolExecutionApi): Promise<string | undefined> => {
    const tab = await page.peek(api);
    if (!tab) return undefined;
    const origin = await currentOrigin(tab.session);
    return /^https?:\/\//.test(origin) ? origin : undefined;
  };

  const requestCredentials = async (
    args: CredentialArgs,
    api: ToolExecutionApi,
    context: Context,
  ): Promise<ToolExecutionResult | ToolPark> => {
    if (!tracker) return fail("Credential requests are not available.");
    const conversation = Number(api.conversationId);
    const taskId = Number(api.taskId);
    const existing = await api.snapshot(CredentialRequestDoc, api.taskId, context);
    let request = existing ? storedRequest(existing) : null;
    if (!request) {
      if (await isUnattendedConversation(api, context)) {
        return refuseUnattended(
          "Nobody can fill credentials here: this is a scheduled routine run. Use a saved vault item, or say in your reply what is needed.",
        );
      }
      const tab = await page.peek(api);
      let pageOrigin = "null";
      if (tab) {
        try {
          pageOrigin = await currentOrigin(tab.session);
        } catch (error) {
          return fail(`Could not read which site the browser is on: ${errorText(error)}`);
        }
      }
      const normalized = normalizeCredentialRequest(args, pageOrigin, options.allowedPrivateHosts);
      if (typeof normalized === "string") return fail(normalized);
      let frameOrigin: string | undefined;
      try {
        frameOrigin = tab
          ? await frameOriginOf(tab.session, normalized, options.allowedPrivateHosts)
          : undefined;
      } catch (error) {
        return fail((error as Error).message);
      }
      const open = openRequests.get(conversation);
      if (open !== undefined && open !== taskId) {
        return fail("A credential request is already open in this chat. Wait for the owner.");
      }
      const hour = Date.now() - 60 * 60_000;
      const recent = (recentRequests.get(conversation) ?? []).filter((at) => at > hour);
      if (recent.length >= CREDENTIAL_REQUESTS_PER_HOUR) {
        return fail(
          "Too many credential requests this hour. Ask the owner to take over the browser.",
        );
      }
      let saved: { savedHandle?: string } = {};
      if (broker) {
        try {
          saved = await broker.requested({
            conversation,
            taskId,
            origin: normalized.origin,
            title: normalized.title,
          });
        } catch (error) {
          return fail(
            `Could not check the vault for a saved login, so nothing was asked: ${errorText(error)}`,
          );
        }
      }
      recentRequests.set(conversation, [...recent, Date.now()]);
      request = {
        ...normalized,
        ...(frameOrigin ? { frameOrigin } : {}),
        ...(saved.savedHandle ? { savedHandle: saved.savedHandle } : {}),
      };
    }
    const stored = request;
    openRequests.set(conversation, taskId);
    const doc = await parkForOwner(
      api,
      tracker,
      CredentialRequestDoc,
      (value) => pendingCredentialDetails(stored, value.expiresAt),
      context,
      (value) => {
        if (!value.request) {
          value.request = toJson(stored);
          value.expiresAt = Date.now() + CREDENTIAL_REQUEST_TTL_MS;
        }
      },
      { tool: "request_credentials", subject: credentialSubject(stored) },
    ).catch((error: unknown) => {
      release(conversation, taskId);
      throw error;
    });
    if (isParked(doc)) return doc;
    release(conversation, taskId);
    const result = {
      status: doc.status,
      filled_fields: doc.filled,
      ...(doc.savedHandle ? { saved_item_handle: doc.savedHandle } : {}),
    };
    const unfilled = stored.fields
      .map((field) => field.key)
      .filter((key) => !doc.filled?.includes(key));
    const next =
      doc.status === "filled"
        ? unfilled.length
          ? ` Not filled: ${unfilled.join(", ")}. The page didn't show ${unfilled.length > 1 ? "those fields" : "that field"} (a captcha or another step may be in the way): take a snapshot, and ask again once ${unfilled.length > 1 ? "they show" : "it shows"}.`
          : " Submit the form (take a snapshot to find the button)."
        : doc.status === "cancelled"
          ? " The owner cancelled: don't ask again unless they say so."
          : " Nobody answered in time.";
    return {
      output: [{ type: "text", text: JSON.stringify(result) + next }],
      ...(doc.status === "filled" ? {} : { isError: true }),
      details: credentialResultDetails(doc, stored),
    };
  };

  const fillSecret =
    broker &&
    tool({
      name: "browser_fill_secret",
      label: "Filled a saved login",
      askLabel: "fill a saved login",
      summary: "Fill a vault login or card into the page without seeing it.",
      vault: true,
      description:
        "Fill a vault item into the current page without seeing its value: a login's password " +
        "(or username), or a card's number, expiry, security code and name. Find the handle with " +
        "vault_list. Only fills on the item's exact origins. Pass `ref` from the last snapshot " +
        "for a single field; otherwise the fields are found by their form markup. Type the " +
        "username yourself with browser_run if you prefer. " +
        VAULT_RULE,
      parameters: Type.Object({
        handle: Type.String({ minLength: 1, maxLength: 64 }),
        field: Type.Optional(
          Type.Union([Type.Literal("password"), Type.Literal("username"), Type.Literal("card")], {
            description: "Default: password for logins, card for cards",
          }),
        ),
        ref: Type.Optional(Type.String({ minLength: 2, maxLength: 32 })),
      }),
      replay: "unsafe",
      execute: async (args, api, context) => {
        try {
          if (args.ref) assertRefShape(args.ref);
          const s = await page.actionTurn(api);
          const origin = await currentOrigin(s.session);
          let chosen = "password" as FillableField;
          const result = await vaultUseFromSink(
            broker,
            api,
            context,
            {
              handle: args.handle,
              tool: "browser_fill_secret",
              targetKind: "origin",
              target: origin,
            },
            (item) => {
              chosen = args.field ?? (item.kind === "card" ? "card" : "password");
              if (chosen === "card") {
                if (item.kind !== "card") return [];
                return ["card_number", "card_expiry", "card_cvc", "card_holder"];
              }
              return item.kind === "login" ? [chosen] : [];
            },
            async (values, item) => {
              const fields: SecretFillField[] = [];
              const wrap = (v: string) => new SecretValue(v);
              if (chosen === "card") {
                if (values.card_number) {
                  fields.push({
                    key: "card_number",
                    autocomplete: "cc-number",
                    value: wrap(values.card_number.reveal().replace(/\D/g, "")),
                  });
                }
                if (values.card_expiry) {
                  const parts = expiryParts(values.card_expiry, wrap);
                  fields.push(
                    { key: "card_expiry", autocomplete: "cc-exp", value: parts.combined },
                    {
                      key: "card_expiry_month",
                      autocomplete: "cc-exp-month",
                      value: parts.month,
                    },
                    { key: "card_expiry_year", autocomplete: "cc-exp-year", value: parts.year },
                  );
                }
                if (values.card_cvc) {
                  fields.push({
                    key: "card_cvc",
                    autocomplete: "cc-csc",
                    value: values.card_cvc,
                  });
                }
                if (values.card_holder) {
                  fields.push({
                    key: "card_holder",
                    autocomplete: "cc-name",
                    value: values.card_holder,
                  });
                }
              } else {
                const value = values[chosen];
                if (value) {
                  fields.push({
                    key: chosen,
                    autocomplete: chosen === "password" ? "current-password" : "username",
                    value,
                    ...(args.ref ? { ref: args.ref } : {}),
                  });
                }
              }
              const fill: SecretFill = {
                origin,
                frameOrigins: item.origins.filter((o) => o !== origin),
                fields,
              };
              return s.session.fillSecret!(fill);
            },
            ORIGIN_MOVED,
          );
          await s.settle();
          const filled = [
            ...new Set(result.filled.map((key) => key.replace(/_(month|year)$/, ""))),
          ];
          if (filled.length === 0) {
            return fail(
              `No matching field found on ${origin}. Take a snapshot and pass the field's ref.`,
            );
          }
          const next =
            chosen === "card"
              ? "Check the order total, then submit."
              : `Submit the form; if asked for a one-time code, call browser_enter_code with handle ${args.handle}.`;
          return {
            output: [{ type: "text", text: JSON.stringify({ filled, origin, next }) }],
            details: { filled, origin },
          };
        } catch (error) {
          return fail(safeMessage(error));
        }
      },
      gate: vaultGatePlan(broker, true, async (args: { handle: string }, api) => {
        const origin = await plannedOrigin(api);
        if (!origin) return { refuse: OPEN_PAGE_FIRST };
        return {
          handle: args.handle,
          tool: "browser_fill_secret",
          targetKind: "origin",
          target: origin,
        };
      }),
    });

  const enterCode =
    broker &&
    tool({
      name: "browser_enter_code",
      label: "Entered a one-time code",
      askLabel: "enter a one-time code",
      summary: "Fill a 2FA code from the vault, or ask you for it.",
      vault: true,
      description:
        "Enter a 2FA one-time code into the current page. With a vault handle whose item has a " +
        "one-time-password seed, the server generates the code and fills it. Without one (codes " +
        "sent by SMS or email), the owner is asked to type it into a secure sheet. " +
        VAULT_RULE,
      parameters: Type.Object({
        handle: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
        ref: Type.Optional(Type.String({ minLength: 2, maxLength: 32 })),
      }),
      replay: "unsafe",
      execute: async (args, api, context) => {
        const askOwner = () =>
          requestCredentials(
            {
              title: "Enter the one-time code",
              purpose: "The site asks for a verification code.",
              fields: [
                {
                  key: "code",
                  label: "One-time code",
                  type: "otp",
                  autocomplete: "one-time-code",
                  ...(args.ref ? { ref: args.ref } : {}),
                },
              ],
            },
            api,
            context,
          );
        try {
          if (args.ref) assertRefShape(args.ref);
          if (!args.handle) return await askOwner();
          if (api.wake !== undefined) {
            const asked = await api.snapshot(CredentialRequestDoc, api.taskId, context);
            if (asked?.request) return await askOwner();
          }
          const s = await page.actionTurn(api);
          const origin = await currentOrigin(s.session);
          let hasSeed = true;
          const result = await vaultUseFromSink(
            broker,
            api,
            context,
            {
              handle: args.handle,
              tool: "browser_enter_code",
              targetKind: "origin",
              target: origin,
            },
            (item) => {
              hasSeed = item.hasTotp;
              return item.hasTotp ? ["totp"] : [];
            },
            async (values) =>
              values.totp
                ? s.session.fillSecret!({
                    origin,
                    fields: [
                      {
                        key: "code",
                        autocomplete: "one-time-code",
                        value: values.totp,
                        ...(args.ref ? { ref: args.ref } : {}),
                      },
                    ],
                  })
                : { filled: [] },
            ORIGIN_MOVED,
          );
          await s.settle();
          if (!hasSeed) return await askOwner();
          if (result.filled.length === 0) {
            return fail(
              `No code field found on ${origin}. Take a snapshot and pass the field's ref.`,
            );
          }
          return {
            output: [
              {
                type: "text",
                text: JSON.stringify({ filled: ["code"], origin, next: "Submit the code." }),
              },
            ],
            details: { filled: ["code"], origin },
          };
        } catch (error) {
          return fail(safeMessage(error));
        }
      },
      cancel: cancelRequest,
      gate: {
        replaySafe: (args: { handle?: string }) => !args.handle,
        ...vaultGatePlan(broker, false, async (args: { handle?: string }, api) => {
          if (!args.handle) return undefined;
          const origin = await plannedOrigin(api);
          if (!origin) return { refuse: "Open the page asking for the code first." };
          return {
            handle: args.handle,
            tool: "browser_enter_code",
            targetKind: "origin",
            target: origin,
          };
        }),
      },
    });

  const credentials =
    tracker &&
    tool({
      name: "request_credentials",
      label: "Asked you to sign in",
      askLabel: "ask you to sign in",
      summary: "Ask you to type a sign-in, code or card into a secure sheet.",
      policy: { readOnly: true },
      description:
        "Ask the owner to type credentials for the current page into a secure sheet: a sign-in, " +
        "a one-time code or a card. The server fills them into the page (current origin only; " +
        "for a sign-in frame from another site, pass the fields' refs); " +
        "you learn only which fields were filled. Text, email and select fields need an identifier " +
        "autocomplete; select also needs options. Call vault_list first and prefer " +
        "browser_fill_secret when a handle exists. Waits up to 10 minutes for the owner. " +
        VAULT_RULE,
      parameters: Type.Object({
        origin: Type.Optional(
          Type.String({ maxLength: 300, description: "The page's origin; checked, not trusted" }),
        ),
        title: Type.String({ minLength: 1, maxLength: 80, description: "Sign in to Umami" }),
        purpose: Type.String({ minLength: 1, maxLength: 200 }),
        fields: Type.Array(credentialFieldSchema, { minItems: 1, maxItems: 8 }),
      }),
      replay: "safe",
      execute: async (args, api, context) => {
        try {
          return await requestCredentials(args, api, context);
        } catch (error) {
          return fail(describeBrowserError(error));
        }
      },
      cancel: cancelRequest,
    });

  const saveSecret =
    broker?.save &&
    tool({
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

  return [fillSecret, enterCode, saveSecret, credentials];
}
