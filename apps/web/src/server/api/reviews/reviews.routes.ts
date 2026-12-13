import { z } from "zod";
import { Boom } from "@groot/core/errors";
import { parseBody } from "@groot/core/utils/controller.utils";
import { reply, routes } from "../routes";
import { reviewEndpoints as R } from "../../../shared/api/reviews";
import { decideFinding, startAgentReview } from "./reviews.findings";
import {
  inboxSettings,
  inboxSettingsChange,
  reviewInbox,
  saveInboxSettings,
} from "./reviews.inbox";
import {
  archiveReview,
  askReview,
  discardReviewChanges,
  getReview,
  listReviews,
  openReview,
  pushReview,
  replyToReviewThread,
  resolveReviewThread,
  reviewTerminal,
  reviewThreads,
  sendCommentsToThread,
  submitReview,
  suggestReviewChanges,
} from "./reviews.service";

const router = routes();

router.on(R.list, async (c) => reply(c, await listReviews()));

router.on(R.open, "signedIn", async (c) => {
  const { pr } = await parseBody(c, z.object({ pr: z.string().trim().min(1).max(500) }));
  return reply(c, await openReview(pr), 201);
});

const inboxQuery = z.object({
  days: z.coerce.number().int().min(1).max(365).optional(),
  repo: z.string().trim().min(1).max(200).optional(),
  drafts: z.enum(["hide"]).optional(),
});

router.on(R.inbox, async (c) => {
  const query = inboxQuery.safeParse(c.req.query());
  if (!query.success) throw Boom.badRequest("Cannot read that filter.");
  return reply(c, await reviewInbox(query.data));
});

router.on(R.settings, async (c) => reply(c, await inboxSettings()));

router.on(R.saveSettings, "signedIn", async (c) => {
  const change = await parseBody(c, inboxSettingsChange);
  return reply(c, await saveInboxSettings(change));
});

router.on(R.get, async (c) => reply(c, await getReview(c.req.param("review"))));

router.on(R.ask, "signedIn", async (c) => {
  const { message, model } = await parseBody(
    c,
    z.object({
      message: z.string().trim().min(1).max(100_000),
      model: z.string().trim().min(1).max(200).optional(),
    }),
  );
  return reply(c, await askReview(c.req.param("review"), message, model));
});

router.on(R.agentReview, "signedIn", async (c) =>
  reply(c, await startAgentReview(c.req.param("review"))),
);

router.on(R.decideFinding, "signedIn", async (c) => {
  const decision = await parseBody(
    c,
    z.union([
      z.object({ action: z.literal("add"), body: z.string().max(10_000).optional() }),
      z.object({ action: z.literal("dismiss") }),
    ]),
  );
  return reply(c, await decideFinding(c.req.param("review"), c.req.param("finding"), decision));
});

router.on(R.toThread, "signedIn", async (c) =>
  reply(c, await sendCommentsToThread(c.req.param("review"))),
);

router.on(R.submit, "signedIn", async (c) => {
  const body = await parseBody(
    c,
    z.object({
      event: z.enum(["COMMENT", "APPROVE", "REQUEST_CHANGES"]),
      body: z.string().max(65_000).optional(),
    }),
  );
  return reply(c, await submitReview(c.req.param("review"), body));
});

router.on(R.threads, async (c) => reply(c, await reviewThreads(c.req.param("review"))));

router.on(R.reply, "signedIn", async (c) => {
  const { body } = await parseBody(c, z.object({ body: z.string().trim().min(1).max(65_000) }));
  await replyToReviewThread(c.req.param("review"), c.req.param("thread"), body);
  return reply(c, { replied: true });
});

router.on(R.resolve, "signedIn", async (c) => {
  await resolveReviewThread(c.req.param("review"), c.req.param("thread"));
  return reply(c, { resolved: true });
});

router.on(R.push, "signedIn", async (c) => {
  const { message } = await parseBody(
    c,
    z.object({ message: z.string().trim().min(1).max(10_000) }),
  );
  return reply(c, await pushReview(c.req.param("review"), message));
});

router.on(R.discard, "signedIn", async (c) => {
  await discardReviewChanges(c.req.param("review"));
  return reply(c, { discarded: true });
});

router.on(R.suggest, "signedIn", async (c) =>
  reply(c, await suggestReviewChanges(c.req.param("review"))),
);

router.on(R.terminal, "signedIn", async (c) =>
  reply(c, await reviewTerminal(c.req.param("review")), 201),
);

router.on(R.archive, "signedIn", async (c) => {
  await archiveReview(c.req.param("review"));
  return reply(c, { archived: true });
});

export default router.hono;
