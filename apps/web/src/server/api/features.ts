import authRoutes from "@groot/core/auth/auth.routes";
import passkeyRoutes from "@groot/core/passkey/passkey.routes";
import storageRoutes from "@groot/core/storage/storage.routes";
import appSettingsRoutes from "@groot/core/settings/app-settings.routes";
import notificationRoutes from "@groot/core/notification/notification.routes";
import { jobRoutes } from "@groot/jobs/server/routes";
import mcpAccountRoutes from "@groot/core/mcp/mcp-account.routes";
import botsRoutes from "./bots/bots.routes";
import liveRoutes from "./live/live.routes";
import terminalRoutes from "./terminal/terminal.routes";
import dictationRoutes from "./dictation/dictation.routes";
import uploadsRoutes from "./uploads/uploads.routes";
import vaultRoutes from "./vault/vault.routes";
import modelsRoutes from "./models/models.routes";
import peopleRoutes from "./people/people.routes";
import updatesRoutes from "./system/updates.routes";
import backupRoutes from "./backup/backup.routes";
import pushRoutes from "./notifications/push.routes";
import optionsRoutes from "./options/options.routes";
import ownerPluginsRoutes from "./owner-plugins/owner-plugins.routes";
import observabilityRoutes from "./observability/observability.routes";
import { kitRoutes, type Routes } from "./routes";
import { learnOriginOnSetup } from "./system/setup-origin";
import {
  AUTH_ACCESS,
  JOBS_ACCESS,
  NOTIFICATIONS_ACCESS,
  PASSKEY_ACCESS,
  SETTINGS_ACCESS,
  STORAGE_ACCESS,
  MCP_ACCESS,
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
  { name: "live", routes: liveRoutes },
  { name: "terminal", routes: terminalRoutes },
  { name: "dictation", routes: dictationRoutes },
  { name: "uploads", routes: uploadsRoutes },
  { name: "models", routes: modelsRoutes },
  { name: "updates", routes: updatesRoutes },
  { name: "backup", routes: backupRoutes },
  { name: "vault", routes: vaultRoutes },
  { name: "jobs", routes: kitRoutes(jobRoutes, JOBS_ACCESS), at: "/jobs" },
  { name: "storage", routes: kitRoutes(storageRoutes, STORAGE_ACCESS), at: "/storage" },
  { name: "settings", routes: kitRoutes(appSettingsRoutes, SETTINGS_ACCESS), at: "/settings" },
  { name: "mcp", routes: kitRoutes(mcpAccountRoutes, MCP_ACCESS), at: "/mcp" },
  { name: "push", routes: pushRoutes },
  { name: "options", routes: optionsRoutes },
  { name: "owner-plugins", routes: ownerPluginsRoutes },
  { name: "observability", routes: observabilityRoutes },
  {
    name: "notifications",
    routes: kitRoutes(notificationRoutes, NOTIFICATIONS_ACCESS),
    at: "/notifications",
  },
];
