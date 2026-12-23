import { z } from "zod";
import { Boom } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import { authRateLimiter } from "@groot/core/middlewares/rate-limit.middleware";
import { verifySessionToken } from "@groot/core/session";
import { readSessionToken } from "@groot/core/session/cookie";
import type { AppContext } from "@groot/core/types";
import { createId } from "@groot/core/utils/id.utils";
import { parseBody } from "@groot/core/utils/controller.utils";
import { t3codeEndpoints as E, t3codeSignInCallback } from "../contract";
import { reply, routes } from "../../../server/api/routes";
import { announcePluginChange } from "../../../server/api/bots/bots.events";
import { getHandoff, listHandoffs, viewHandoff } from "./handoffs.service";
import { dismissHandoff } from "./handoffs.store";
import { workerOf } from "./handoffs.worker";
import { finishSignIn, startSignIn } from "./t3code.sign-in";
import { checkT3Code, t3codeStatus } from "./t3code.status";

const router = routes();

router.on(E.status, (c) => reply(c, t3codeStatus()));

router.on(E.check, "signedIn", async (c) => reply(c, await checkT3Code()));

router.on(E.signIn, "signedIn", async (c) => reply(c, await startSignIn(c.get("user")!.userId)));

router.on(E.handoffs, async (c) => reply(c, await listHandoffs()));

router.on(E.handoff, async (c) => reply(c, await viewHandoff(c.req.param("id"))));

const replySchema = z.object({ text: z.string().trim().min(1).max(20_000) });

router.on(E.reply, "signedIn", async (c) => {
  const row = await getHandoff(c.req.param("id"));
  const { text } = await parseBody(c, replySchema);
  const failed = await workerOf(row).send(row, text, createId());
  if (failed) throw Boom.upstreamFailed(failed.error);
  announcePluginChange({ type: "tasks.changed" });
  return reply(c, await viewHandoff(row.id));
});

router.on(E.stop, "signedIn", async (c) => {
  const row = await getHandoff(c.req.param("id"));
  const result = await workerOf(row).stop(row);
  if ("error" in result) throw Boom.upstreamFailed(result.error);
  announcePluginChange({ type: "tasks.changed" });
  return reply(c, await viewHandoff(row.id));
});

router.on(E.dismiss, "signedIn", async (c) => {
  const row = await getHandoff(c.req.param("id"));
  if (!(await dismissHandoff(row.id))) {
    throw Boom.conflict("Only a hand-off that is waiting for you can be dismissed");
  }
  announcePluginChange({ type: "tasks.changed" });
  return reply(c, await viewHandoff(row.id));
});

export default router.hono;

const open = routes();

async function viewerOf(c: AppContext): Promise<number | undefined> {
  const token = readSessionToken(c);
  if (!token) return undefined;
  try {
    return (await verifySessionToken(token)).userId;
  } catch {
    return undefined;
  }
}

function single(c: AppContext, name: string): string | undefined {
  const values = c.req.queries(name);
  return values?.length === 1 ? values[0] : undefined;
}

open.on(t3codeSignInCallback, [authRateLimiter], async (c) => {
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  const code = single(c, "code");
  const state = single(c, "state");
  let error = single(c, "error_description") ?? single(c, "error");
  if (!error && code && state) {
    try {
      await finishSignIn(state, code, await viewerOf(c));
      await checkT3Code();
    } catch (cause) {
      logger.warn({ error: cause }, "T3 Code: the sign-in failed");
      error = cause instanceof Error ? cause.message : "The sign-in failed";
    }
  } else if (!error) {
    error = "The sign-in page sent no code.";
  }
  const payload = JSON.stringify({ type: "tiny-agents:oauth", id: "t3code", error }).replace(
    /</g,
    "\\u003c",
  );
  return c.html(
    `<!doctype html><meta charset="utf-8"><title>Sign-in</title><script>` +
      `if (window.opener) { window.opener.postMessage(${payload}, location.origin); window.close(); }` +
      ` else { location.replace("/settings/t3code"); }` +
      `</script>`,
    200,
  );
});

export const t3codeOpenRoutes = open.hono;
