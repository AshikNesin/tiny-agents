import { z } from "zod";
import { Boom } from "@groot/core/errors";
import { parseBody } from "@groot/core/utils/controller.utils";
import { reply, routes } from "../routes";
import { pullEndpoints as PR } from "../../../shared/api/pulls";
import { threadParam } from "../code/code.threads";
import { checkLog } from "./pulls.checks";
import {
  armYoloMerge,
  cancelYoloMerge,
  editPull,
  linkPull,
  manualPass,
  mergePull,
  publish,
  pushBase,
  setAutofix,
  setPullDraft,
  threadPulls,
  unlinkPull,
} from "./pulls.service";

const router = routes();

router.on(PR.pulls, async (c) => {
  const fresh = c.req.query("fresh") !== "false";
  return reply(c, await threadPulls(threadParam(c.req.param("id")), fresh));
});

router.on(PR.checkLog, async (c) => {
  const job = Number(c.req.param("job"));
  if (!Number.isSafeInteger(job) || job < 1) throw Boom.badRequest("Not a job id.");
  return reply(c, await checkLog(threadParam(c.req.param("id")), job));
});

router.on(PR.publish, "signedIn", async (c) => {
  const id = threadParam(c.req.param("id"));
  const body = await parseBody(
    c,
    z.object({
      title: z.string().trim().max(250).optional(),
      body: z.string().max(60_000).optional(),
      commit: z.boolean().optional(),
    }),
  );
  await publish(id, body);
  return reply(c, await threadPulls(id, false), 201);
});

router.on(PR.pushBase, "signedIn", async (c) => {
  const id = threadParam(c.req.param("id"));
  await pushBase(id);
  return reply(c, await threadPulls(id, false));
});

router.on(PR.link, "signedIn", async (c) => {
  const id = threadParam(c.req.param("id"));
  const { number } = await parseBody(c, z.object({ number: z.number().int().min(1) }));
  await linkPull(id, number);
  return reply(c, await threadPulls(id), 201);
});

router.on(PR.unlink, "signedIn", async (c) => {
  const id = threadParam(c.req.param("id"));
  await unlinkPull(id);
  return reply(c, await threadPulls(id, false));
});

router.on(PR.autofix, "signedIn", async (c) => {
  const id = threadParam(c.req.param("id"));
  const { enabled } = await parseBody(c, z.object({ enabled: z.boolean() }));
  await setAutofix(id, enabled);
  return reply(c, await threadPulls(id, false));
});

const workflowName = z.enum(["fix_ci", "address_comments", "resolve_conflicts"]);

router.on(PR.runWorkflow, "signedIn", async (c) => {
  const id = threadParam(c.req.param("id"));
  const name = workflowName.safeParse(c.req.param("name"));
  if (!name.success) throw Boom.notFound("No such workflow");
  const result = await manualPass(id, name.data);
  return reply(c, { ...result, view: await threadPulls(id, false) });
});

router.on(PR.editPull, "signedIn", async (c) => {
  const id = threadParam(c.req.param("id"));
  const change = await parseBody(
    c,
    z
      .object({
        title: z.string().trim().min(1).max(256).optional(),
        body: z.string().max(65_536).optional(),
      })
      .refine((v) => v.title !== undefined || v.body !== undefined, "Nothing to change."),
  );
  await editPull(id, change);
  return reply(c, await threadPulls(id, false));
});

router.on(PR.merge, "signedIn", async (c) => {
  const id = threadParam(c.req.param("id"));
  const { method } = await parseBody(
    c,
    z.object({ method: z.enum(["merge", "squash", "rebase"]).optional() }),
  );
  await mergePull(id, method);
  return reply(c, await threadPulls(id, false));
});

router.on(PR.yoloMerge, "signedIn", async (c) => {
  const id = threadParam(c.req.param("id"));
  const { method } = await parseBody(
    c,
    z.object({ method: z.enum(["merge", "squash", "rebase"]) }),
  );
  await armYoloMerge(id, method);
  return reply(c, await threadPulls(id, false));
});

router.on(PR.callOffYoloMerge, "signedIn", async (c) => {
  const id = threadParam(c.req.param("id"));
  await cancelYoloMerge(id);
  return reply(c, await threadPulls(id, false));
});

router.on(PR.setDraft, "signedIn", async (c) => {
  const id = threadParam(c.req.param("id"));
  const { draft } = await parseBody(c, z.object({ draft: z.boolean() }));
  await setPullDraft(id, draft);
  return reply(c, await threadPulls(id, false));
});

export default router.hono;
