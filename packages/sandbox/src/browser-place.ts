import type { BrowserTransport } from "@tiny-agents/browser-sdk";
import type { PlaceField } from "./place";

export interface BrowserRegion {
  locale: string;
  timezone: string;
}

export interface BrowserPlaceInput<Key extends string, Env> {
  env: Env;
  setting(key: Key): string | undefined;
}

export interface BrowserPlace<
  Key extends string = string,
  Env = unknown,
  Field extends PlaceField = PlaceField,
> {
  id: string;
  label: string;
  note?: string;
  options?: Readonly<Record<Key, Field>>;
  claims?(input: BrowserPlaceInput<Key, Env>): boolean;
  transport(input: BrowserPlaceInput<Key, Env>, region: BrowserRegion): BrowserTransport;
  sandboxProfilesDir?: string;
  liveViewHint?(input: BrowserPlaceInput<Key, Env>): string | undefined;
}

export function chooseBrowserPlace<Place extends BrowserPlace<string, Env>, Env>(
  places: readonly Place[],
  input: (place: Place) => BrowserPlaceInput<string, Env>,
  chosen: string | undefined,
  fallback: string,
): Place {
  const ids = places.map((place) => place.id).join(", ");
  if (chosen) {
    const place = places.find((candidate) => candidate.id === chosen);
    if (!place) throw new Error(`No plugin offers the browser place "${chosen}". Offered: ${ids}.`);
    return place;
  }
  const claimed = places.find((place) => place.claims?.(input(place)));
  if (claimed) return claimed;
  const place = places.find((candidate) => candidate.id === fallback);
  if (!place) throw new Error(`No plugin offers the browser place "${fallback}". Offered: ${ids}.`);
  return place;
}
