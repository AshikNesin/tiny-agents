const MARKDOWN_LINK = /^\[([^\]]+)\]\((\S+)\)$/;
const T3_THREAD_V2_PREFIX = "t3-thread://v2/";

export interface T3ThreadRef {
  environmentId: string;
  threadId: string;
}

export interface T3ThreadHrefs {
  href: string;
  appHref: string;
}

export interface HandoffLink {
  text: string;
  href: string | null;
  appHref: string | null;
}

export function isWebHref(href: string): boolean {
  return href.startsWith("http://") || href.startsWith("https://");
}

function webUrl(value: string): string | null {
  if (!URL.canParse(value)) return null;
  const { protocol } = new URL(value);
  return protocol === "http:" || protocol === "https:" ? value : null;
}

function normalizeBaseUrl(baseUrl: string | null | undefined): string | null {
  const trimmed = baseUrl?.trim();
  if (!trimmed || !URL.canParse(trimmed)) return null;
  const parsed = new URL(trimmed);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
}

export function parseT3ThreadUri(value: string): T3ThreadRef | null {
  if (!value.startsWith(T3_THREAD_V2_PREFIX)) return null;
  const rest = value.slice(T3_THREAD_V2_PREFIX.length);
  const slash = rest.indexOf("/");
  if (slash <= 0) return null;
  const environmentId = rest.slice(0, slash);
  const threadId = rest.slice(slash + 1);
  if (!threadId || /\s/.test(environmentId) || /\s/.test(threadId)) return null;
  return { environmentId, threadId };
}

export function resolveT3ThreadHref(value: string, baseUrl?: string | null): T3ThreadHrefs | null {
  const ref = parseT3ThreadUri(value);
  if (!ref) return null;
  const encodedEnv = encodeURIComponent(ref.environmentId);
  const encodedThread = encodeURIComponent(ref.threadId);
  const appHref = `t3code://threads/${encodedEnv}/${encodedThread}`;
  const base = normalizeBaseUrl(baseUrl);
  const href = base ? `${base}/${encodedEnv}/${encodedThread}` : appHref;
  return { href, appHref };
}

function resolveTarget(
  value: string,
  baseUrl?: string | null,
): { href: string | null; appHref: string | null } {
  const t3 = resolveT3ThreadHref(value, baseUrl);
  if (t3) return t3;
  return { href: webUrl(value), appHref: null };
}

export function handoffLink(link: string, baseUrl?: string | null): HandoffLink {
  const text = link.trim();
  const markdown = MARKDOWN_LINK.exec(text);
  if (markdown) {
    const target = resolveTarget(markdown[2]!, baseUrl);
    return target.href
      ? { text: markdown[1]!, href: target.href, appHref: target.appHref }
      : { text, href: null, appHref: null };
  }
  const target = resolveTarget(text, baseUrl);
  return { text, href: target.href, appHref: target.appHref };
}
