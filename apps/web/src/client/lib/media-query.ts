import { useSyncExternalStore } from "react";

export const DESKTOP_QUERY = "(min-width: 768px)";

const supported = () => typeof window.matchMedia === "function";

export function matchesMedia(query: string): boolean {
  return supported() && window.matchMedia(query).matches;
}

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (change) => {
      if (!supported()) return () => undefined;
      const list = window.matchMedia(query);
      list.addEventListener("change", change);
      return () => list.removeEventListener("change", change);
    },
    () => matchesMedia(query),
    () => false,
  );
}
