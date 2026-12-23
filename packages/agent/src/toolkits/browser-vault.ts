import { Type } from "typebox";
import type { ToolExecutionApi } from "@earendil-works/pi-durable";
import { CredentialRequestDoc } from "../credentials";
import { tool } from "../toolkit";
import { SecretValue, VAULT_RULE } from "../vault";
import {
  assertRefShape,
  type SecretFill,
  type SecretFillField,
} from "@tiny-agents/sandbox/browser";
import { currentOrigin, type BrowserPage } from "./browser-page";
import { createCredentialRequests, type CredentialRequestOptions } from "./browser-credentials";
import { createBrowserSaveSecretTool } from "./browser-save-secret";
import { safeMessage, vaultUseFromSink, vaultGatePlan } from "./vault";
import { fail } from "./result";

export type BrowserVaultOptions = CredentialRequestOptions;

type FillableField = "login" | "password" | "username" | "card";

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

export function createBrowserVaultTools(options: BrowserVaultOptions, page: BrowserPage) {
  const broker = options.vault;
  const credentials = createCredentialRequests(options, page);

  const plannedOrigin = async (api: ToolExecutionApi): Promise<string | undefined> => {
    const tab = await page.peek(api);
    if (!tab) return undefined;
    const origin = await currentOrigin(tab.session);
    return /^https?:\/\//.test(origin) ? origin : undefined;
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
        "(or username, or `login` for username + password together), or a card's number, expiry, " +
        'security code and name. Pass `include_totp: true` with `field: "login"` when a 2FA code ' +
        "box is on the same form. Only fills on the item's exact origins. Pass `ref` from the last " +
        "snapshot for a single field; otherwise the fields are found by their form markup. " +
        VAULT_RULE,
      parameters: Type.Object({
        handle: Type.String({ minLength: 1, maxLength: 64 }),
        field: Type.Optional(
          Type.Union(
            [
              Type.Literal("login"),
              Type.Literal("password"),
              Type.Literal("username"),
              Type.Literal("card"),
            ],
            {
              description:
                "Default: password for logins, card for cards; use login for username+password atomically",
            },
          ),
        ),
        include_totp: Type.Optional(
          Type.Boolean({ description: "With field: 'login', also fill a TOTP code if present" }),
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
              if (chosen === "login") {
                if (item.kind !== "login") return [];
                return args.include_totp && item.hasTotp
                  ? ["username", "password", "totp"]
                  : ["username", "password"];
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
              } else if (chosen === "login") {
                if (values.username) {
                  fields.push({
                    key: "username",
                    autocomplete: "username",
                    value: values.username,
                  });
                }
                if (values.password) {
                  fields.push({
                    key: "password",
                    autocomplete: "current-password",
                    value: values.password,
                  });
                }
                if (values.totp) {
                  fields.push({
                    key: "code",
                    autocomplete: "one-time-code",
                    value: values.totp,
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
          credentials.request(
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
      cancel: credentials.cancel,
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

  const saveSecret = createBrowserSaveSecretTool(options, page, plannedOrigin);

  return [fillSecret, enterCode, saveSecret, credentials.tool];
}
