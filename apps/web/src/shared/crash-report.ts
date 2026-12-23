export interface FailedRequest {
  method: string;
  path: string;
  status: number;
}

export interface CrashReport {
  name: string;
  message: string;
  stack: string;
  componentStack: string;
  route: string;
  path: string;
  at: string;
  browser: string;
  viewport: string;
  plugin: string | null;
  requests: FailedRequest[];
}

export const CRASH_LIMITS = {
  message: 600,
  stack: 6_000,
  stackLines: 30,
  path: 200,
  browser: 300,
  requests: 10,
} as const;

const SEGMENT = /^(:?[\w-]{1,40}|\*)$/;
const FRAME_PLACE = /(?:https?|file|blob):\/\/[^\s/]*(\/[^\s?#:)]*)(?:\?[^\s:)]*)?:(\d+):(\d+)/;
const FRAME_NAME = /^(?:async |new )?[\w.$<>]+(?: \[as \w+\])?$/;
const CLEAN_FRAME =
  /^at (?:(?:async |new )?[\w.$<>]{1,80}(?: \[as \w{1,40}\])? )?\(?[\w@./-]{1,200}:\d+:\d+\)?$/;
const PLUGIN_SCRIPT = /\/owner-plugins\/([a-z][a-z0-9-]*)\/page\.js/;

export function masked(text: string): string {
  return text
    .replace(/\b[\w.+-]+@[\w-]+(\.[\w-]+)+\b/g, "<email>")
    .replace(/\b(https?:\/\/[^\s/"'<>)]+)[^\s"'<>)]*/g, "$1/…")
    .replace(/\+?\d[\d -]{5,}\d/g, "<number>");
}

function withoutSecrets(text: string): string {
  return text
    .replace(/\b(bearer|basic)\s+[\w.~+/=-]+/gi, "$1 <secret>")
    .replace(
      /\b((?:[\w-]*(?:token|secret|password|passwd|api[_-]?key|cookie|session|authorization))["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&)}]+)/gi,
      "$1<secret>",
    )
    .replace(/\beyJ[\w-]+\.[\w-]+(\.[\w-]*)?/g, "<secret>")
    .replace(/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{20,}\b/gi, "<id>");
}

function withoutQuotedText(text: string): string {
  return text.replace(
    /"([^"\n]*)"|`([^`\n]*)`|(?<!\w)'([^'\n]*)'(?!\w)/g,
    (whole: string, ...parts: (string | undefined)[]) => {
      const inside = parts.slice(0, 3).find((part) => part !== undefined) ?? "";
      return /\s/.test(inside.trim()) || inside.length > 40 ? '"<text>"' : whole;
    },
  );
}

export function cleanText(text: string, max: number = CRASH_LIMITS.message): string {
  return masked(withoutSecrets(withoutQuotedText(text))).slice(0, max);
}

function cleanPath(raw: string): string {
  const path = raw.replace(/[?#].*$/s, "");
  const segments = path.split("/");
  const vault = segments.indexOf("vault");
  return segments
    .map((segment, at) => {
      if (segment === "") return segment;
      if (vault !== -1 && at > vault + 1) return "…";
      return SEGMENT.test(segment) ? segment : "…";
    })
    .join("/")
    .slice(0, CRASH_LIMITS.path);
}

function cleanFrame(line: string): string | null {
  if (CLEAN_FRAME.test(line)) return line;
  const place = FRAME_PLACE.exec(line);
  const called = (/^\s*at\s+(.*)$/.exec(line)?.[1] ?? (place ? line.split("@")[0]! : ""))
    .replace(/\(?(?:https?|file|blob):\/\/.*$/, "")
    .replace(/ \([^)]*\)$/, "")
    .trim();
  const name = FRAME_NAME.test(called) ? called.slice(0, 80) : "";
  if (!place) return name ? `at ${name}` : null;
  const file = `${place[1]!.replace(/^\//, "")}:${place[2]}:${place[3]}`;
  return name ? `at ${name} (${file})` : `at ${file}`;
}

function cleanStack(stack: string): string {
  return stack
    .split("\n")
    .flatMap((line) => cleanFrame(line) ?? [])
    .slice(0, CRASH_LIMITS.stackLines)
    .join("\n")
    .slice(0, CRASH_LIMITS.stack);
}

export const pluginInStack = (stack: string): string | null =>
  PLUGIN_SCRIPT.exec(stack)?.[1] ?? null;

export function cleanReport(report: CrashReport): CrashReport {
  return {
    name: cleanText(report.name, 80),
    message: cleanText(report.message),
    stack: cleanStack(report.stack),
    componentStack: cleanStack(report.componentStack),
    route: cleanPath(report.route),
    path: cleanPath(report.path),
    at: report.at,
    browser: report.browser.replace(/[^\w .;:,()/+-]/g, "").slice(0, CRASH_LIMITS.browser),
    viewport: report.viewport,
    plugin: report.plugin,
    requests: report.requests.slice(-CRASH_LIMITS.requests).map((request) => ({
      method: request.method,
      path: cleanPath(request.path),
      status: request.status,
    })),
  };
}

export function reportText(report: CrashReport): string {
  return [
    `${report.name}: ${report.message}`,
    `Page: ${report.path} (route ${report.route})`,
    `Time: ${report.at}`,
    `Browser: ${report.browser}, ${report.viewport}`,
    ...(report.plugin ? [`Plugin: ${report.plugin}`] : []),
    "",
    "Stack:",
    report.stack || "not known",
    "",
    "Components:",
    report.componentStack || "not known",
    ...(report.requests.length > 0
      ? ["", "Failed requests:", ...report.requests.map((r) => `${r.method} ${r.path} ${r.status}`)]
      : []),
  ].join("\n");
}
