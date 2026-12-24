import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { env } from "../env";
import { sessionLifetimeMs } from "./token";
import type { AppContext } from "../types";

const SESSION_COOKIE = "token";

function attributes() {
  const isProduction = env.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "Strict" : "Lax",
    path: "/",
  } as const;
}

export function setSessionCookie(c: AppContext, token: string): void {
  const maxAge = Math.floor(sessionLifetimeMs() / 1000);
  setCookie(c, SESSION_COOKIE, token, { ...attributes(), maxAge });
}

export function clearSessionCookie(c: AppContext): void {
  deleteCookie(c, SESSION_COOKIE, attributes());
}

export function readSessionToken(c: AppContext): string | undefined {
  const cookie = getCookie(c, SESSION_COOKIE);
  if (cookie) return cookie;
  const header = c.req.header("authorization");
  if (header?.startsWith("Bearer ")) return header.slice("Bearer ".length);
  return undefined;
}
