import { apiClient } from "@groot/shell/lib/api";
import {
  cleanReport,
  CRASH_LIMITS,
  pluginInStack,
  type CrashReport,
  type FailedRequest,
} from "../../shared/crash-report";

const UNKNOWN_ROUTE = "unknown";

const componentStacks = new WeakMap<object, string>();
const failedRequests: FailedRequest[] = [];
let reloading = false;
let findRoute: (path: string) => string | undefined = () => undefined;

export const isReloading = (): boolean => reloading;

export function reloadPage(): void {
  reloading = true;
  window.location.reload();
}

export function setRouteFinder(find: (path: string) => string | undefined): void {
  findRoute = find;
}

export function noteCrash(error: unknown, info: { componentStack?: string | null }): void {
  if (typeof error === "object" && error !== null && info.componentStack) {
    componentStacks.set(error, info.componentStack);
  }
}

export function watchFailedRequests(): () => void {
  return apiClient.onFailure((call) => {
    failedRequests.push(call);
    if (failedRequests.length > CRASH_LIMITS.requests) failedRequests.shift();
  });
}

function described(error: unknown): { name: string; message: string; stack: string } {
  if (error instanceof Error) {
    return { name: error.name, message: error.message, stack: error.stack ?? "" };
  }
  const { status, statusText } = (error ?? {}) as { status?: unknown; statusText?: unknown };
  if (typeof status === "number") {
    return { name: "RouteError", message: `${status} ${String(statusText ?? "")}`, stack: "" };
  }
  return { name: "Error", message: `The app threw a value of type ${typeof error}`, stack: "" };
}

const CHUNK_FAILED =
  /dynamically imported module|importing a module script failed|error loading dynamically|unable to preload css/i;

export const isMissingChunk = (error: unknown): boolean =>
  error instanceof Error && CHUNK_FAILED.test(error.message);

export const crashedPlugin = (error: unknown): string | null =>
  error instanceof Error ? pluginInStack(error.stack ?? "") : null;

function routeOf(path: string): string {
  try {
    return findRoute(path) ?? UNKNOWN_ROUTE;
  } catch {
    return UNKNOWN_ROUTE;
  }
}

export function crashReport(error: unknown, plugin: string | null): CrashReport {
  const { pathname } = window.location;
  return cleanReport({
    ...described(error),
    componentStack:
      typeof error === "object" && error !== null ? (componentStacks.get(error) ?? "") : "",
    route: routeOf(pathname),
    path: pathname,
    at: new Date().toISOString(),
    browser: navigator.userAgent,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    plugin,
    requests: [...failedRequests],
  });
}
