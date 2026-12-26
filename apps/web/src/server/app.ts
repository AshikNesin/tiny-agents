import { Hono } from "hono";
import { createApp, type CreateAppOptions } from "@groot/core/app";
import type { AppEnv } from "@groot/core/types";
import { requireSession } from "@groot/core/session";
import appLinksRouter from "./api/system/app-links";
import oidcRouter from "./api/system/oidc";
import { guestGuard } from "./api/people/guest.guard";
import { revokeLiveAccess } from "./api/people/live-access";
import { FEATURES } from "./api/features";
import { plugins, replacedRoutes } from "./plugins";
import { readPushoverCredentials } from "@groot/core/notification/notification.service";
import { option } from "./api/options/options";
import { streamsRoutes } from "./api/streams/streams.multiplex";
import { createMcpRoutes, MCP_OPEN_CORS_PATHS } from "@groot/core/mcp/mcp.routes";
import { createMcpServer } from "./mcp/server";

export function registerJobHandlers(): void {
  for (const feature of FEATURES) feature.jobs?.();
  for (const plugin of plugins()) plugin.surface?.jobs?.();
}

export function createWebApp(options: Omit<CreateAppOptions, "routes"> = {}) {
  readPushoverCredentials(() => ({
    token: option("pushoverApiToken"),
    user: option("pushoverUserKey"),
  }));
  return createApp({
    ...options,
    openCorsPaths: [...MCP_OPEN_CORS_PATHS, ...(options.openCorsPaths ?? [])],
    routes(app) {
      app.route("/", createMcpRoutes({ server: createMcpServer }));
      const api = new Hono<AppEnv>();
      api.use(requireSession);
      api.use(guestGuard());
      api.route(
        "/",
        streamsRoutes((request, env) => app.fetch(request, env as AppEnv["Bindings"])),
      );
      const guards = [requireSession, guestGuard()];
      app.use("/api/v1/auth/logout", async (c, next) => {
        await next();
        const userId = c.get("user")?.userId;
        if (c.req.method === "POST" && c.res.ok && userId !== undefined) {
          revokeLiveAccess({ userId });
        }
      });
      app.use("/api/v1/*", replacedRoutes("open", guards));
      api.use(replacedRoutes("signedIn", guards));
      for (const feature of FEATURES) {
        if (feature.open) app.route(`/api/v1${feature.openAt ?? ""}`, feature.open);
        if (feature.routes) api.route(feature.at ?? "/", feature.routes);
      }
      for (const { surface } of plugins()) {
        if (surface?.open) app.route(`/api/v1${surface.openAt ?? ""}`, surface.open);
        for (const routes of [surface?.routes ?? []].flat()) api.route(surface?.at ?? "/", routes);
      }
      app.route("/", appLinksRouter);
      app.route("/", oidcRouter);
      app.route("/api/v1", api);
    },
  });
}
