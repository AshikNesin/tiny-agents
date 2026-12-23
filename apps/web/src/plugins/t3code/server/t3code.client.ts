import {
  createT3Code,
  T3NotSetUp,
  T3Offline,
  T3Refused,
  T3SignInNeeded,
  type T3Code,
} from "@tiny-agents/t3code";
import { t3codeFetch } from "./t3code.fetch";
import type { T3CodeProblem } from "../contract";
import { app } from "../../../server/app-root";
import { option } from "../../../server/api/options/options";
import { renewSignIn } from "./t3code.sign-in";
import { errorText } from "@tiny-agents/std";

export interface T3CodeHealth {
  problem: T3CodeProblem | null;
  detail: string | null;
  checkedAt: Date;
}

export function problemOf(error: unknown): T3CodeProblem {
  if (error instanceof T3SignInNeeded) return "sign_in";
  if (error instanceof T3NotSetUp) {
    return option("t3codeUrl")?.trim() && option("t3codeToken")?.trim()
      ? "no_orchestrator"
      : "not_set_up";
  }
  return "unreachable";
}

export function isT3CodeDown(error: unknown): boolean {
  return (
    error instanceof T3SignInNeeded ||
    error instanceof T3NotSetUp ||
    error instanceof T3Offline ||
    error instanceof T3Refused
  );
}

function note(error: unknown | undefined): void {
  app().t3code.health =
    error === undefined
      ? { problem: null, detail: null, checkedAt: new Date() }
      : {
          problem: problemOf(error),
          detail: errorText(error),
          checkedAt: new Date(),
        };
}

async function attempt<T>(call: () => Promise<T>): Promise<T> {
  try {
    const result = await call();
    note(undefined);
    return result;
  } catch (error) {
    if (isT3CodeDown(error)) note(error);
    throw error;
  }
}

async function renewing<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await attempt(call);
  } catch (error) {
    if (!(error instanceof T3SignInNeeded) || !(await renewSignIn())) throw error;
    return attempt(call);
  }
}

export function t3code(): T3Code {
  const raw = createT3CodeOnce();
  return {
    check: () => renewing(() => raw.check()),
    start: (request) => renewing(() => raw.start(request)),
    reply: (...args) => renewing(() => raw.reply(...args)),
    cancel: (...args) => renewing(() => raw.cancel(...args)),
    read: (...args) => renewing(() => raw.read(...args)),
    ended: (...args) => renewing(() => raw.ended(...args)),
  };
}

function createT3CodeOnce(): T3Code {
  const root = app().t3code;
  root.client ??= createT3Code({
    url: () => option("t3codeUrl"),
    token: () => option("t3codeToken"),
    orchestratorThread: () => option("t3codeOrchestratorThread"),
    fetch: t3codeFetch,
  });
  return root.client;
}
