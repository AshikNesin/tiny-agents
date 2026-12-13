import { createHash } from "node:crypto";
import type { Context } from "hono";
import { z } from "zod";
import type { AppEnv } from "@groot/core/types";
import { env } from "@groot/core/env";
import { Boom } from "@groot/core/errors";
import { parseBody } from "@groot/core/utils/controller.utils";
import { reply, routes } from "../routes";
import type { CodeCheckpoint } from "../../db";
import {
  githubEndpoints as G,
  projectEndpoints as P,
  type CheckpointView,
} from "../../../shared/api/code";
import { terminalIn } from "../terminal/terminal.open";
import { threadView, worktreeOf } from "./code.worktrees";
import {
  codeGitHub,
  disconnectGitHubApp,
  githubStatus,
  setGitHubToken,
  startInstall,
  startManifest,
} from "./code.github";
import { setFlowCookie } from "./code.webhook";
import { openProjectChat } from "./code.chat";
import { threadReview } from "./code.review";
import { checkpointsOf, revertTo } from "./code.checkpoints";
import { saying } from "./code.workspace";
import { cleanBranchPrefix } from "./code.branches";
import { threadParam } from "./code.threads";
import { sendTurn } from "./code.turns";
import { codeHub } from "./code.hub";
import { repoSlug } from "@tiny-agents/github";
import {
  createProject,
  deleteProject,
  getProject,
  listProjects,
  repoOf,
  threadWorktree,
  projectView,
  updateProject,
} from "./code.projects";

const router = routes();

const MAX_EDIT_BYTES = 1_000_000;

function safePath(raw: string | undefined): string {
  const path = raw ?? "";
  if (
    !path ||
    path.length > 1024 ||
    path.startsWith("/") ||
    path.split("/").some((s) => s === "..")
  ) {
    throw Boom.badRequest("Invalid path");
  }
  return path;
}

router.on(G.status, async (c) => reply(c, await githubStatus()));

router.on(G.setToken, "signedIn", async (c) => {
  const { token } = await parseBody(
    c,
    z.object({ token: z.string().trim().min(10).max(400).nullable() }),
  );
  await setGitHubToken(token);
  return reply(c, await githubStatus());
});

router.on(G.createApp, "signedIn", async (c) => {
  const { organization } = await parseBody(
    c,
    z.object({
      organization: z
        .string()
        .trim()
        .regex(/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/)
        .optional(),
    }),
  );
  const flow = await startManifest(env.ORIGIN, organization);
  setFlowCookie(c, flow.binding);
  return reply(c, { url: flow.url, manifest: flow.manifest, webhooks: flow.webhooks });
});

router.on(G.installApp, "signedIn", async (c) => {
  const flow = await startInstall();
  setFlowCookie(c, flow.binding);
  return reply(c, { url: flow.url });
});

router.on(G.appRepositories, async (c) => reply(c, await codeGitHub().appRepositories()));

router.on(G.disconnectApp, "stepUp", async (c) => {
  await disconnectGitHubApp();
  return reply(c, await githubStatus());
});

router.on(P.list, async (c) => reply(c, (await listProjects()).map(projectView)));

const createSchema = z.object({
  repo: z.string().trim().min(3).max(300),
  transport: z.enum(["gh", "app"]).optional(),
  name: z.string().trim().max(100).optional(),
  baseBranch: z.string().trim().max(200).optional(),
  defaultInstanceId: z.string().trim().max(40).optional(),
  defaultModel: z.string().trim().max(200).optional(),
});

router.on(P.create, "signedIn", async (c) => {
  const body = await parseBody(c, createSchema);
  return reply(c, projectView(await createProject(body)), 201);
});

const scriptsSchema = z.strictObject({
  setup: z.string().max(4000).optional(),
  check: z.string().max(4000).optional(),
  archive: z.string().max(4000).optional(),
});

