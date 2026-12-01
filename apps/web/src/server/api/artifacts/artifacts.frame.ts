import { ARTIFACT_FRAME_CSP } from "../../../shared/api/artifacts";

const RESPONSE_CSP = [
  "sandbox allow-scripts",
  ...ARTIFACT_FRAME_CSP,
  "frame-ancestors 'self'",
].join("; ");

const SVG_PAGE_HEAD =
  '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%}' +
  "body{display:flex;align-items:center;justify-content:center}" +
  "svg{max-width:100%;max-height:100%;height:auto}</style></head><body>";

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
    var page = data.kind === "svg" ? ${JSON.stringify(SVG_PAGE_HEAD)} + data.content + "</body></html>" : data.content;
    document.open();
    document.write(page);
    document.close();
  });
  window.parent.postMessage({ type: "artifact.ready", nonce: nonce }, appOrigin);
})();
</script></body></html>`;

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
