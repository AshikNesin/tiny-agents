import authRoutes from "@groot/core/auth/auth.routes";
import passkeyRoutes from "@groot/core/passkey/passkey.routes";
import storageRoutes from "@groot/core/storage/storage.routes";
import appSettingsRoutes from "@groot/core/settings/app-settings.routes";
import notificationRoutes from "@groot/core/notification/notification.routes";
import { jobRoutes } from "@groot/jobs/server/routes";
import tasksRoutes from "./tasks/tasks.routes";
import artifactsRoutes, { artifactFrameRouter } from "./artifacts/artifacts.routes";
import routinesRoutes from "./routines/routines.routes";
import { hookRouter as routineHookRoutes } from "./routines/routines.hooks";
import botsRoutes from "./bots/bots.routes";
import memoriesRoutes from "./memories/memories.routes";
import tracesRoutes from "./traces/traces.routes";
import liveRoutes from "./live/live.routes";
import terminalRoutes from "./terminal/terminal.routes";
import dictationRoutes from "./dictation/dictation.routes";
import uploadsRoutes from "./uploads/uploads.routes";
import skillsRoutes from "./skills/skills.routes";
import connectionsRoutes, { publicConnectionsRouter } from "./connections/connections.routes";
import vaultRoutes from "./vault/vault.routes";
import modelsRoutes from "./models/models.routes";
import codeRoutes from "./code/code.routes";
import codeProjectRoutes from "./code/code.projects.routes";
import codeWebhookRoutes from "./code/code.webhook";
import pullsRoutes from "./pulls/pulls.routes";
import { registerPullJobs } from "./pulls/pulls.reconcile";
import reviewsRoutes from "./reviews/reviews.routes";
import peopleRoutes from "./people/people.routes";
import updatesRoutes from "./system/updates.routes";
import backupRoutes from "./backup/backup.routes";
import pushRoutes from "./notifications/push.routes";
import optionsRoutes from "./options/options.routes";
import { registerRoutineJobs } from "./routines/routines.jobs";
import { registerMemoryTidyJob } from "./memories/memories.tidy";
import { registerReviewPruneJob } from "./reviews/reviews.prune";
import { kitRoutes, type Routes } from "./routes";
import { learnOriginOnSetup } from "./system/setup-origin";
import {
  AUTH_ACCESS,
  JOBS_ACCESS,
  NOTIFICATIONS_ACCESS,
  PASSKEY_ACCESS,
  SETTINGS_ACCESS,
  STORAGE_ACCESS,
} from "./kit-access";

export interface Feature {
  name: string;
  routes?: Routes["hono"];
  at?: `/${string}`;
  open?: Routes["hono"];
  openAt?: `/${string}`;
  jobs?: () => void;
}

export const FEATURES: readonly Feature[] = [
  { name: "auth", open: learnOriginOnSetup(kitRoutes(authRoutes, AUTH_ACCESS)), openAt: "/auth" },
  { name: "passkey", open: kitRoutes(passkeyRoutes, PASSKEY_ACCESS), openAt: "/passkey" },
  { name: "people", routes: peopleRoutes },
  { name: "bots", routes: botsRoutes },
  { name: "memories", routes: memoriesRoutes, jobs: registerMemoryTidyJob },
  { name: "traces", routes: tracesRoutes },
  { name: "live", routes: liveRoutes },
  { name: "terminal", routes: terminalRoutes },
  { name: "dictation", routes: dictationRoutes },
  { name: "uploads", routes: uploadsRoutes },
  { name: "tasks", routes: tasksRoutes },
  { name: "artifacts", routes: artifactsRoutes, open: artifactFrameRouter },
  {
    name: "routines",
    routes: routinesRoutes,
    open: routineHookRoutes.hono,
    jobs: registerRoutineJobs,
  },
  { name: "skills", routes: skillsRoutes },
  { name: "connections", routes: connectionsRoutes, open: publicConnectionsRouter.hono },
  { name: "code", routes: codeRoutes, open: codeWebhookRoutes },
  { name: "code projects", routes: codeProjectRoutes },
  { name: "pulls", routes: pullsRoutes, jobs: registerPullJobs },
  { name: "reviews", routes: reviewsRoutes, jobs: registerReviewPruneJob },
  { name: "models", routes: modelsRoutes },
  { name: "updates", routes: updatesRoutes },
  { name: "backup", routes: backupRoutes },
  { name: "vault", routes: vaultRoutes },
  { name: "jobs", routes: kitRoutes(jobRoutes, JOBS_ACCESS), at: "/jobs" },
  { name: "storage", routes: kitRoutes(storageRoutes, STORAGE_ACCESS), at: "/storage" },
  { name: "settings", routes: kitRoutes(appSettingsRoutes, SETTINGS_ACCESS), at: "/settings" },
  { name: "push", routes: pushRoutes },
  { name: "options", routes: optionsRoutes },
  {
    name: "notifications",
    routes: kitRoutes(notificationRoutes, NOTIFICATIONS_ACCESS),
    at: "/notifications",
  },
];
