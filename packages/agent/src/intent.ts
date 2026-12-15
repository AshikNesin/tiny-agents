import { Type, type TSchema } from "typebox";

const INTENT_ARG = "intent";

const MAX_INTENT_LENGTH = 160;

const INTENT_DESCRIPTION =
  "Always set this. One short line, at most 80 characters, telling the owner what this call does and why, in plain words with no code: an imperative like " +
  '"Open nesin.io/orukey to check the deployed page" or "Run the bot-avatar tests in the tiny-agents checkout". ' +
  "The owner reads it to approve the call.";

const intentSchema = Type.Optional(
  Type.String({ maxLength: MAX_INTENT_LENGTH, description: INTENT_DESCRIPTION }),
);

interface ObjectLike {
  type?: unknown;
  properties?: Record<string, TSchema>;
}

export function withIntent<T extends TSchema>(parameters: T): T {
  const { type, properties } = parameters as ObjectLike;
  if (type !== "object" || !properties) return parameters;
  const merged = { [INTENT_ARG]: intentSchema, ...properties };
  return Object.assign(Type.Object(merged), parameters, { properties: merged });
}
