import { isAlreadyClosed, reportFailure } from "@tiny-agents/sandbox-sdk/ssh";

function isTimeout(error: unknown): boolean {
  if (error instanceof AggregateError) return error.errors.every(isTimeout);
  return error instanceof Error && error.name === "TimeoutError";
}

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
