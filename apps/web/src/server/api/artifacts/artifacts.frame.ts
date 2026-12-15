import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { ARTIFACT_FRAME_CSP } from "../../../shared/api/artifacts";

export const RESPONSE_CSP = [
  "sandbox allow-scripts",
  ...ARTIFACT_FRAME_CSP,
  "frame-ancestors 'self'",
].join("; ");

const SVG_PAGE_HEAD =
  '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%}' +
  "body{display:flex;align-items:center;justify-content:center}" +
  "svg{max-width:100%;max-height:100%;height:auto}</style></head><body>";

const PALETTES = {
  light: {
    scheme: "light",
    fg: "#1f2328",
    bg: "#fff",
    link: "#0969da",
    line: "#d0d7de",
    soft: "#f6f8fa",
  },
  dark: {
    scheme: "dark",
    fg: "#e6edf3",
    bg: "#0d1117",
    link: "#4493f8",
    line: "#30363d",
    soft: "#161b22",
  },
} as const;

function fragmentHead(theme: keyof typeof PALETTES): string {
  const p = PALETTES[theme];
  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
    `:root{color-scheme:${p.scheme}}` +
    `body{margin:0 auto;max-width:48rem;padding:1.5rem;font:16px/1.6 system-ui,sans-serif;color:${p.fg};background:${p.bg}}` +
    `h1,h2,h3{line-height:1.25}a{color:${p.link}}` +
    `table{border-collapse:collapse}th,td{border:1px solid ${p.line};padding:.4rem .6rem;text-align:left}th{background:${p.soft}}` +
    `code,pre{font-family:ui-monospace,monospace;background:${p.soft};border-radius:4px}pre{padding:.8rem;overflow:auto}` +
    "img,canvas,svg,video{max-width:100%;height:auto}" +
    "</style></head><body>"
  );
}

const FRAGMENT_PAGE_HEAD = fragmentHead("light");

const WHOLE_DOCUMENT = /^\s*(<!--[\s\S]*?-->\s*)*<(!doctype|html)/i;

export function artifactPage(kind: "html" | "svg", content: string): string {
  if (kind === "svg") return `${SVG_PAGE_HEAD}${content}</body></html>`;
  return WHOLE_DOCUMENT.test(content) ? content : `${FRAGMENT_PAGE_HEAD}${content}</body></html>`;
}

const SHELL = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"></head><body><script>
(function () {
  var appOrigin = new URL(document.URL).origin;
  var bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  var nonce = Array.prototype.map.call(bytes, function (b) {
    return ("0" + b.toString(16)).slice(-2);
  }).join("");
  var rendered = false;
  window.addEventListener("message", function (event) {
    if (rendered || event.source !== window.parent) return;
    if (event.origin !== appOrigin) return;
    var data = event.data;
    if (!data || data.type !== "artifact.render" || data.nonce !== nonce || typeof data.content !== "string") return;
    rendered = true;
    var whole = ${WHOLE_DOCUMENT}.test(data.content);
    var page = data.kind === "svg" ? ${JSON.stringify(SVG_PAGE_HEAD)} + data.content + "</body></html>"
      : whole ? data.content
      : (data.theme === "dark" ? ${JSON.stringify(fragmentHead("dark"))} : ${JSON.stringify(FRAGMENT_PAGE_HEAD)}) + data.content + "</body></html>";
    document.open();
    document.write(page);
    document.close();
  });
  window.parent.postMessage({ type: "artifact.ready", nonce: nonce }, appOrigin);
})();
</script></body></html>`;

const SHELF: Record<string, () => string> = {
  "chart.js": () =>
    readFileSync(
      path.join(
        path.dirname(createRequire(import.meta.url).resolve("chart.js")),
        "chart.umd.min.js",
      ),
      "utf8",
    ),
};

export function artifactLibResponse(file: string): Response {
  const load = Object.hasOwn(SHELF, file) ? SHELF[file] : undefined;
  if (!load) return new Response("Not found", { status: 404 });
  return new Response(load(), {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function artifactFrameResponse(): Response {
  return new Response(SHELL, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": RESPONSE_CSP,
      "Cache-Control": "public, max-age=300",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Permissions-Policy":
        "camera=(), microphone=(), geolocation=(), usb=(), payment=(), clipboard-read=()",
    },
  });
}
