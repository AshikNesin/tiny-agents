const LINKABLE_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);

export type LinkTarget =
  | { kind: "internal"; href: string }
  | { kind: "external"; href: string }
  | { kind: "text"; href: string };

export function linkTarget(href: string, appOrigin: string): LinkTarget {
  if (!URL.canParse(href, appOrigin)) return { kind: "text", href };
  const url = new URL(href, appOrigin);
  if (!LINKABLE_PROTOCOLS.has(url.protocol)) return { kind: "text", href };
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { kind: "external", href };
  }
  if (url.origin !== appOrigin) return { kind: "external", href };
  return { kind: "internal", href: url.pathname + url.search + url.hash };
}
