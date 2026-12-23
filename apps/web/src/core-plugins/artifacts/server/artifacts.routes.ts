import { z } from "zod";
import { parseBody, parseStringParam } from "@groot/core/utils/controller.utils";
import type { AppContext } from "@groot/core/types";
import { Boom } from "@groot/core/errors";
import { sanitizeFileName } from "@groot/core/storage/storage.utils";
import { MAX_ARTIFACT_CHARS, isBinaryKind } from "@tiny-agents/agent";
import { reply, routes } from "../../../server/api/routes";
import {
  artifactEndpoints as E,
  artifactFrame,
  artifactLib,
  artifactRaw as rawPage,
} from "../contract";
import { sniffImage } from "../../../server/api/uploads/uploads.prepare";
import {
  artifactDetail,
  artifactLibrary,
  artifactRaw,
  artifactVersion,
  restoreArtifact,
  saveArtifact,
} from "./artifacts.service";
import {
  RESPONSE_CSP,
  artifactFrameResponse,
  artifactLibResponse,
  artifactPage,
} from "./artifacts.frame";

const router = routes();

const restoreSchema = z.object({ seq: z.number().int().min(1) });

const saveSchema = z.object({
  baseSeq: z.number().int().min(1),
  content: z.string().max(MAX_ARTIFACT_CHARS),
});

function params(c: AppContext) {
  return {
    botId: parseStringParam(c.req.param("id"), "id"),
    artifactId: parseStringParam(c.req.param("artifactId"), "artifactId"),
  };
}

function parseSeq(raw: string | undefined): number {
  const seq = Number(raw);
  if (!Number.isInteger(seq) || seq < 1) throw Boom.badRequest("Invalid version");
  return seq;
}

router.on(E.list, (c) => reply(c, artifactLibrary()));

router.on(E.detail, (c) => {
  const { botId, artifactId } = params(c);
  return reply(c, artifactDetail(botId, artifactId));
});

router.on(E.version, (c) => {
  const { botId, artifactId } = params(c);
  return reply(c, artifactVersion(botId, artifactId, parseSeq(c.req.param("seq"))));
});

router.on(rawPage, (c) => {
  const { botId, artifactId } = params(c);
  const { bytes, name, kind } = artifactRaw(botId, artifactId, parseSeq(c.req.param("seq")));
  if (kind === "html" || kind === "svg") {
    return c.body(artifactPage(kind, bytes.toString("utf8")), 200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": RESPONSE_CSP,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex",
      "Cache-Control": "private, max-age=31536000, immutable",
    });
  }
  const image = kind === "image" ? sniffImage(bytes) : undefined;
  const text = !isBinaryKind(kind);
  return c.body(new Uint8Array(bytes), 200, {
    "Content-Type": image ?? (text ? "text/plain; charset=utf-8" : "application/octet-stream"),
    "Content-Disposition": `${image || text ? "inline" : "attachment"}; ${sanitizeFileName(name)}`,
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex",
    "Cache-Control": "private, max-age=31536000, immutable",
    "Content-Length": String(bytes.byteLength),
  });
});

router.on(E.restore, "signedIn", async (c) => {
  const { botId, artifactId } = params(c);
  const { seq } = await parseBody(c, restoreSchema);
  return reply(c, restoreArtifact(botId, artifactId, seq));
});

router.on(E.save, "signedIn", async (c) => {
  const { botId, artifactId } = params(c);
  const { baseSeq, content } = await parseBody(c, saveSchema);
  return reply(c, saveArtifact(botId, artifactId, baseSeq, content));
});

export default router.hono;

const frame = routes();

frame.on(artifactFrame, () => artifactFrameResponse());

frame.on(artifactLib, (c) => artifactLibResponse(c.req.param("file") ?? ""));

export const artifactFrameRouter = frame.hono;
