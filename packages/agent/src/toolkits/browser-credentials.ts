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
  CREDENTIAL_FIELD_TYPES,
} from "../credentials";
import { toJson } from "../durable-json";
import { tool } from "../toolkit";
import { VAULT_RULE, type VaultBroker } from "../vault";
import { isParked, parkForOwner, refuseUnattended, type WaitTracker } from "../waiting";
import {
  assertRefShape,
  describeBrowserError,
  parseExemptHosts,
  type BrowserSession,
} from "@tiny-agents/sandbox/browser";
import { currentOrigin, type BrowserPage } from "./browser-page";
import { fail } from "./result";
import { errorText } from "@tiny-agents/std";

const credentialFieldSchema = Type.Object({
  key: Type.String({ minLength: 1, maxLength: 32, description: "Slug: password, email, code" }),
  label: Type.String({ minLength: 1, maxLength: 60 }),
  type: Type.Union(CREDENTIAL_FIELD_TYPES.map((t) => Type.Literal(t))),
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

export interface CredentialRequestOptions {
  vault?: VaultBroker;
  ownerWaits?: WaitTracker;
  allowedPrivateHosts?: string;
}

export function createCredentialRequests(options: CredentialRequestOptions, page: BrowserPage) {
  const tracker = options.ownerWaits;
  const broker = options.vault;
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

  const requestTool =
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

  return { request: requestCredentials, cancel: cancelRequest, tool: requestTool };
}
