import { parseJson } from "@tiny-agents/std";
import { z } from "zod";
import { withToolPicks } from "../../../shared/tool-picks";
import { randomBytes } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { Boom } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import { parseRepo, repoSlug, type RepoRef } from "@tiny-agents/github";
import type { CreateThreadInput, HarnessInstance } from "@tiny-agents/code/server";
import { ensureThread } from "./code.threads";
import {
  bots,
  codeCheckpoints,
  codeProjects,
  codeThreads,
  db,
  type CodeProjectRow,
  type CodeThreadRow,
} from "../../db";
import type {
  ProjectCreateBody,
  ProjectSettings,
  ProjectUpdateBody,
  ProjectView,
  ThreadWorkspace,
} from "../../../shared/api/code";
import { codeGitHub } from "./code.github";
import { codeHub } from "./code.hub";
import { applyTitle, threadNames } from "./code.naming";
import { checkpointRef, type ProjectScripts, type Workspace } from "./code.workspace";
import { branchName, cleanBranchPrefix, DEFAULT_BRANCH_PREFIX } from "./code.branches";
import { lentWorktrees, workerViewPath } from "./code.worktrees";
import {
  PROJECT_RULE,
  branchTitle,
  projectHeader,
  projectInstructionsBlock,
} from "../../../shared/code-messages";

export interface AutofixSettings {
  triggers: { checks: boolean; reviews: boolean; conflicts: boolean };
  trustedBots: string[];
  hourlyLimit: number;
  noOwnerLimit: number;
  passMinutes: number;
  quietSeconds: number;
  conflictAttempts: number;
  stallHours: number;
}

export const DEFAULT_AUTOFIX: AutofixSettings = {
  triggers: { checks: true, reviews: true, conflicts: true },
  trustedBots: [],
  hourlyLimit: 6,
  noOwnerLimit: 10,
  passMinutes: 20,
  quietSeconds: 60,
  conflictAttempts: 3,
  stallHours: 6,
};

const DEFAULT_PROJECT_SETTINGS: ProjectSettings = {
  scripts: {},
  archiveOnMerge: true,
  draftPulls: false,
  autoPublish: true,
  workers: {},
  branchPrefix: DEFAULT_BRANCH_PREFIX,
  protectedPaths: [".github/workflows/**"],
  workflowInstructions: "",
  instructions: "",
  autofix: {
    triggers: { ...DEFAULT_AUTOFIX.triggers },
    trustedBots: [],
    hourlyLimit: DEFAULT_AUTOFIX.hourlyLimit,
    noOwnerLimit: DEFAULT_AUTOFIX.noOwnerLimit,
    passMinutes: DEFAULT_AUTOFIX.passMinutes,
    onByDefault: false,
  },
};

const storedSettingsSchema = z.object({
  scripts: z
    .object({ setup: z.string(), check: z.string(), archive: z.string() })
    .partial()
    .optional()
    .catch(undefined),
  archiveOnMerge: z.boolean().optional().catch(undefined),
  draftPulls: z.boolean().optional().catch(undefined),
  autoPublish: z.boolean().optional().catch(undefined),
  workers: z.record(z.string(), z.string()).optional().catch(undefined),
  branchPrefix: z.string().optional().catch(undefined),
  protectedPaths: z.array(z.string()).optional().catch(undefined),
  workflowInstructions: z.string().optional().catch(undefined),
  instructions: z.string().optional().catch(undefined),
  autofix: z
    .object({
      triggers: z
        .object({ checks: z.boolean(), reviews: z.boolean(), conflicts: z.boolean() })
        .partial(),
      trustedBots: z.array(z.string()),
      hourlyLimit: z.number(),
      noOwnerLimit: z.number(),
      passMinutes: z.number(),
      onByDefault: z.boolean(),
    })
    .partial()
    .optional()
    .catch(undefined),
});

