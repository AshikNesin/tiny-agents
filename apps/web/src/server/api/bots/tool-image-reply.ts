import type { AppContext } from "@groot/core/types";
import type { ToolImage } from "@tiny-agents/agent";

export function imageReply(c: AppContext, image: ToolImage) {
  const bytes = Buffer.from(image.data, "base64");
  return c.body(bytes, 200, {
    "X-Content-Type-Options": "nosniff",
    "Content-Type": image.mimeType,
    "Cache-Control": "private, max-age=31536000, immutable",
    "Content-Length": String(bytes.byteLength),
  });
}