const updateSchema = z.strictObject({
  name: z.string().trim().min(1).max(100).optional(),
  baseBranch: z.string().trim().min(1).max(200).optional(),
  defaultInstanceId: z.string().trim().max(40).nullable().optional(),
  defaultModel: z.string().trim().max(200).nullable().optional(),
  settings: z
    .strictObject({
      scripts: scriptsSchema.optional(),
      archiveOnMerge: z.boolean().optional(),
      draftPulls: z.boolean().optional(),
      autoPublish: z.boolean().optional(),
      workers: z.record(z.string().trim().min(1).max(40), z.string().trim().max(300)).optional(),
      branchPrefix: z
        .string()
        .max(40)
        .transform((text, ctx) => {
          const prefix = cleanBranchPrefix(text);
          if (prefix !== null) return prefix;
          ctx.addIssue({ code: "custom", message: "Git can't start a branch name with that." });
          return z.NEVER;
        })
        .optional(),
      protectedPaths: z.array(z.string().trim().min(1).max(300)).max(50).optional(),
      workflowInstructions: z.string().trim().max(4000).optional(),
      instructions: z.string().trim().max(8000).optional(),
      autofix: z
        .strictObject({
          triggers: z
            .strictObject({
              checks: z.boolean().optional(),
              reviews: z.boolean().optional(),
              conflicts: z.boolean().optional(),
            })
            .optional(),
          trustedBots: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
          hourlyLimit: z.number().int().min(1).max(30).optional(),
          noOwnerLimit: z.number().int().min(1).max(50).optional(),
          passMinutes: z.number().int().min(5).max(120).optional(),
          onByDefault: z.boolean().optional(),
        })
        .optional(),
    })
    .optional(),
});

router.on(P.update, "signedIn", async (c) => {
  const change = await parseBody(c, updateSchema);
  return reply(c, projectView(await updateProject(c.req.param("project"), change)));
});

router.on(P.workerChoices, async (c) => {
  const project = await getProject(c.req.param("project"));
  const remote = codeHub()?.instance(c.req.param("worker"))?.remote;
  if (!remote) throw Boom.notFound("No outside worker by that id");
  if (!remote.binding.suggest) return reply(c, []);
  const choices = await remote.binding
    .suggest(repoSlug(repoOf(project)))
    .catch((error: unknown) => {
      throw Boom.upstreamFailed(error instanceof Error ? error.message : String(error));
    });
  return reply(c, choices);
});

router.on(P.openChat, "signedIn", async (c) =>
  reply(c, await openProjectChat(c.req.param("project"))),
);

router.on(P.remove, "signedIn", async (c) => {
  await deleteProject(c.req.param("project"));
  return reply(c, { deleted: true });
});

const checkpointView = (row: CodeCheckpoint): CheckpointView => ({
  id: row.id,
  seq: row.seq,
  reason: row.reason as CheckpointView["reason"],
  headSha: row.headSha,
  createdAt: row.createdAt.toISOString(),
});

router.on(P.checkpoints, async (c) => {
  const id = threadParam(c.req.param("id"));
  return reply(c, (await checkpointsOf(id)).map(checkpointView));
});

router.on(P.revert, "signedIn", async (c) => {
  const id = threadParam(c.req.param("id"));
  const before = await revertTo(id, c.req.param("cp"));
  return reply(c, { reverted: true, undo: before ? checkpointView(before) : null });
});

router.on(P.reviewFiles, async (c) => {
  const id = threadParam(c.req.param("id"));
  const { ws, worktree, from, to, viewable } = await worktreeOf(id).range(c.req.query("scope"));
  const files = to === from ? [] : await ws.files(worktree, from, to).catch(saying);
  return reply(
    c,
    viewable
      ? await threadReview(id).withViewed(files)
      : files.map((f) => ({ ...f, viewed: false })),
  );
});

function blobHash(content: string): string {
  const bytes = Buffer.from(content, "utf8");
  return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}

router.on(P.reviewFile, async (c) => {
  const id = threadParam(c.req.param("id"));
  const path = safePath(c.req.query("path"));
  const { ws, worktree, from, to } = await worktreeOf(id).range(c.req.query("scope"));
  const sides = await ws.file(worktree, path, from, to).catch(saying);
  return reply(c, {
    path,
    ...sides,
    ...(sides.unshowable ? {} : { hash: blobHash(sides.newContent) }),
  });
});