export function projectSettings(raw: string): ProjectSettings {
  let value: z.infer<typeof storedSettingsSchema> = {};
  try {
    value = parseJson("A project's settings", raw, storedSettingsSchema);
  } catch (error) {
    logger.warn({ error }, "Code: a project's stored settings are unreadable; using the defaults");
  }
  const d = DEFAULT_PROJECT_SETTINGS;
  return {
    scripts: { ...d.scripts, ...value.scripts },
    archiveOnMerge: value.archiveOnMerge ?? d.archiveOnMerge,
    draftPulls: typeof value.draftPulls === "boolean" ? value.draftPulls : d.draftPulls,
    autoPublish: value.autoPublish ?? d.autoPublish,
    workers: value.workers ?? d.workers,
    branchPrefix:
      (typeof value.branchPrefix === "string" ? cleanBranchPrefix(value.branchPrefix) : null) ??
      d.branchPrefix,
    protectedPaths: Array.isArray(value.protectedPaths) ? value.protectedPaths : d.protectedPaths,
    workflowInstructions:
      typeof value.workflowInstructions === "string"
        ? value.workflowInstructions
        : d.workflowInstructions,
    instructions: typeof value.instructions === "string" ? value.instructions : d.instructions,
    autofix: {
      ...d.autofix,
      ...value.autofix,
      triggers: { ...d.autofix.triggers, ...value.autofix?.triggers },
    },
  };
}

export function withWorkflowInstructions(
  message: string,
  project: Pick<CodeProjectRow, "settings">,
): string {
  const instructions = projectSettings(project.settings).workflowInstructions.trim();
  return instructions
    ? `${message}\n\nThe project's instructions for this work:\n${instructions}`
    : message;
}

export const repoOf = (project: Pick<CodeProjectRow, "repoOwner" | "repoName">): RepoRef => ({
  owner: project.repoOwner,
  name: project.repoName,
});

export function projectView(row: CodeProjectRow): ProjectView {
  return {
    id: row.id,
    name: row.name,
    repo: repoOf(row),
    transport: row.transport,
    baseBranch: row.baseBranch,
    checkoutPath: row.checkoutPath,
    defaultInstanceId: row.defaultInstanceId,
    defaultModel: row.defaultModel,
    settings: projectSettings(row.settings),
    chatBotId:
      db.select({ id: bots.id }).from(bots).where(eq(bots.projectId, row.id)).get()?.id ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listProjects(): Promise<CodeProjectRow[]> {
  return db.select().from(codeProjects).orderBy(desc(codeProjects.updatedAt));
}

export async function getProject(id: string): Promise<CodeProjectRow> {
  const row = await db.query.codeProjects.findFirst({ where: eq(codeProjects.id, id) });
  if (!row) throw Boom.notFound("No such project");
  return row;
}

function projectRoot(home: string, repo: RepoRef): string {
  return `${home.replace(/\/$/, "")}/tiny-agents-code/${repo.owner}--${repo.name}`;
}

const worktreePath = (project: CodeProjectRow, branch: string) =>
  `${project.checkoutPath.replace(/\/checkout$/, "")}/worktrees/${branch.replaceAll("/", "_")}`;

const onCheckout = (project: CodeProjectRow, worktree: string | null) =>
  worktree === project.checkoutPath;

export async function createProject(input: ProjectCreateBody): Promise<CodeProjectRow> {
  const repo = parseRepo(input.repo);
  if (!repo) throw Boom.badRequest("Give a GitHub repository as owner/name or its URL.");
  const taken = await db.query.codeProjects.findFirst({
    where: and(eq(codeProjects.repoOwner, repo.owner), eq(codeProjects.repoName, repo.name)),
  });
  if (taken) throw Boom.conflict(`${repoSlug(repo)} is already a project.`);

  const services = codeGitHub();
  const app = input.transport === "app";
  const installationId = app
    ? await services.installationFor(repo).catch((error: unknown) => {
        throw Boom.badRequest(
          `The GitHub App is not installed on ${repoSlug(repo)}: ${error instanceof Error ? error.message : String(error)}`,
        );
      })
    : null;
  const transport = { transport: app ? ("app" as const) : ("gh" as const), installationId };
  const ws = await services.workspace(transport);
  const tools = await ws.tools();
  const credential = await services.credential();
  const missing = [
    ...(tools.git ? [] : ["git"]),
    ...(tools.gh || credential === "token" || app ? [] : ["gh"]),
  ];
  if (missing.length) {
    throw Boom.badRequest(
      `The sandbox has no ${missing.join(" or ")}. Install ${missing.length > 1 ? "them" : "it"} there first.`,
    );
  }
  const github = await services.client(transport);
  const info = await github.repository(repo).catch((error: unknown) => {
    throw Boom.badRequest(
      `Cannot reach ${repoSlug(repo)} on GitHub: ${error instanceof Error ? error.message : String(error)}`,
    );
  });
  const checkout = `${projectRoot(await ws.home(), repo)}/checkout`;
  if (!(await ws.exists(`${checkout}/.git`))) await ws.clone(repo, checkout);

  const [row] = await db
    .insert(codeProjects)
    .values({
      name: input.name?.trim() || repo.name,
      repoOwner: repo.owner,
      repoName: repo.name,
      transport: transport.transport,
      installationId,
      baseBranch: input.baseBranch?.trim() || info.defaultBranch,
      checkoutPath: checkout,
      defaultInstanceId: input.defaultInstanceId ?? null,
      defaultModel: input.defaultModel ?? null,
      settings: JSON.stringify({}),
    })
    .onConflictDoNothing({ target: [codeProjects.repoOwner, codeProjects.repoName] })
    .returning();
  if (!row) throw Boom.conflict(`${repoSlug(repo)} is already a project.`);
  return row;
}

export async function updateProject(
  id: string,
  change: ProjectUpdateBody,
): Promise<CodeProjectRow> {
  const row = await getProject(id);
  const current = projectSettings(row.settings);
  const settings: ProjectSettings | undefined = change.settings
    ? {
        ...current,
        ...change.settings,
        scripts: { ...current.scripts, ...change.settings.scripts },
        workers: checkedBindings({ ...current.workers, ...change.settings.workers }),
        autofix: {
          ...current.autofix,
          ...change.settings.autofix,
          triggers: { ...current.autofix.triggers, ...change.settings.autofix?.triggers },
        },
      }
    : undefined;
  const [updated] = await db
    .update(codeProjects)
    .set({
      ...(change.name !== undefined ? { name: change.name.trim() || row.name } : {}),
      ...(change.baseBranch !== undefined ? { baseBranch: change.baseBranch.trim() } : {}),
      ...(change.defaultInstanceId !== undefined
        ? { defaultInstanceId: change.defaultInstanceId }
        : {}),
      ...(change.defaultModel !== undefined ? { defaultModel: change.defaultModel } : {}),
      ...(settings ? { settings: JSON.stringify(settings) } : {}),
      updatedAt: new Date(),
    })
    .where(eq(codeProjects.id, id))
    .returning();
  return updated!;
}

function checkedBindings(workers: Record<string, string>): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const [id, raw] of Object.entries(workers)) {
    const value = raw.trim();
    if (!value) continue;
    const remote = codeHub()?.instance(id)?.remote;
    const problem = remote?.binding.problem?.(value);
    if (problem) throw Boom.badRequest(problem);
    kept[id] = value;
  }
  return kept;
}

