import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { Boom } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import { codeFindings, codeReviews, db, type CodeFindingRow } from "../../db";
import type { FindingView } from "../../../shared/api/reviews";
import { isReviewRequest, parseReviewReport, reviewRequest } from "../../../shared/review-report";
import type { CodeHub } from "../code/code.hub";
import { getProject, withWorkflowInstructions } from "../code/code.projects";
import { askReview, reviewComments } from "./reviews.service";

const view = (row: CodeFindingRow): FindingView => ({
  id: row.id,
  severity: row.severity,
  title: row.title,
  body: row.body,
  path: row.path,
  line: row.line,
  state: row.state,
});

async function findingsOf(reviewId: string): Promise<FindingView[]> {
  const rows = await db
    .select()
    .from(codeFindings)
    .where(eq(codeFindings.reviewId, reviewId))
    .orderBy(asc(codeFindings.createdAt));
  return rows.map(view);
}

export async function startAgentReview(reviewId: string): Promise<{ threadId: string }> {
  const [review] = await db.select().from(codeReviews).where(eq(codeReviews.id, reviewId));
  if (!review) throw Boom.notFound("No such review");
  const project = await getProject(review.projectId);
  const claimed = await db
    .update(codeReviews)
    .set({ reviewingSince: new Date() })
    .where(and(eq(codeReviews.id, reviewId), isNull(codeReviews.reviewingSince)))
    .returning({ id: codeReviews.id });
  if (claimed.length === 0) throw Boom.conflict("The agent is already reviewing this.");
  try {
    return await askReview(
      reviewId,
      withWorkflowInstructions(reviewRequest(review.reviewedSha), project),
    );
  } catch (error) {
    await db.update(codeReviews).set({ reviewingSince: null }).where(eq(codeReviews.id, reviewId));
    throw error;
  }
}

function latestReviewAnswer(
  items: Array<{ kind: string; id: string; text?: string }>,
): { requestId: string; answer: string } | undefined {
  const at = items.findLastIndex(
    (item) => item.kind === "user" && isReviewRequest(item.text ?? ""),
  );
  const startedByTheRequest = !items.some((item) => item.kind === "user");
  if (at < 0 && !startedByTheRequest) return undefined;
  const answer = items
    .slice(at + 1)
    .filter((item) => item.kind === "assistant" && item.text)
    .map((item) => item.text)
    .join("\n");
  return { requestId: items[at]?.id ?? "thread-start", answer };
}

async function onReviewTurnEnded(hub: CodeHub, threadId: string): Promise<boolean> {
  const [review] = await db
    .select()
    .from(codeReviews)
    .where(and(eq(codeReviews.threadId, threadId), isNotNull(codeReviews.reviewingSince)));
  const target = hub.resolve(threadId);
  if (!review || !target) return false;
  const snapshot = await target.instance.getThread(target.nativeId);
  const latest = latestReviewAnswer(snapshot.items);
  if (!latest || latest.requestId === review.answeredRequestId) return false;
  const { requestId, answer } = latest;
  const report = parseReviewReport(answer);
  db.transaction((tx) => {
    tx.update(codeReviews)
      .set({
        reviewingSince: null,
        answeredRequestId: requestId,
        ...(report ? { brief: report.brief } : {}),
      })
      .where(eq(codeReviews.id, review.id))
      .run();
    if (!report) return;
    tx.delete(codeFindings)
      .where(and(eq(codeFindings.reviewId, review.id), eq(codeFindings.state, "open")))
      .run();
    for (const finding of report.findings) {
      tx.insert(codeFindings)
        .values({ reviewId: review.id, headSha: review.headSha, ...finding })
        .run();
    }
  });
  return true;
}

export function readReviewTurns(hub: CodeHub): () => void {
  return hub.onEvent(({ event }) => {
    if (event.type !== "turn_ended" || event.outcome.working) return;
    void onReviewTurnEnded(hub, event.id).catch((error: unknown) =>
      logger.warn({ error, threadId: event.id }, "Reviews: could not read the agent's review"),
    );
  });
}

export async function decideFinding(
  reviewId: string,
  findingId: string,
  decision: { action: "add"; body?: string } | { action: "dismiss" },
): Promise<FindingView[]> {
  const open = and(
    eq(codeFindings.id, findingId),
    eq(codeFindings.reviewId, reviewId),
    eq(codeFindings.state, "open"),
  );
  const [finding] = await db.select().from(codeFindings).where(open);
  if (!finding) throw Boom.notFound("That finding is no longer open.");
  if (decision.action === "add") {
    const comments = await reviewComments(reviewId);
    await comments.addDraft({
      path: finding.path,
      startLine: finding.line,
      endLine: finding.line,
      body: decision.body?.trim() || finding.body || finding.title,
    });
  }
  await db
    .update(codeFindings)
    .set({ state: decision.action === "add" ? "added" : "dismissed" })
    .where(open);
  return findingsOf(reviewId);
}
