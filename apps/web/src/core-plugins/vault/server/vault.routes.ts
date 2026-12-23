import { reply, routes } from "../../../server/api/routes";
import { Boom } from "@groot/core/errors";
import { authRateLimiter } from "@groot/core/middlewares/rate-limit.middleware";
import * as passkeyService from "@groot/core/passkey/passkey.service";
import type { AppContext, Middleware } from "@groot/core/types";
import {
  parseBody,
  parseQuery,
  parseStringParam,
  requireUser,
} from "@groot/core/utils/controller.utils";
import * as admin from "../../../server/api/vault/vault.admin.service";
import * as requests from "../../../server/api/vault/vault.requests.service";
import {
  createItemSchema,
  deleteQuerySchema,
  linkItemSchema,
  patchValueSchema,
  revealSchema,
  stepUpSchema,
  submitCredentialsSchema,
  updateItemSchema,
} from "../../../server/api/vault/vault.schema";
import { issueStepUp, assertStepUp, verifyPassword } from "../../../server/api/vault/vault.stepup";
import { vaultEndpoints as E } from "../../../shared/api/vault";

const vaultNoStore: Middleware = async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
  c.header("Pragma", "no-cache");
};

const router = routes();

router.hono.use("/vault/*", vaultNoStore);

const handleParam = (c: AppContext) =>
  parseStringParam(c.req.param("handle"), "handle").toLowerCase();

function taskParam(c: AppContext): number {
  const taskId = Number(parseStringParam(c.req.param("taskId"), "taskId"));
  if (!Number.isInteger(taskId) || taskId <= 0) throw Boom.badRequest("Invalid request id");
  return taskId;
}

router.on(E.overview, async (c) => {
  return reply(c, await admin.overview({ refresh: c.req.query("refresh") === "1" }));
});

router.on(E.detail, async (c) => {
  return reply(c, await admin.detail(handleParam(c)));
});

router.on(E.stepUpOptions, "signedIn", [authRateLimiter], async (c) => {
  const { email } = requireUser(c);
  return reply(c, await passkeyService.generateAuthenticationOptions({ email }));
});

router.on(E.stepUp, "signedIn", [authRateLimiter], async (c) => {
  const { userId } = requireUser(c);
  const body = await parseBody(c, stepUpSchema);
  if ("password" in body) {
    if (!(await verifyPassword(userId, body.password))) throw Boom.unauthorized("Wrong password");
  } else {
    const user = await passkeyService.authenticatePasskey({
      response: body.passkey as unknown as Parameters<
        typeof passkeyService.authenticatePasskey
      >[0]["response"],
    });
    if (user.id !== userId) throw Boom.forbidden("That passkey belongs to someone else");
  }
  return reply(c, issueStepUp(userId));
});

router.on(E.create, "signedIn", async (c) => {
  const body = await parseBody(c, createItemSchema);
  return reply(c, await admin.createItem(body), 201);
});

router.on(E.link, "stepUp", async (c) => {
  const body = await parseBody(c, linkItemSchema);
  return reply(c, await admin.linkItem(body), 201);
});

router.on(E.moveToOnePassword, "signedIn", async (c) => {
  return reply(c, await admin.moveLocalItemsToOnePassword());
});

router.on(E.update, "stepUpForSome", async (c) => {
  const handle = handleParam(c);
  const body = await parseBody(c, updateItemSchema);
  if (body.urls !== undefined || body.policy !== undefined) assertStepUp(c);
  return reply(c, await admin.updateItem(handle, body));
});

router.on(E.setValue, "signedIn", async (c) => {
  const body = await parseBody(c, patchValueSchema);
  return reply(c, await admin.updateItem(handleParam(c), { values: { [body.field]: body.value } }));
});

router.on(E.remove, "stepUp", async (c) => {
  return reply(c, await admin.deleteItem(handleParam(c), parseQuery(c, deleteQuerySchema)));
});

router.on(E.reveal, "stepUp", async (c) => {
  const body = await parseBody(c, revealSchema);
  return reply(c, await admin.reveal(handleParam(c), body.field, body.purpose));
});

router.on(E.request, async (c) => {
  return reply(c, await requests.requestView(taskParam(c)));
});

router.on(E.submitRequest, "signedIn", async (c) => {
  const taskId = taskParam(c);
  const body = await parseBody(c, submitCredentialsSchema);
  return reply(c, await requests.submitRequest(taskId, body));
});

router.on(E.cancelRequest, "signedIn", async (c) => {
  return reply(c, await requests.cancelRequest(taskParam(c)));
});

export default router.hono;
