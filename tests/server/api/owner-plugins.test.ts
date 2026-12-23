import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { like } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { NODE_PORTS } from "../../../apps/web/src/server/api/owner-plugins/owner-plugins.load";
import { installAppForTests } from "../../../apps/web/src/server/app-root";
import { db, guests, kv } from "../../../apps/web/src/server/db";
import type { OwnerPlugins } from "../../../apps/web/src/shared/api/owner-plugins";
import { api, createTestApp, type TestApp } from "../helpers";
import { authToken, closeAppRuntime, openAppRuntime, resetAppTables } from "../fixtures";

const OWNER_ID = 993_301;
const GUEST_ID = 993_302;
const ownerToken = await authToken("plugins-owner@example.com", OWNER_ID);
const guestToken = await authToken("plugins-guest@example.com", GUEST_ID);

const HELLO = `export default {
  fetch(request: Request): Response {
    const url = new URL(request.url);
    return Response.json({ message: "hello", path: url.pathname, method: request.method });
  },
};
`;

const HELLO_V2 = HELLO.replace('"hello"', '"hello again"');

describe("owner plugins", () => {
  let app: TestApp;
  let dir: string;

  function write(id: string, file: string, text: string): void {
    mkdirSync(path.dirname(path.join(dir, id, file)), { recursive: true });
    writeFileSync(path.join(dir, id, file), text);
  }

  const list = async () =>
    (await api<OwnerPlugins>(app, "/api/v1/owner-plugins", { token: ownerToken })).body.data!;

  const approve = (id: string, hash: string, token = ownerToken) =>
    api<OwnerPlugins>(app, `/api/v1/owner-plugins/${id}/approve`, {
      method: "POST",
      json: { hash },
      token,
    });

  const call = (pathname: string, init: RequestInit = {}) =>
    app.request(`/api/v1/p/${pathname}`, {
      ...init,
      headers: { authorization: `Bearer ${ownerToken}` },
    });

  beforeEach(async () => {
    await openAppRuntime();
    await resetAppTables();
    db.delete(kv).where(like(kv.key, "OWNER_PLUGIN%")).run();
    dir = mkdtempSync(path.join(tmpdir(), "owner-plugins-test-"));
    installAppForTests({
      ownerPluginHost: { dir, ports: NODE_PORTS },
      ownerPlugins: new Map(),
      builtInReplacements: new Map(),
    });
    app = createTestApp();
  });

  afterEach(async () => {
    rmSync(dir, { recursive: true, force: true });
    await closeAppRuntime();
  });

  it("does not run a plugin until the owner approves its files", async () => {
    write("hello", "plugin.ts", HELLO);

    const before = await list();
    expect(before.folder).toBe(dir);
    expect(before.plugins).toEqual([
      {
        id: "hello",
        status: "waiting",
        hash: before.plugins[0]!.hash,
        runningHash: null,
        error: null,
        server: true,
        page: false,
        builtIn: false,
        files: [{ path: "plugin.ts", text: HELLO }],
        tools: [],
        approved: null,
        undoable: false,
      },
    ]);
    expect((await call("hello/greet")).status).toBe(404);

    const approved = await approve("hello", before.plugins[0]!.hash);
    expect(approved.status).toBe(200);
    expect(approved.body.data!.plugins[0]).toMatchObject({ status: "running", error: null });

    const greeted = await call("hello/greet?x=1");
    expect(greeted.status).toBe(200);
    expect(await greeted.json()).toEqual({ message: "hello", path: "/greet", method: "GET" });

    const posted = await call("hello/things", { method: "POST" });
    expect(await posted.json()).toEqual({ message: "hello", path: "/things", method: "POST" });
  });

  it("keeps running the approved files when they change, until the new ones are approved", async () => {
    write("hello", "plugin.ts", HELLO);
    const first = (await list()).plugins[0]!.hash;
    await approve("hello", first);

    write("hello", "plugin.ts", HELLO_V2);
    const changed = (await list()).plugins[0]!;
    expect(changed.status).toBe("changed");
    expect(changed.runningHash).toBe(first);
    expect(changed.hash).not.toBe(first);
    expect(await (await call("hello/")).json()).toMatchObject({ message: "hello" });

    expect(changed.approved).toEqual([{ path: "plugin.ts", text: HELLO }]);

    const after = await approve("hello", changed.hash);
    expect(after.body.data!.plugins[0]!.approved).toBeNull();
    expect(await (await call("hello/")).json()).toMatchObject({ message: "hello again" });
  });

  it("runs the approved files after a restart, even when the folder has changed since", async () => {
    write("hello", "plugin.ts", HELLO);
    await approve("hello", (await list()).plugins[0]!.hash);
    write("hello", "plugin.ts", HELLO_V2);

    installAppForTests({
      ownerPluginHost: { dir, ports: NODE_PORTS },
      ownerPlugins: new Map(),
      builtInReplacements: new Map(),
    });

    expect((await list()).plugins[0]).toMatchObject({ status: "changed" });
    expect(await (await call("hello/")).json()).toMatchObject({ message: "hello" });
  });

  it("stops a plugin whose folder is gone", async () => {
    write("hello", "plugin.ts", HELLO);
    await approve("hello", (await list()).plugins[0]!.hash);
    rmSync(path.join(dir, "hello"), { recursive: true });

    expect((await list()).plugins).toEqual([]);
    expect((await call("hello/")).status).toBe(404);
  });

  it("refuses an approval for files that are no longer on disk", async () => {
    write("hello", "plugin.ts", HELLO);
    const seen = (await list()).plugins[0]!.hash;
    write("hello", "plugin.ts", HELLO_V2);

    const stale = await approve("hello", seen);
    expect(stale.status).toBe(409);
    expect((await call("hello/")).status).toBe(404);
  });

  it("stops a plugin when the owner switches it off", async () => {
    write("hello", "plugin.ts", HELLO);
    await approve("hello", (await list()).plugins[0]!.hash);

    const off = await api<OwnerPlugins>(app, "/api/v1/owner-plugins/hello/approval", {
      method: "DELETE",
      token: ownerToken,
    });
    expect(off.body.data!.plugins[0]).toMatchObject({ status: "waiting", runningHash: null });
    expect((await call("hello/")).status).toBe(404);
  });

  it("reports a plugin that fails to load and leaves the server up", async () => {
    write("broken", "plugin.ts", "export default { nope: true };\n");
    const approved = await approve("broken", (await list()).plugins[0]!.hash);
    expect(approved.body.data!.plugins[0]).toMatchObject({
      status: "failed",
      error:
        "broken/plugin.ts must default-export an object with at least one of: a fetch(request) function, a tools list, on listeners, an every timer.",
    });
    expect((await call("broken/")).status).toBe(404);
  });

  const pageScript = async (id: string) =>
    (
      await app.request(`/api/v1/owner-plugins/${id}/page.js`, {
        headers: { authorization: `Bearer ${ownerToken}` },
      })
    ).text();

  it("rebuilds a built-in plugin's page half from its shipped source with the owner's file laid over it", async () => {
    const shipped = readFileSync("apps/web/src/core-plugins/memory/web.tsx", "utf8");
    write("memory", "web.tsx", shipped.replace('label: "Memory"', 'label: "What I remember"'));
    const listed = (await list()).plugins[0]!;
    expect(listed).toMatchObject({ id: "memory", status: "waiting", builtIn: true, page: true });

    await approve("memory", listed.hash);
    expect((await list()).plugins[0]).toMatchObject({ status: "running", error: null });
    const text = await pageScript("memory");
    expect(text).toContain('label: "What I remember"');
    expect(text).not.toContain('label: "Memory"');
    expect(text).toContain("MemoryPage");
    const wanted = JSON.parse(/await globalThis\.__tinyAgents\((\[.*?\])\)/.exec(text)![1]!);
    expect(wanted).toEqual(
      expect.arrayContaining(["lucide-react", "react", "~/client/lib/web-slots"]),
    );
  });

  const MEMORY_ROUTES = "apps/web/src/core-plugins/memory/server/memories.routes.ts";
  const GREETING = `router.hono.get("/memory/greeting", (c) => c.json({ said: "hello from a changed built-in" }));\n\nexport default router.hono;`;

  const greeting = () =>
    app.request("/api/v1/memory/greeting", {
      headers: { authorization: `Bearer ${ownerToken}` },
    });

  it("runs a built-in plugin's changed server file without a restart, and the shipped one again once switched off", async () => {
    const shipped = readFileSync(MEMORY_ROUTES, "utf8");
    write(
      "memory",
      "server/memories.routes.ts",
      shipped.replace("export default router.hono;", GREETING),
    );
    expect((await greeting()).status).toBe(404);

    await approve("memory", (await list()).plugins[0]!.hash);
    expect((await list()).plugins[0]).toMatchObject({ status: "running", error: null });
    const changed = await greeting();
    expect(changed.status).toBe(200);
    expect(await changed.json()).toEqual({ said: "hello from a changed built-in" });
    expect((await api(app, "/api/v1/memory/pages", { token: ownerToken })).status).toBe(200);
    expect((await app.request("/api/v1/memory/greeting")).status).toBe(401);

    await api(app, "/api/v1/owner-plugins/memory/approval", {
      method: "DELETE",
      token: ownerToken,
    });
    expect((await greeting()).status).toBe(404);
    expect((await api(app, "/api/v1/memory/pages", { token: ownerToken })).status).toBe(200);
  });

  it("keeps the shipped server half when a built-in's changed server file does not load", async () => {
    write(
      "memory",
      "plugin.ts",
      'import "left-pad";\nexport const memoryPlugin = { id: "memory" };\n',
    );
    await approve("memory", (await list()).plugins[0]!.hash);
    expect((await list()).plugins[0]).toMatchObject({
      status: "failed",
      error: expect.stringContaining('Cannot import "left-pad"'),
    });
    expect((await api(app, "/api/v1/memory/pages", { token: ownerToken })).status).toBe(200);
  });

  it("says why a built-in plugin's change does not load, and serves no page for it", async () => {
    write("memory", "web.tsx", 'import "../../server/db";\nexport const memoryWeb = {};\n');
    await approve("memory", (await list()).plugins[0]!.hash);
    expect((await list()).plugins[0]).toMatchObject({
      status: "failed",
      error: expect.stringContaining('Cannot import "../../server/db"'),
    });
    const pages = await api<unknown[]>(app, "/api/v1/owner-plugins/pages", { token: ownerToken });
    expect(pages.body.data).toEqual([]);
  });

  it("compiles the page half and serves it only once approved", async () => {
    write(
      "hello",
      "web.tsx",
      'import { useState } from "react";\nimport { defineWebPlugin } from "@tiny-agents/app";\nfunction Page() {\n  const [n] = useState(1);\n  return <p>hello {n}</p>;\n}\nexport default defineWebPlugin({ id: "hello", give: [] });\nexport { Page };\n',
    );
    const pagesBefore = await api<unknown[]>(app, "/api/v1/owner-plugins/pages", {
      token: ownerToken,
    });
    expect(pagesBefore.body.data).toEqual([]);

    const hash = (await list()).plugins[0]!.hash;
    await approve("hello", hash);
    const pages = await api<unknown[]>(app, "/api/v1/owner-plugins/pages", { token: ownerToken });
    expect(pages.body.data).toEqual([{ id: "hello", hash }]);

    const script = await app.request("/api/v1/owner-plugins/hello/page.js", {
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(script.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    const text = await script.text();
    expect(text).toContain(
      'const __tinyAgentsHost = await globalThis.__tinyAgents(["@tiny-agents/app","react","react/jsx-runtime"]);',
    );
    expect(text).not.toContain("useState = function");
  });

  it("lets a guest neither list, approve nor call a plugin", async () => {
    write("hello", "plugin.ts", HELLO);
    const hash = (await list()).plugins[0]!.hash;
    await approve("hello", hash);
    await db.insert(guests).values({ userId: GUEST_ID });

    expect((await api(app, "/api/v1/owner-plugins", { token: guestToken })).status).toBe(403);
    expect((await approve("hello", hash, guestToken)).status).toBe(403);
    const called = await app.request("/api/v1/p/hello/", {
      headers: { authorization: `Bearer ${guestToken}` },
    });
    expect(called.status).toBe(403);
  });
});