export async function deleteProject(id: string): Promise<void> {
  const project = await getProject(id);
  const threads = await db.select().from(codeThreads).where(eq(codeThreads.projectId, id));
  const taken = new Set([
    ...threads
      .map((row) => row.worktree)
      .filter((path): path is string => !!path && !onCheckout(project, path)),
    ...threads.filter((row) => !row.worktree).map((row) => workerViewPath(project, row.id)),
    ...(await lentWorktrees(id)),
  ]);
  await codeGitHub()
    .workspace(project)
    .then(async (ws) => {
      for (const path of taken) {
        await ws
          .removeWorktree(project.checkoutPath, path)
          .catch((error: unknown) =>
            logger.warn(
              { error, projectId: id, worktree: path },
              "Code: could not remove a worktree",
            ),
          );
      }
    })
    .catch((error: unknown) =>
      logger.warn({ error, projectId: id }, "Code: could not reach the workspace"),
    );
  await db
    .update(codeThreads)
    .set({ projectId: null, worktree: null })
    .where(eq(codeThreads.projectId, id));
  await db.delete(codeProjects).where(eq(codeProjects.id, id));
}

export async function projectThread(
  threadId: string,
): Promise<{ thread: CodeThreadRow; project: CodeProjectRow } | undefined> {
  const thread = await db.query.codeThreads.findFirst({ where: eq(codeThreads.id, threadId) });
  if (!thread?.projectId) return undefined;
  const project = await db.query.codeProjects.findFirst({
    where: eq(codeProjects.id, thread.projectId),
  });
  return project ? { thread, project } : undefined;
}

export async function requireProjectThread(
  threadId: string,
): Promise<{ thread: CodeThreadRow; project: CodeProjectRow }> {
  const found = await projectThread(threadId);
  if (!found) throw Boom.badRequest("This thread is not in a project.");
  return found;
}

export type LiveThread = CodeThreadRow & { worktree: string; branch: string };

