import { stripVTControlCharacters } from "node:util";

const CLOSED =
  /has been closed|Target closed|Session closed|Connection closed|Browser closed|Not connected|Channel closed|ERR_STREAM_DESTROYED|ECONNRESET|EPIPE/i;

function messageOf(error: unknown): string {
  if (error instanceof AggregateError) return error.errors.map(messageOf).join("; ");
  return error instanceof Error ? error.message : String(error);
}

function isAlreadyClosed(error: unknown): boolean {
  return CLOSED.test(messageOf(error));
}

export function reportFailure(what: string, error: unknown): void {
  console.warn(`[browser] ${what}: ${messageOf(error).slice(0, 600)}`);
}

function isTimeout(error: unknown): boolean {
  if (error instanceof AggregateError) return error.errors.every(isTimeout);
  return error instanceof Error && error.name === "TimeoutError";
}

export const alreadyClosed =
  (what: string) =>
  (error: unknown): undefined => {
    if (!isAlreadyClosed(error)) reportFailure(`${what} failed, carrying on`, error);
    return undefined;
  };

export const callerSeesRejection = (forget?: () => void) => (): undefined => {
  forget?.();
  return undefined;
};

export const survived =
  (what: string) =>
  (error: unknown): undefined => {
    reportFailure(`${what} failed, carrying on`, error);
    return undefined;
  };

export function waitTimedOut(error: unknown): undefined {
  if (!isTimeout(error) && !isAlreadyClosed(error)) {
    reportFailure("a browser wait ended early, carrying on", error);
  }
  return undefined;
}

export async function metInTime(wait: Promise<unknown>): Promise<boolean> {
  try {
    await wait;
    return true;
  } catch (error) {
    if (isTimeout(error)) return false;
    throw error;
  }
}

const SNIPPET_LIMIT = 160;

function plainLog(error: unknown): string {
  return stripVTControlCharacters(messageOf(error));
}

export function notOnPage(label: string, isRef: boolean): Error {
  const hint = isRef
    ? "Refs change when the page changes: take browser_snapshot for new refs."
    : "Check the role and name in browser_snapshot.";
  return new Error(`${label} is not on the page now. ${hint} Nothing was done.`);
}

export function describeActionFailure(ref: string, error: unknown): Error {
  const log = plainLog(error);
  const covered = /- (<.+?>.*?) intercepts pointer events/.exec(log)?.[1];
  if (covered) {
    const cover = covered.length > SNIPPET_LIMIT ? `${covered.slice(0, SNIPPET_LIMIT)}…` : covered;
    return new Error(
      `${ref} is covered by ${cover}. Close or accept that first (find it with browser_snapshot), then try again. Nothing was done.`,
    );
  }
  if (/element is not enabled/.test(log)) return new Error(`${ref} is disabled. Nothing was done.`);
  if (/element is not visible/.test(log)) {
    return new Error(
      `${ref} is not visible. Open the menu or section that holds it, or scroll, then try again. Nothing was done.`,
    );
  }
  if (/element is not editable/.test(log)) {
    return new Error(`${ref} is read-only. Nothing was done.`);
  }
  const many = /strict mode violation: .*? resolved to (\d+) elements/.exec(log)?.[1];
  if (many) {
    return new Error(
      `${ref} matches ${many} elements. Add a name, exact: true or .nth(i), or use a ref from browser_snapshot. Nothing was done.`,
    );
  }
  if (isTimeout(error) && !/locator resolved to/.test(log))
    return notOnPage(ref, /^f?\d*e\d+$/.test(ref));
  const head = log.split("\n")[0] ?? log;
  return new Error(head.length > 300 ? `${head.slice(0, 300)}…` : head);
}