router.on(P.editFile, "signedIn", async (c) => {
  const id = threadParam(c.req.param("id"));
  const body = await parseBody(
    c,
    z.object({
      path: z.string().min(1).max(1024),
      original: z.string().max(MAX_EDIT_BYTES),
      content: z.string().max(MAX_EDIT_BYTES),
    }),
  );
  const path = safePath(body.path);
  const { worktree, ws, writable } = await worktreeOf(id).range();
  if (!writable) {
    throw Boom.badRequest(
      "This thread's work lives with its outside worker; this is a read-only copy of its branch.",
    );
  }
  const expected = createHash("sha256").update(body.original, "utf8").digest("hex");
  const outcome = await ws.writeFile(worktree, path, expected, body.content).catch(saying);
  if (outcome === "outside") {
    throw Boom.badRequest("Only a file inside the worktree can be edited here.");
  }
  if (outcome === "changed") {
    throw Boom.conflict(
      `${path} changed after you opened it (the agent may have edited it). Open it again to edit.`,
    );
  }
  return reply(c, { saved: true });
});

router.on(P.files, async (c) => {
  const { worktree, ws } = await threadView(threadParam(c.req.param("id")));
  return reply(c, await ws.listFiles(worktree).catch(saying));
});

router.on(P.fileContent, async (c) => {
  const path = safePath(c.req.query("path"));
  const { worktree, ws } = await threadView(threadParam(c.req.param("id")));
  const read = await ws.readText(worktree, path).catch(saying);
  if (read === "outside") throw Boom.notFound(`No file ${path} in this worktree.`);
  return reply(
    c,
    read === "unshowable" ? { path, content: null } : { path, content: read.content },
  );
});

router.on(P.searchFiles, async (c) => {
  const query = (c.req.query("q") ?? "").trim();
  if (query.length < 2 || query.length > 200)
    throw Boom.badRequest("Search for 2 to 200 characters.");
  const { worktree, ws } = await threadView(threadParam(c.req.param("id")));
  return reply(c, await ws.search(worktree, query).catch(saying));
});

router.on(P.terminal, "signedIn", async (c) => {
  const { worktree } = await threadWorktree(threadParam(c.req.param("id")));
  return reply(c, await terminalIn(worktree));
});

router.on(P.setViewed, "signedIn", async (c) => {
  const id = threadParam(c.req.param("id"));
  const body = await parseBody(
    c,
    z.object({
      path: z.string().min(1).max(1024),
      hash: z.string().min(1).max(64),
      viewed: z.boolean(),
    }),
  );
  await threadReview(id).markViewed(body.path, body.hash, body.viewed);
  return reply(c, { viewed: body.viewed });
});

function draftsOf(c: Context<AppEnv>) {
  return worktreeOf(threadParam(c.req.param("id"))).drafts(c.req.query("target"));
}

router.on(P.drafts, async (c) => reply(c, await (await draftsOf(c)).drafts()));

const draftSchema = z.object({
  path: z.string().min(1).max(1024),
  side: z.enum(["old", "new"]).optional(),
  startLine: z.number().int().min(1),
  endLine: z.number().int().min(1),
  quote: z.string().max(20_000).optional(),
  body: z.string().trim().min(1).max(20_000),
});

router.on(P.addDraft, "signedIn", async (c) => {
  const [body, drafts] = await Promise.all([parseBody(c, draftSchema), draftsOf(c)]);
  return reply(c, await drafts.addDraft(body), 201);
});

router.on(P.removeDraft, "signedIn", async (c) => {
  await (await draftsOf(c)).removeDraft(c.req.param("draft"));
  return reply(c, { deleted: true });
});

router.on(P.sendDrafts, "signedIn", async (c) => {
  const id = threadParam(c.req.param("id"));
  const { result, sent } = await threadReview(id).send(async (review) => {
    if (review === null) throw Boom.badRequest("No comments to send.");
    return sendTurn(id, { message: review }, { trigger: "owner" });
  });
  return reply(c, { sent, status: result.status });
});

export default router.hono;