export async function threadWorktree(threadId: string) {
  const { thread, project } = await requireProjectThread(threadId);
  const { worktree, branch } = thread;
  if (!worktree || !branch) {
    const worker = codeHub()?.instance(thread.instanceId);
    if (worker?.remote) {
      throw Boom.badRequest(
        `${worker.label} works on this thread on its own machine, so it has no worktree or terminal here.`,
      );
    }
    throw Boom.notFound("Its worktree went when the thread was archived. Unarchive it first.");
  }
  const ws = await codeGitHub().workspace(project);
  const live: LiveThread = { ...thread, worktree, branch };
  return { thread: live, project, worktree, branch, ws };
}

export async function scriptsFor(
  project: CodeProjectRow,
  ws: Workspace,
  path: string,
): Promise<ProjectScripts> {
  const checkedIn = await ws.readScripts(path).catch((error: unknown): ProjectScripts => {
    logger.warn(
      { error, path },
      "Code: could not read the checked-in scripts; using the project's",
    );
    return {};
  });
  return { ...checkedIn, ...projectSettings(project.settings).scripts };
}

function projectPreamble(
  project: CodeProjectRow,
  branch: string,
  scripts: ProjectScripts,
  setupFailure?: string,
): string {
  const lines = [
    projectHeader(repoSlug(repoOf(project)), branch, project.baseBranch),
    PROJECT_RULE,
  ];
  if (scripts.check) lines.push(`Run \`${scripts.check}\` before you report done.`);
  if (setupFailure) {
    lines.push(`Note: the project's setup script failed:\n\`\`\`\n${setupFailure}\n\`\`\``);
  }
  const instructions = projectSettings(project.settings).instructions.trim();
  if (instructions) lines.push(projectInstructionsBlock(instructions));
  return lines.join("\n");
}

async function freeBranch(
  ws: Workspace,
  checkout: string,
  prefix: string,
  slug: string,
): Promise<string> {
  for (let n = 1; n <= 20; n += 1) {
    const branch = branchName(prefix, n === 1 ? slug : `${slug}-${n}`);
    if (!(await ws.branchTaken(checkout, branch))) return branch;
  }
  return branchName(prefix, `${slug}-${randomBytes(2).toString("hex")}`);
}

export interface ProjectThreadInput extends CreateThreadInput {
  branch?: string;
  tools?: string[];
  workspace?: ThreadWorkspace;
}

export function projectModel(project: CodeProjectRow, instanceId: string): string | undefined {
  return instanceId === project.defaultInstanceId ? (project.defaultModel ?? undefined) : undefined;
}

export async function startProjectThread(
  project: CodeProjectRow,
  instance: HarnessInstance,
  input: ProjectThreadInput,
): Promise<{
  threadId: string;
  nativeId: string;
  branch: string;
  worktree: string | null;
  notice?: string;
}> {
  const inCheckout = input.workspace === "checkout";
  if (instance.remote) {
    if (inCheckout) {
      throw Boom.badRequest(
        `${instance.label} works on its own machine, so it cannot use this project's checkout.`,
      );
    }
    return startRemoteThread(project, instance, instance.remote, input);
  }
  if (inCheckout && input.branch) {
    throw Boom.badRequest("A thread in the project's checkout works on the checkout's branch.");
  }
  const ws = await codeGitHub().workspace(project);
  const prefix = projectSettings(project.settings).branchPrefix;
  const { branch, path, baseSha, names } = inCheckout
    ? await claimCheckout(project, ws, prefix, input.message)
    : await addThreadWorktree(project, ws, prefix, input);
  const scripts = await scriptsFor(project, ws, path);
  let setupFailure: string | undefined;
  if (scripts.setup) {
    const result = await ws.runScript(path, scripts.setup);
    if (!result.ok) setupFailure = result.output || "It exited with an error.";
  }
  const startCheckpoint = await ws
    .checkpoint(path, checkpointRef(branch, 0))
    .catch((error: unknown) => {
      logger.warn({ error, path }, "Code: could not take the thread's starting checkpoint");
      return undefined;
    });
  const { branch: _branch, tools = [], workspace: _workspace, ...create } = input;
  let opened: { threadId: string; nativeId: string };
  try {
    opened = await openThread(
      instance,
      {
        ...create,
        cwd: path,
        message: `${projectPreamble(project, branch, scripts, setupFailure)}\n\n${withToolPicks(input.message, tools)}`,
        model: input.model ?? projectModel(project, instance.id),
      },
      {
        title: names?.title ?? branchTitle(branch) ?? "",
        projectId: project.id,
        branch,
        baseSha,
        worktree: path,
      },
    );
  } catch (error) {
    if (inCheckout) throw error;
    await ws.removeWorktree(project.checkoutPath, path).catch((cleanup: unknown) => {
      logger.warn(
        { error: cleanup, path },
        "Code: could not remove the worktree of a failed start",
      );
    });
    throw error;
  }
  const { threadId: id, nativeId } = opened;
  if (startCheckpoint) {
    await db
      .insert(codeCheckpoints)
      .values({ threadId: id, seq: 0, sha: startCheckpoint, headSha: baseSha, reason: "start" })
      .onConflictDoNothing();
  }
  if (!inCheckout) await installThreadTrailer(ws, project, branch, path, id);
  return { threadId: id, nativeId, branch, worktree: path };
}

