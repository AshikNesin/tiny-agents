import type { Context } from "hono";
import { z } from "zod";
import type { AppEnv } from "@groot/core/types";
import { Boom } from "@groot/core/errors";
import { parseBody } from "@groot/core/utils/controller.utils";
import { ownerPluginEndpoints as E } from "../../../shared/api/owner-plugins";
import { reply, routes } from "../routes";
import { deleteOwnerPlugin } from "./owner-plugins.delete";
import { undoOwnerPlugin } from "./owner-plugins.undo";
import {
  approve,
  ownerPluginHost,
  ownerPluginPages,
  runningOwnerPlugin,
  switchOff,
  viewOwnerPlugins,
} from "./owner-plugins.service";

const router = routes();

const DISPATCH = "/p/:id";

router.use("/owner-plugins/*", async (c, next) => {
  if (c.get("viewer").kind !== "owner") throw Boom.forbidden("Only the owner can manage plugins");
  await next();
});
router.use("/owner-plugins", async (c, next) => {
  if (c.get("viewer").kind !== "owner") throw Boom.forbidden("Only the owner can manage plugins");
  await next();
});
router.use(`${DISPATCH}/*`, async (c, next) => {
  if (c.get("viewer").kind !== "owner") throw Boom.forbidden("Only the owner can use plugins");
  await next();
});

router.on(E.list, async (c) => reply(c, await viewOwnerPlugins(ownerPluginHost())));

router.on(E.pages, (c) => reply(c, ownerPluginPages()));

const approveSchema = z.object({ hash: z.string().regex(/^[0-9a-f]{64}$/) });

router.on(E.approve, "signedIn", async (c) => {
  const { hash } = await parseBody(c, approveSchema);
  return reply(c, await approve(ownerPluginHost(), c.req.param("id"), hash));
});

router.on(E.switchOff, "signedIn", async (c) =>
  reply(c, await switchOff(ownerPluginHost(), c.req.param("id"))),
);

router.on(E.undo, "signedIn", async (c) => {
  const host = ownerPluginHost();
  const undone = await undoOwnerPlugin(host, c.req.param("id"));
  if (undone.status === "refused") throw Boom.conflict(undone.reason);
  return reply(c, await viewOwnerPlugins(host));
});

router.on(E.remove, "signedIn", async (c) => {
  const host = ownerPluginHost();
  await deleteOwnerPlugin(host, c.req.param("id"));
  return reply(c, await viewOwnerPlugins(host));
});

router.on(E.pageScript, (c) => {
  const { page } = runningOwnerPlugin(c.req.param("id"));
  if (page === null) throw Boom.notFound("This plugin has no page half");
  return c.body(page, 200, {
    "content-type": "text/javascript; charset=utf-8",
    "cache-control": "private, max-age=31536000, immutable",
  });
});

async function dispatch(c: Context<AppEnv>): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const plugin = runningOwnerPlugin(id);
  if (!plugin.handle) throw Boom.notFound(`The plugin "${id}" has no server half`);
  const url = new URL(c.req.url);
  const marker = `/p/${id}`;
  url.pathname = url.pathname.slice(url.pathname.indexOf(marker) + marker.length) || "/";
  return plugin.handle(new Request(url, c.req.raw));
}

router.get(`${DISPATCH}/*`, dispatch);
router.post(`${DISPATCH}/*`, "signedIn", dispatch);
router.put(`${DISPATCH}/*`, "signedIn", dispatch);
router.patch(`${DISPATCH}/*`, "signedIn", dispatch);
router.delete(`${DISPATCH}/*`, "signedIn", dispatch);

export default router.hono;
