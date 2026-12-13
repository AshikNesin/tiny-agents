import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const SECRET_PREFIX = "whsec_";
const SECRET_BYTES = 32;
const TOLERANCE_SECONDS = 5 * 60;
const MAX_ID_CHARS = 200;

export interface SignedDelivery {
  secret: string;
  id: string | undefined;
  timestamp: string | undefined;
  signature: string | undefined;
  body: Uint8Array;
  now: Date;
}

export function newSigningSecret(): string {
  return `${SECRET_PREFIX}${randomBytes(SECRET_BYTES).toString("base64")}`;
}

export function signatureProblem(delivery: SignedDelivery): string | undefined {
  const { id, timestamp, signature } = delivery;
  if (!id || !timestamp || !signature) {
    return "This webhook needs webhook-id, webhook-timestamp and webhook-signature headers (Standard Webhooks)";
  }
  if (id.includes(".") || id.length > MAX_ID_CHARS) {
    return `webhook-id must have no "." and at most ${MAX_ID_CHARS} characters`;
  }
  if (!/^\d{1,12}$/.test(timestamp)) return "webhook-timestamp must be whole seconds since 1970";
  const skew = Math.abs(delivery.now.getTime() / 1000 - Number(timestamp));
  if (skew > TOLERANCE_SECONDS) {
    return "webhook-timestamp is more than 5 minutes from the server's clock";
  }
  const key = Buffer.from(delivery.secret.slice(SECRET_PREFIX.length), "base64");
  const expected = createHmac("sha256", key)
    .update(`${id}.${timestamp}.`)
    .update(delivery.body)
    .digest();
  const matches = signature.split(" ").some((entry) => {
    if (!entry.startsWith("v1,")) return false;
    const given = Buffer.from(entry.slice(3), "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  return matches ? undefined : "webhook-signature does not match this routine's signing secret";
}