type ThreadNames = Awaited<ReturnType<typeof threadNames>>;

interface ThreadPlace {
  branch: string;
  path: string;
  baseSha: string;
  names: ThreadNames | null;
}

async function addThreadWorktree(
  project: CodeProjectRow,
  ws: Workspace,
  prefix: string,
  input: ProjectThreadInput,
): Promise<ThreadPlace> {
  const names = input.branch ? null : await threadNames(input.message);
  const branch = input.branch ?? (await freeBranch(ws, project.checkoutPath, prefix, names!.slug));
  const path = worktreePath(project, branch);
  const baseSha = input.branch
    ? (await ws.addWorktreeForBranch(project.checkoutPath, path, branch), await ws.headSha(path))
    : await ws.addWorktree(project.checkoutPath, path, branch, project.baseBranch);
  return { branch, path, baseSha, names };
}

async function claimCheckout(
  project: CodeProjectRow,
  ws: Workspace,
  prefix: string,
  message: string,
): Promise<ThreadPlace> {
  const path = project.checkoutPath;
  const holder = await db.query.codeThreads.findFirst({
    where: and(eq(codeThreads.worktree, path), eq(codeThreads.archived, false)),
  });
  if (holder) {
    throw Boom.conflict(
      `"${holder.title || holder.branch}" already works in ${project.name}'s checkout. Archive it, or start this thread in its own worktree.`,
    );
  }
  const names = await threadNames(message);
  const current = await ws.currentBranch(path);
  if (current && current !== project.baseBranch) {
    return { branch: current, path, baseSha: await ws.headSha(path), names };
  }
  const branch = await freeBranch(ws, path, prefix, names.slug);
  await ws.branchInPlace(path, branch);
  return { branch, path, baseSha: await ws.headSha(path), names };
}

async function freeRemoteBranch(
  taken: (branch: string) => Promise<boolean>,
  prefix: string,
  slug: string,
): Promise<string> {
  for (let n = 1; n <= 20; n += 1) {
    const branch = branchName(prefix, n === 1 ? slug : `${slug}-${n}`);
    if (!(await taken(branch))) return branch;
  }
  return branchName(prefix, `${slug}-${randomBytes(2).toString("hex")}`);
}

