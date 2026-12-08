import type { BrowserTransport } from "@tiny-agents/browser-sdk";

export interface BrowserRegion {
  locale: string;
  timezone: string;
}

export interface BrowserPlace<Env = unknown> {
  id: string;
  label: string;
  claims?(env: Env): boolean;
  transport(env: Env, region: BrowserRegion): BrowserTransport;
  liveViewHint?(env: Env): string | undefined;
}

export function chooseBrowserPlace<Env>(
  places: readonly BrowserPlace<Env>[],
  env: Env,
  chosen: string | undefined,
  fallback: string,
): BrowserPlace<Env> {
  const ids = places.map((place) => place.id).join(", ");
  if (chosen) {
    const place = places.find((candidate) => candidate.id === chosen);
    if (!place) throw new Error(`No plugin offers the browser place "${chosen}". Offered: ${ids}.`);
    return place;
  }
  const claimed = places.find((place) => place.claims?.(env));
  if (claimed) return claimed;
  const place = places.find((candidate) => candidate.id === fallback);
  if (!place) throw new Error(`No plugin offers the browser place "${fallback}". Offered: ${ids}.`);
  return place;
}
