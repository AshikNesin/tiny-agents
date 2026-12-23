import { logger } from "@groot/core/logger";
import { notificationService } from "@groot/core/notification/notification.service";
import type { T3CodeStatusData } from "../contract";
import { app } from "../../../server/app-root";
import { t3codeSignIn } from "../../../server/api/notifications/notifications.events";
import { option } from "../../../server/api/options/options";
import { problemOf, t3code } from "./t3code.client";
import { renewalDue, renewSignIn, SIGN_IN_WARNING_MS, signInState } from "./t3code.sign-in";
import { errorText } from "@tiny-agents/std";

const day = (at: number) => new Date(at).toISOString().slice(0, 10);

function publicBaseUrl(raw: string | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed || !URL.canParse(trimmed)) return null;
  const parsed = new URL(trimmed);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  parsed.username = "";
  parsed.password = "";
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString().replace(/\/+$/, "");
}

export function t3codeStatus(now = Date.now()): T3CodeStatusData {
  const signedIn = Boolean(option("t3codeToken")?.trim());
  const { expiresAt, renews } = signInState();
  const health = app().t3code.health;
  const base = {
    signedIn,
    tokenExpiresAt: expiresAt === undefined ? null : new Date(expiresAt),
    renews,
    checkedAt: health?.checkedAt ?? null,
    baseUrl: publicBaseUrl(option("t3codeUrl")),
  };
  if (!option("t3codeUrl")?.trim() || !signedIn) {
    return {
      ...base,
      ready: false,
      problem: "not_set_up",
      detail: "T3 Code is not set up. Add its server URL and sign in.",
    };
  }
  if (!option("t3codeOrchestratorThread")?.trim()) {
    return {
      ...base,
      ready: false,
      problem: "no_orchestrator",
      detail: "T3 Code has no orchestrator thread to hand work to. Add its thread id.",
    };
  }
  if (!renews && expiresAt !== undefined && expiresAt <= now) {
    return {
      ...base,
      ready: false,
      problem: "sign_in",
      detail: `The T3 Code sign-in ended on ${day(expiresAt)}. Sign in again.`,
    };
  }
  if (health?.problem) {
    return { ...base, ready: false, problem: health.problem, detail: health.detail };
  }
  if (!renews && expiresAt !== undefined && expiresAt - now < SIGN_IN_WARNING_MS) {
    return {
      ...base,
      ready: true,
      problem: "sign_in",
      detail: `The T3 Code sign-in ends on ${day(expiresAt)}. Sign in again before then, or coding work stops.`,
    };
  }
  return { ...base, ready: true, problem: null, detail: null };
}

export async function checkT3Code(): Promise<T3CodeStatusData> {
  try {
    await t3code().check();
  } catch (error) {
    if (problemOf(error) === "unreachable") {
      app().t3code.health = {
        problem: "unreachable",
        detail: errorText(error),
        checkedAt: new Date(),
      };
    }
  }
  return t3codeStatus();
}

export async function keepSignedIn(now = Date.now()): Promise<void> {
  if (renewalDue(now)) await renewSignIn(now);
  const status = t3codeStatus(now);
  if (status.problem !== "sign_in" || !status.detail) {
    app().t3code.warnedExpiry = undefined;
    return;
  }
  const key = status.tokenExpiresAt?.getTime() ?? 0;
  if (app().t3code.warnedExpiry === key) return;
  app().t3code.warnedExpiry = key;
  logger.warn({ detail: status.detail }, "T3 Code needs a new sign-in");
  notificationService.notify(t3codeSignIn(status.detail, key));
}
