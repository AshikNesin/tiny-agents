import type { Hono } from "hono";
import { findTargetHandler, isMiddleware } from "hono/utils/handler";
import { adminAuthMiddleware } from "./middlewares/admin-auth.middleware";
import { requireAdmin, requireSession } from "./session";

type RouteTable = Pick<Hono, "routes">;
type RouteEntry = RouteTable["routes"][number];

const GUARDS = new Set<unknown>([requireSession, requireAdmin, adminAuthMiddleware]);

const isGuard = ({ handler }: RouteEntry) => GUARDS.has(findTargetHandler(handler));

const nameOf = ({ method, path }: RouteEntry) => `${method} ${path}`;

const covers = (guard: RouteEntry, route: RouteEntry) =>
  (guard.method === "ALL" || guard.method === route.method) &&
  (guard.path === route.path ||
    (guard.path.endsWith("/*") && `${route.path}/`.startsWith(guard.path.slice(0, -1))));

export function openRoutes({ routes }: RouteTable): string[] {
  const open = routes.filter((route, index) => {
    const behindGuard = routes.slice(0, index + 1).some((r) => isGuard(r) && covers(r, route));
    const beforeGuard = () =>
      isMiddleware(findTargetHandler(route.handler)) &&
      routes.slice(index).some((later) => isGuard(later) && nameOf(later) === nameOf(route));
    return !behindGuard && !beforeGuard();
  });
  return [...new Set(open.map(nameOf))];
}
