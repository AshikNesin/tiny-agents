import { z } from "zod";
import { parseBody } from "@groot/core/utils/controller.utils";
import { reply, routes } from "../routes";
import { reviewEndpoints as R } from "../../../shared/api/reviews";
import { decideFinding, startAgentReview } from "./reviews.findings";
import {
  archiveReview,
  getReview,
  listReviews,
  openReview,
  replyToReviewThread,
  resolveReviewThread,
  reviewThreads,
  submitReview,
} from "./reviews.service";

const router = routes();

router.on(R.list, async (c) => reply(c, await listReviews()));

router.on(R.open, "signedIn", async (c) => {
  const { pr } = await parseBody(c, z.object({ pr: z.string().trim().min(1).max(500) }));
  return reply(c, await openReview(pr), 201);
});

router.on(R.get, async (c) => reply(c, await getReview(c.req.param("review"))));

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

router.on(R.archive, "signedIn", async (c) => {
  await archiveReview(c.req.param("review"));
  return reply(c, { archived: true });
});

export default router.hono;
