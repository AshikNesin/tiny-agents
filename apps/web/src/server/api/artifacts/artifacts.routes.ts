import { z } from "zod";
import { parseBody, parseStringParam } from "@groot/core/utils/controller.utils";
import type { AppContext } from "@groot/core/types";
import { Boom } from "@groot/core/errors";
import { reply, routes } from "../routes";
import { artifactEndpoints as E, artifactFrame } from "../../../shared/api/artifacts";
import {
  artifactDetail,
  artifactLibrary,
  artifactVersion,
  restoreArtifact,
} from "./artifacts.service";
import { artifactFrameResponse } from "./artifacts.frame";

const router = routes();

const restoreSchema = z.object({ seq: z.number().int().min(1) });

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

router.on(E.restore, "signedIn", async (c) => {
  const { botId, artifactId } = params(c);
  const { seq } = await parseBody(c, restoreSchema);
  return reply(c, restoreArtifact(botId, artifactId, seq));
});

export default router.hono;

const frame = routes();

frame.on(artifactFrame, () => artifactFrameResponse());

export const artifactFrameRouter = frame.hono;
