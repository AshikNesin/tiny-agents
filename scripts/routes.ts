import { createWebApp } from "../apps/web/src/server/app";
import { isAccessGuard } from "../apps/web/src/server/api/routes";

const table = createWebApp().routes;

if (process.argv.includes("--json")) {
  const rows = new Map<string, { method: string; path: string }>();
  for (const { method, path } of table) {
    if (method !== "ALL") rows.set(`${method} ${path}`, { method, path });
  }
  console.log(JSON.stringify([...rows.values()]));
} else {
  const rows = table
    .flatMap((route) =>
      isAccessGuard(route.handler)
        ? [[route.handler.access, route.method, route.path] as const]
        : [],
    )
    .toSorted((a, b) => a[2].localeCompare(b[2]) || a[1].localeCompare(b[1]));

  for (const [access, method, path] of rows) {
    console.log(`${access.padEnd(14)}${method.padEnd(7)}${path}`);
  }
}