async function adoptBinding(
  project: CodeProjectRow,
  workerId: string,
  remote: NonNullable<HarnessInstance["remote"]>,
): Promise<string> {
  const { label } = remote.binding;
  const slug = repoSlug(repoOf(project));
  const unset = `${project.name} has no ${label} yet. Set it in the project's settings, then start again.`;
  if (!remote.binding.suggest) throw Boom.badRequest(unset);
  const choices = await remote.binding.suggest(slug).catch((error: unknown) => {
    throw Boom.badRequest(
      `${unset} Looking one up failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  });
  const matches = choices.filter((choice) => choice.matchesRepo);
  if (matches.length !== 1) {
    throw Boom.badRequest(
      matches.length === 0
        ? `${unset} None of its projects is a checkout of ${slug}.`
        : `${unset} ${matches.length} of its projects are checkouts of ${slug}: ${matches.map((m) => m.label).join("; ")}.`,
    );
  }
  const value = matches[0]!.value;
  await updateProject(project.id, { settings: { workers: { [workerId]: value } } });
  return value;
}

async function startRemoteThread(
  project: CodeProjectRow,
  instance: HarnessInstance,
  remote: NonNullable<HarnessInstance["remote"]>,
  input: ProjectThreadInput,
): Promise<{
  threadId: string;
  nativeId: string;
  branch: string;
  worktree: null;
  notice?: string;
}> {
  const settings = projectSettings(project.settings);
  const repo = repoOf(project);
  const binding =
    settings.workers[instance.id]?.trim() || (await adoptBinding(project, instance.id, remote));
  const github = await codeGitHub().client(project);
  const baseSha = await github.branchHead(repo, project.baseBranch);
  if (!baseSha) {
    throw Boom.badRequest(`${repoSlug(repo)} has no ${project.baseBranch} branch on GitHub.`);
  }
  const names = input.branch ? null : await threadNames(input.message);
  const branch =
    input.branch ??
    (await freeRemoteBranch(
      async (name) => (await github.branchHead(repo, name)) !== undefined,
      settings.branchPrefix,
      names!.slug,
    ));
  const title = names?.title ?? branchTitle(branch) ?? "";
  const instructions = settings.instructions.trim();
  const { branch: _branch, tools: _tools, ...create } = input;
  const cwd = repoSlug(repo);
  const { threadId, nativeId, notice } = await openThread(
    instance,
    {
      ...create,
      cwd,
      message: instructions
        ? `${projectInstructionsBlock(instructions)}\n\n${input.message}`
        : input.message,
      model: input.model ?? projectModel(project, instance.id),
      work: { binding, repo: cwd, branch, baseRef: project.baseBranch, title },
    },
    { title, projectId: project.id, branch, baseSha, worktree: null },
  );
  return { threadId, nativeId, branch, worktree: null, ...(notice ? { notice } : {}) };
}

export async function openThread(
  instance: HarnessInstance,
  create: CreateThreadInput & { cwd: string },
  row: Partial<typeof codeThreads.$inferInsert> & { title: string },
): Promise<{ threadId: string; nativeId: string; notice?: string }> {
  const { nativeId, notice } = await instance.createThread(create);
  await applyTitle(instance, nativeId, row.title || null);
  const threadId = await ensureThread(instance.id, nativeId, {
    ...row,
    cwd: create.cwd,
    followed: true,
  });
  return notice ? { threadId, nativeId, notice } : { threadId, nativeId };
}

async function installThreadTrailer(
  ws: Workspace,
  project: CodeProjectRow,
  branch: string,
  path: string,
  threadId: string,
): Promise<void> {
  const hooks = `${project.checkoutPath.replace(/\/checkout$/, "")}/hooks/${branch.replaceAll("/", "_")}`;
  await ws
    .installTrailer(path, hooks, `Thread-Id: ${threadId}`)
    .catch((error: unknown) =>
      logger.warn({ error, threadId }, "Code: could not install the Thread-Id trailer"),
    );
}

export async function onProjectThreadArchived(threadId: string, archived: boolean): Promise<void> {
  const found = await projectThread(threadId);
  const branch = found?.thread.branch;
  if (!found || !branch) return;
  const { thread, project } = found;
  if (codeHub()?.resolve(threadId)?.instance.remote) return;
  const ws = await codeGitHub().workspace(project);
  if (onCheckout(project, thread.worktree)) return;
  const path = thread.worktree ?? worktreePath(project, branch);
  if (archived) {
    if (!thread.worktree) return;
    const scripts = await scriptsFor(project, ws, path);
    if (scripts.archive) {
      const result = await ws.runScript(path, scripts.archive);
      if (!result.ok)
        logger.warn({ threadId, output: result.output }, "Code: archive script failed");
    }
    await ws.removeWorktree(project.checkoutPath, path);
    await db.update(codeThreads).set({ worktree: null }).where(eq(codeThreads.id, threadId));
    return;
  }
  if (thread.worktree && (await ws.exists(thread.worktree))) return;
  await ws.addWorktreeForBranch(project.checkoutPath, path, branch);
  await installThreadTrailer(ws, project, branch, path, threadId);
  const scripts = await scriptsFor(project, ws, path);
  if (scripts.setup) await ws.runScript(path, scripts.setup);
  await db.update(codeThreads).set({ worktree: path }).where(eq(codeThreads.id, threadId));
}

export async function onProjectThreadDeleted(threadId: string): Promise<void> {
  const found = await projectThread(threadId);
  if (!found?.thread.worktree || onCheckout(found.project, found.thread.worktree)) return;
  const ws = await codeGitHub().workspace(found.project);
  await ws.removeWorktree(found.project.checkoutPath, found.thread.worktree);
}
