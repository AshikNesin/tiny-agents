import type {
  Capabilities,
  CodeListEvent,
  CodeThreadEvent,
  FileMatch,
  InstanceStatus,
  ModelOption,
  PermissionMode,
  RecoveryAction,
  RequestAnswer,
  Skill,
  SlashCommand,
  ThreadSettings,
  ThreadSnapshot,
  ThreadSummary,
  ToolChoice,
} from "@tiny-agents/code/contracts";
import type { Bot } from "./bots";
import type { PingEvent, StreamErrorEvent } from "../bot-stream";
import { endpoint, page, stream } from "./endpoint";

interface ProjectScripts {
  setup?: string;
  check?: string;
  archive?: string;
}

interface AutofixProjectSettings {
  triggers: { checks: boolean; reviews: boolean; conflicts: boolean };
  trustedBots: string[];
  hourlyLimit: number;
  noOwnerLimit: number;
  passMinutes: number;
  onByDefault: boolean;
}

export interface ProjectSettings {
  scripts: ProjectScripts;
  archiveOnMerge: boolean;
  draftPulls: boolean;
  autoPublish: boolean;
  workers: Record<string, string>;
  branchPrefix: string;
  protectedPaths: string[];
  workflowInstructions: string;
  instructions: string;
  autofix: AutofixProjectSettings;
}

export interface WorktreeFile {
  path: string;
  content: string | null;
}

export interface FileHit {
  path: string;
  line: number;
  text: string;
}

export interface ProjectView {
  id: string;
  name: string;
  repo: { owner: string; name: string };
  transport: "gh" | "app";
  baseBranch: string;
  checkoutPath: string;
  defaultInstanceId: string | null;
  defaultModel: string | null;
  settings: ProjectSettings;
  chatBotId: string | null;
  createdAt: string;
}

export interface ProjectCreateBody {
  repo: string;
  transport?: "gh" | "app";
  name?: string;
  baseBranch?: string;
  defaultInstanceId?: string;
  defaultModel?: string;
}

export interface ProjectUpdateBody {
  name?: string;
  baseBranch?: string;
  defaultInstanceId?: string | null;
  defaultModel?: string | null;
  settings?: Partial<Omit<ProjectSettings, "autofix">> & {
    autofix?: Partial<Omit<AutofixProjectSettings, "triggers">> & {
      triggers?: Partial<AutofixProjectSettings["triggers"]>;
    };
  };
}

export interface GitHubStatus {
  credential: "token" | "gh";
  tokenHandle: string | null;
  app: { slug: string; name: string; webhooks: boolean } | null;
  sandbox: boolean;
  tools: { git: boolean; gh: boolean } | null;
  login: string | null;
  error: string | null;
}

export interface ReviewFile {
  path: string;
  status: "added" | "modified" | "deleted";
  additions: number;
  deletions: number;
  isGenerated: boolean;
  binary?: boolean;
  hash: string;
  viewed: boolean;
}

export interface ReviewFileDiff {
  path: string;
  oldContent: string;
  newContent: string;
  unshowable?: "binary" | "tooLarge";
  hash?: string;
}

export interface ReviewDraft {
  id: string;
  path: string;
  side: "old" | "new";
  startLine: number;
  endLine: number;
  quote: string;
  body: string;
  createdAt: string;
}

export interface ReviewDraftBody {
  path: string;
  side?: "old" | "new";
  startLine: number;
  endLine: number;
  quote?: string;
  body: string;
}

export interface CheckpointView {
  id: string;
  seq: number;
  reason: "start" | "turn" | "before_revert";
  headSha: string;
  createdAt: string;
}

export interface EditReviewFileBody {
  path: string;
  original: string;
  content: string;
}

export interface ReviewTerminal {
  name: string;
}

export interface EditorSshTarget {
  host: string | null;
  user: string | null;
  port: number | null;
  keyFile: string | null;
}

export interface HarnessInfo {
  id: string;
  kind: string;
  label: string;
  status: InstanceStatus;
  capabilities: Capabilities;
  commands: SlashCommand[];
  ssh: EditorSshTarget;
  binding?: {
    label: string;
    hint: string;
    placeholder: string | null;
    settings: string[];
    suggests: boolean;
    signIn: boolean;
  };
}

