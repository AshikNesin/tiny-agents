import { config } from "../config";
import { toBase64Url, utf8Encode } from "../utils/encoding.utils";

const prefix = <K extends string>(kind: K) => `groot_${kind}_` as const;

export const TOKEN_PREFIX = {
  apiKey: prefix("sk"),
  accessToken: prefix("at"),
  refreshToken: prefix("rt"),
  authorizationCode: prefix("ac"),
  clientSecret: prefix("cs"),
};

export function randomToken(prefix: string): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return `${prefix}${toBase64Url(bytes)}`;
}

export function randomId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", utf8Encode(value)));
}

export async function hashToken(token: string): Promise<string> {
  return Array.from(await sha256(token), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function s256Challenge(verifier: string): Promise<string> {
  return toBase64Url(await sha256(verifier));
}

export function issuerUrl(): string {
  return new URL(config.passkey.origin).origin;
}

export function resourceUrl(): string {
  return new URL(config.mcp.path, issuerUrl()).href;
}

export function resourceMetadataUrl(): string {
  const resource = new URL(resourceUrl());
  const path = resource.pathname === "/" ? "" : resource.pathname;
  return `${resource.origin}/.well-known/oauth-protected-resource${path}`;
}

export function sameResource(a: string, b: string): boolean {
  const normalize = (value: string) => {
    try {
      const url = new URL(value);
      url.hash = "";
      return url.href.replace(/\/$/, "");
    } catch {
      return value;
    }
  };
  return normalize(a) === normalize(b);
}
