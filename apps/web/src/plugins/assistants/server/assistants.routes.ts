import { z } from "zod";
import { parseBody, parseStringParam, requireUser } from "@groot/core/utils/controller.utils";
import { Boom } from "@groot/core/errors";
import { reply, routes } from "../../../server/api/routes";
import { assistantEndpoints as E } from "../contract";
import { getAgentRuntime } from "../../../server/api/bots/bots.runtime";
import { bindAssistant, decideAssistantApproval, listAssistants } from "./assistants.service";

const router = routes();

const bindSchema = z.object({ botId: z.string().min(1).nullable() });
const decideSchema = z.object({ decision: z.enum(["approved", "denied"]) });

router.on(E.list, async (c) => reply(c, await listAssistants(requireUser(c).userId)));

router.on(E.bind, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const { botId } = await parseBody(c, bindSchema);
  return reply(c, await bindAssistant(requireUser(c).userId, id, botId));
});

router.on(E.decide, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const taskId = Number(c.req.param("taskId"));
  if (!Number.isInteger(taskId)) throw Boom.badRequest("Invalid approval");
  const { decision } = await parseBody(c, decideSchema);
  return reply(
    c,
    await decideAssistantApproval(requireUser(c).userId, id, taskId, decision, getAgentRuntime()),
  );
});

export default router.hono;