export interface BindingChoiceView {
  value: string;
  label: string;
  matchesRepo: boolean;
}

export type ThreadWorkspace = "worktree" | "checkout";

export interface ThreadCreateBody {
  projectId: string;
  message: string;
  instanceId?: string;
  branch?: string;
  workspace?: ThreadWorkspace;
  model?: string;
  effort?: string;
  permissionMode?: PermissionMode;
  attachments?: string[];
  tools?: string[];
}

export interface ThreadSendBody {
  message: string;
  queue?: boolean;
  skills?: string[];
  tools?: string[];
  attachments?: string[];
  withReview?: boolean;
}

export interface SuggestBody {
  user: string;
  agent: string;
  typed?: string;
}

export interface RewindBody {
  at: string;
  turn: number;
  turns: number;
  text: string;
}

export interface ThreadSettingsBody {
  model?: string | null;
  effort?: string | null;
  permissionMode?: PermissionMode | null;
}

export const codeEndpoints = {
  status: endpoint<{ harnesses: HarnessInfo[] }>()("get", "/code/status"),
  checkWorker: endpoint<{ status: InstanceStatus }>()("post", "/code/workers/:worker/check"),
  signInWorker: endpoint<{ authorizationUrl: string }>()("post", "/code/workers/:worker/sign-in"),
  list: endpoint<ThreadSummary[], undefined, { view?: "active" | "archived" }>()(
    "get",
    "/code/threads",
  ),
  create: endpoint<{ threadId: string }, ThreadCreateBody>()("post", "/code/threads"),
  get: endpoint<ThreadSnapshot>()("get", "/code/threads/:id"),
  markSeen: endpoint<{ seen: number }, { cursor: number }>()("post", "/code/threads/:id/seen"),
  send: endpoint<{ status: "accepted" | "queued" }, ThreadSendBody>()(
    "post",
    "/code/threads/:id/messages",
  ),
  interrupt: endpoint<{ stopped: true }>()("post", "/code/threads/:id/interrupt"),
  respond: endpoint<{ answered: true }, RequestAnswer>()("post", "/code/threads/:id/requests/:rid"),
  recover: endpoint<{ ok: true }, { action: RecoveryAction }>()(
    "post",
    "/code/threads/:id/recover",
  ),
  queued: endpoint<{ ok: true }>()("post", "/code/threads/:id/queued/:qid/:action"),
  killJob: endpoint<{ ok: true }>()("post", "/code/threads/:id/jobs/:job/kill"),
  settings: endpoint<ThreadSettings, ThreadSettingsBody>()("post", "/code/threads/:id/settings"),
  suggest: endpoint<{ suggestion: string | null }, SuggestBody>()(
    "post",
    "/code/threads/:id/suggest",
  ),
  archive: endpoint<{ moved: string[] }, { archived: boolean }>()(
    "post",
    "/code/threads/:id/archive",
  ),
  remove: endpoint<{ deleted: true }>()("delete", "/code/threads/:id"),
  rewind: endpoint<{ filesRestored: boolean; replaced: string }, RewindBody>()(
    "post",
    "/code/threads/:id/rewind",
  ),
  undoRewind: endpoint<{ undone: true }, { replaced: string }>()(
    "post",
    "/code/threads/:id/rewind/undo",
  ),
  rename: endpoint<{ title: string }, { title: string }>()("post", "/code/threads/:id/rename"),
  models: endpoint<ModelOption[]>()("get", "/code/harnesses/:instance/models"),
  skills: endpoint<Skill[], undefined, { cwd: string; threadId?: string }>()(
    "get",
    "/code/harnesses/:instance/skills",
  ),
  tools: endpoint<ToolChoice[]>()("get", "/code/harnesses/:instance/tools"),
  findFiles: endpoint<FileMatch[], undefined, { dir: string; q: string; content?: "only" }>()(
    "get",
    "/code/harnesses/:instance/find-files",
  ),
  upload: endpoint<{ ref: string }, Blob, { filename: string }>()(
    "post",
    "/code/uploads/:instance",
  ),
};

export type ChangeEvent =
  | { type: "changes"; version: number }
  | { type: "unavailable"; message: string };

export const codeStreams = {
  events: stream<CodeListEvent>()("/code/events"),
  threadEvents: stream<CodeThreadEvent>()("/code/threads/:id/events"),
  threadChanges: stream<ChangeEvent | PingEvent | StreamErrorEvent>()("/code/threads/:id/changes"),
};

export const codeAsset = page("/code/harnesses/:instance/asset");

export const codeWorkerSignInCallback = page("/code/workers/oauth/callback");

export const codeGitHubPages = {
  callback: page("/code/github/callback"),
  installed: page("/code/github/installed"),
};

export const codeWebhook = endpoint<{ duplicate: boolean; looked: number }>()(
  "post",
  "/code/github/webhook",
);

export interface AppRepository {
  fullName: string;
  installationId: number;
  private: boolean;
}

export const githubEndpoints = {
  status: endpoint<GitHubStatus>()("get", "/code/github"),
  setToken: endpoint<GitHubStatus, { token: string | null }>()("put", "/code/github"),
  createApp: endpoint<
    { url: string; manifest: object; webhooks: boolean },
    { organization?: string }
  >()("post", "/code/github/app/manifest"),
  installApp: endpoint<{ url: string }>()("post", "/code/github/app/install"),
  appRepositories: endpoint<AppRepository[]>()("get", "/code/github/app/repositories"),
  disconnectApp: endpoint<GitHubStatus>()("delete", "/code/github/app"),
};

export interface ReviewScopeQuery {
  scope?: string;
}

export interface CommentTargetQuery {
  target?: "github";
}

export const projectEndpoints = {
  list: endpoint<ProjectView[]>()("get", "/code/projects"),
  workerChoices: endpoint<BindingChoiceView[]>()(
    "get",
    "/code/projects/:project/workers/:worker/choices",
  ),
  create: endpoint<ProjectView, ProjectCreateBody>()("post", "/code/projects"),
  update: endpoint<ProjectView, ProjectUpdateBody>()("patch", "/code/projects/:project"),
  openChat: endpoint<Bot>()("post", "/code/projects/:project/chat"),
  remove: endpoint<{ deleted: true }>()("delete", "/code/projects/:project"),
  checkpoints: endpoint<CheckpointView[]>()("get", "/code/threads/:id/checkpoints"),
  revert: endpoint<{ reverted: true; undo: CheckpointView | null }>()(
    "post",
    "/code/threads/:id/checkpoints/:cp/revert",
  ),
  reviewFiles: endpoint<ReviewFile[], undefined, ReviewScopeQuery>()(
    "get",
    "/code/threads/:id/review/files",
  ),
  reviewFile: endpoint<ReviewFileDiff, undefined, ReviewScopeQuery & { path: string }>()(
    "get",
    "/code/threads/:id/review/file",
  ),
  editFile: endpoint<{ saved: true }, EditReviewFileBody>()("put", "/code/threads/:id/review/file"),
  files: endpoint<string[]>()("get", "/code/threads/:id/files"),
  fileContent: endpoint<WorktreeFile, undefined, { path: string }>()(
    "get",
    "/code/threads/:id/files/content",
  ),
  searchFiles: endpoint<FileHit[], undefined, { q: string }>()(
    "get",
    "/code/threads/:id/files/search",
  ),
  terminal: endpoint<ReviewTerminal>()("post", "/code/threads/:id/terminal"),
  setViewed: endpoint<{ viewed: boolean }, { path: string; hash: string; viewed: boolean }>()(
    "post",
    "/code/threads/:id/review/viewed",
  ),
  drafts: endpoint<ReviewDraft[], undefined, CommentTargetQuery>()(
    "get",
    "/code/threads/:id/review/drafts",
  ),
  addDraft: endpoint<ReviewDraft, ReviewDraftBody, CommentTargetQuery>()(
    "post",
    "/code/threads/:id/review/drafts",
  ),
  removeDraft: endpoint<{ deleted: true }, undefined, CommentTargetQuery>()(
    "delete",
    "/code/threads/:id/review/drafts/:draft",
  ),
  sendDrafts: endpoint<{ sent: number; status: "accepted" | "queued" }>()(
    "post",
    "/code/threads/:id/review/send",
  ),
};
