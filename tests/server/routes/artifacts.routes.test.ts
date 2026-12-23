import { eq } from "drizzle-orm";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { artifacts, botGuests, bots, db, users } from "../../../apps/web/src/server/db";
import { artifactStore } from "../../../apps/web/src/core-plugins/artifacts/server/artifacts.store";
import { artifactsPlugin } from "../../../apps/web/src/core-plugins/artifacts/plugin";
import { api, createTestApp } from "../helpers";
import { authToken, resetAppTables, seedBot } from "../fixtures";

const app = createTestApp();
const ownerToken = await authToken("artifacts-owner@example.com", 880_001);

type Data = any;

const asOwner = (path: string, init: { method?: string; json?: unknown } = {}) =>
  api<Data>(app, path, { ...init, token: ownerToken });

async function seedArtifact(content = "# Plan\n\n- one\n- two\n") {
  const bot = await seedBot();
  const ref = await artifactStore.create(bot.conversationId!, {
    idempotencyKey: `key-${bot.id}-1`,
    title: "Trip plan",
    name: "trip-plan.md",
    content,
  });
  return { bot, ref };
}

async function newChat(botId: string, conversationId: string) {
  await db.update(bots).set({ conversationId }).where(eq(bots.id, botId));
}

describe("artifacts", () => {
  const made: number[] = [];

  beforeEach(async () => {
    await resetAppTables();
  });

  afterEach(async () => {
    for (const id of made.splice(0)) await db.delete(users).where(eq(users.id, id));
  });

  it("gives a new artifact a short server id and derives how it shows from its name", async () => {
    const { ref } = await seedArtifact();
    expect(ref.slug).toMatch(/^art_[a-z0-9]{6}$/);
    expect(ref).toMatchObject({
      title: "Trip plan",
      name: "trip-plan.md",
      kind: "markdown",
      language: null,
      seq: 1,
    });
  });

  it("keeps every change as a new version and refuses one built on an old version", async () => {
    const { bot, ref } = await seedArtifact();
    const conversation = bot.conversationId!;

    const edited = await artifactStore.commit(conversation, {
      idempotencyKey: "key-edit",
      slug: ref.slug,
      baseSeq: 1,
      op: "edit",
      content: "# Plan\n\n- one\n- three\n",
    });
    expect(edited).toEqual({ artifact: { ...ref, seq: 2 } });

    const stale = await artifactStore.commit(conversation, {
      idempotencyKey: "key-stale",
      slug: ref.slug,
      baseSeq: 1,
      op: "rewrite",
      content: "lost",
    });
    expect(stale).toEqual({ stale: { ...ref, seq: 2 } });

    expect((await artifactStore.read(conversation, ref.slug))?.content).toBe(
      "# Plan\n\n- one\n- three\n",
    );
    expect((await artifactStore.read(conversation, ref.slug, 1))?.content).toBe(
      "# Plan\n\n- one\n- two\n",
    );
  });

  it("returns the same version when a replayed tool call commits again", async () => {
    const { bot, ref } = await seedArtifact();
    const change = {
      idempotencyKey: "key-replay",
      slug: ref.slug,
      baseSeq: 1,
      op: "rewrite" as const,
      content: "v2",
    };
    const first = await artifactStore.commit(bot.conversationId!, change);
    const again = await artifactStore.commit(bot.conversationId!, change);
    expect(again).toEqual(first);
    expect((await artifactStore.read(bot.conversationId!, ref.slug))?.seq).toBe(2);
  });

  it("lets a later chat with the same bot list and continue an artifact, once it has read it", async () => {
    const { bot, ref } = await seedArtifact();
    await newChat(bot.id, "later-chat");

    const listed = await artifactStore.list("later-chat");
    expect(listed.map((r) => [r.slug, r.seq, r.here])).toEqual([[ref.slug, 1, false]]);
    expect(await artifactStore.seen("later-chat", ref.slug)).toBeUndefined();

    await artifactStore.read("later-chat", ref.slug);
    expect(await artifactStore.seen("later-chat", ref.slug)).toBe(1);
    const continued = await artifactStore.commit("later-chat", {
      idempotencyKey: "key-later",
      slug: ref.slug,
      baseSeq: 1,
      op: "rewrite",
      content: "# Plan\n\n- continued\n",
    });
    expect(continued).toEqual({ artifact: { ...ref, seq: 2 } });
    expect(await artifactStore.seen("later-chat", ref.slug)).toBe(2);
  });

  it("does not let one bot reach another bot's artifact by its id", async () => {
    const { ref } = await seedArtifact();
    const other = await seedBot();
    expect(await artifactStore.read(other.conversationId!, ref.slug)).toBeUndefined();
    expect(await artifactStore.list(other.conversationId!)).toEqual([]);
  });

  it("refuses a rename that would change how the artifact shows", async () => {
    const { bot, ref } = await seedArtifact();
    await expect(
      artifactStore.commit(bot.conversationId!, {
        idempotencyKey: "key-rename",
        slug: ref.slug,
        baseSeq: 1,
        op: "rewrite",
        name: "trip-plan.html",
        content: "<p>x</p>",
      }),
    ).rejects.toThrow("trip-plan.html would show as html, but " + ref.slug + " is markdown");
  });

  it("serves versions to the owner and restores an old one as a new version", async () => {
    const { bot, ref } = await seedArtifact();
    await artifactStore.commit(bot.conversationId!, {
      idempotencyKey: "key-rw",
      slug: ref.slug,
      baseSeq: 1,
      op: "rewrite",
      title: "Trip plan v2",
      content: "rewritten",
    });
    const base = `/api/v1/bots/${bot.id}/artifacts/${ref.id}`;

    const detail = await asOwner(base);
    expect(detail.status).toBe(200);
    expect(detail.body.data).toMatchObject({
      slug: ref.slug,
      title: "Trip plan v2",
      kind: "markdown",
      headSeq: 2,
    });
    expect(detail.body.data.versions.map((v: Data) => [v.seq, v.op])).toEqual([
      [2, "rewrite"],
      [1, "create"],
    ]);

    const first = await asOwner(`${base}/versions/1`);
    expect(first.body.data).toMatchObject({ seq: 1, content: "# Plan\n\n- one\n- two\n" });

    const restored = await asOwner(`${base}/restore`, { method: "POST", json: { seq: 1 } });
    expect(restored.status).toBe(200);
    expect(restored.body.data).toMatchObject({ headSeq: 3, title: "Trip plan" });
    expect(restored.body.data.versions[0]).toMatchObject({
      seq: 3,
      op: "restore",
      author: "owner",
    });
    expect((await asOwner(`${base}/versions/3`)).body.data.content).toBe(
      "# Plan\n\n- one\n- two\n",
    );
  });

  it("lists every bot's artifacts for the owner's Artifacts page, newest change first", async () => {
    const { bot, ref } = await seedArtifact();
    const other = await seedBot({ name: "Writer" });
    const page = await artifactStore.create(other.conversationId!, {
      idempotencyKey: "key-page",
      title: "Counter",
      name: "counter.html",
      content: "<p>0</p>",
    });
    await db
      .update(artifacts)
      .set({ updatedAt: new Date(Date.now() - 60_000) })
      .where(eq(artifacts.id, page.id));
    await artifactStore.commit(bot.conversationId!, {
      idempotencyKey: "key-bump",
      slug: ref.slug,
      baseSeq: 1,
      op: "edit",
      content: "# Plan\n",
    });

    const listed = await asOwner("/api/v1/artifacts");
    expect(listed.status).toBe(200);
    expect(
      listed.body.data.map((a: Data) => [a.slug, a.title, a.name, a.kind, a.headSeq, a.botName]),
    ).toEqual([
      [ref.slug, "Trip plan", "trip-plan.md", "markdown", 2, bot.name],
      [page.slug, "Counter", "counter.html", "html", 1, "Writer"],
    ]);
  });

  it("gives each library card a few plain lines of the latest version to preview", async () => {
    const { bot, ref } = await seedArtifact(
      "# Trip plan\n\n- Take the **train** to Porto\n- Stay 3 nights\n",
    );
    const page = await artifactStore.create(bot.conversationId!, {
      idempotencyKey: "key-preview-page",
      title: "Week",
      name: "week.html",
      content:
        "<html><head><style>h1{color:red}</style><script>alert(1)</script></head>" +
        "<body><h1>Week at a glance</h1><p>Mon &amp; Tue: deep work</p></body></html>",
    });
    await artifactStore.commit(bot.conversationId!, {
      idempotencyKey: "key-preview-edit",
      slug: ref.slug,
      baseSeq: 1,
      op: "edit",
      content: "# Trip plan v2\n\n| Day | Plan |\n|---|---|\n| 1 | Lisbon |\n",
    });

    const listed = await asOwner("/api/v1/artifacts");
    const previews = Object.fromEntries(listed.body.data.map((a: Data) => [a.slug, a.preview]));
    expect(previews[ref.slug]).toBe("Trip plan v2\nDay · Plan\n1 · Lisbon");
    expect(previews[page.slug]).toBe("Week at a glance\nMon & Tue: deep work");
  });

  it("previews a page's body text even when its head is longer than the preview window", async () => {
    const { bot } = await seedArtifact();
    const page = await artifactStore.create(bot.conversationId!, {
      idempotencyKey: "key-preview-long-head",
      title: "Flow",
      name: "flow.html",
      content:
        `<!doctype html><html><head><style>${".a{color:red}\n".repeat(600)}</style></head>` +
        "<body><h1>Context mode</h1><p>One tool call, end to end</p></body></html>",
    });

    const listed = await asOwner("/api/v1/artifacts");
    const preview = listed.body.data.find((a: Data) => a.slug === page.slug).preview;
    expect(preview).toBe("Context mode\nOne tool call, end to end");
  });

  it("does not show the Artifacts page's list to a guest", async () => {
    await seedArtifact();
    const email = `artifacts-list-guest-${Date.now()}@example.com`;
    const created = await asOwner("/api/v1/people", {
      method: "POST",
      json: { name: "Sam", email, password: "secret-pass" },
    });
    made.push(created.body.data.id);
    const guestToken = await authToken(email, created.body.data.id);
    const listed = await api(app, "/api/v1/artifacts", { token: guestToken });
    expect(listed.status).toBe(403);
  });

  it("does not serve an artifact under another bot", async () => {
    const { ref } = await seedArtifact();
    const other = await seedBot();
    expect((await asOwner(`/api/v1/bots/${other.id}/artifacts/${ref.id}`)).status).toBe(404);
  });

  it("keeps an image's bytes, serves them raw with locked-down headers, and restores them", async () => {
    const bot = await seedBot();
    const conversation = bot.conversationId!;
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
    const ref = await artifactStore.create(conversation, {
      idempotencyKey: "key-png",
      title: "Chart",
      name: "chart.png",
      content: png,
    });
    expect(ref).toMatchObject({ kind: "image", name: "chart.png", seq: 1 });
    await artifactStore.commit(conversation, {
      idempotencyKey: "key-png-2",
      slug: ref.slug,
      baseSeq: 1,
      op: "rewrite",
      content: new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]),
    });
    expect(await artifactStore.read(conversation, ref.slug, 1)).toMatchObject({ content: png });

    const raw = await app.request(`/api/v1/bots/${bot.id}/artifacts/${ref.id}/versions/1/raw`, {
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(raw.status).toBe(200);
    expect(new Uint8Array(await raw.arrayBuffer())).toEqual(png);
    expect(Object.fromEntries(raw.headers)).toMatchObject({
      "content-type": "image/png",
      "content-disposition": 'inline; filename="chart.png"',
      "content-security-policy": "default-src 'none'; sandbox",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "x-robots-tag": "noindex",
    });

    const base = `/api/v1/bots/${bot.id}/artifacts/${ref.id}`;
    const restored = await asOwner(`${base}/restore`, { method: "POST", json: { seq: 1 } });
    expect(restored.body.data).toMatchObject({ headSeq: 3, kind: "image" });
    expect(await artifactStore.read(conversation, ref.slug)).toMatchObject({
      seq: 3,
      content: png,
    });
  });

  it("serves a PDF as a download, text as plain text, and a page only inside a sandbox", async () => {
    const bot = await seedBot();
    const create = (key: string, name: string, content: string | Uint8Array) =>
      artifactStore.create(bot.conversationId!, {
        idempotencyKey: key,
        title: name,
        name,
        content,
      });
    const pdf = await create("key-pdf", "deck.pdf", new TextEncoder().encode("%PDF-1.7\n"));
    const notes = await create("key-md", "notes.md", "# Notes\n");
    const page = await create("key-html", "page.html", "<h1>Q3</h1><script>alert(1)</script>");
    const rawOf = (id: string) =>
      app.request(`/api/v1/bots/${bot.id}/artifacts/${id}/versions/1/raw`, {
        headers: { authorization: `Bearer ${ownerToken}` },
      });

    const file = await rawOf(pdf.id);
    expect(pdf.kind).toBe("file");
    expect(file.headers.get("content-type")).toBe("application/octet-stream");
    expect(file.headers.get("content-disposition")).toBe('attachment; filename="deck.pdf"');

    const text = await rawOf(notes.id);
    expect(text.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await text.text()).toBe("# Notes\n");

    const shown = await rawOf(page.id);
    expect(shown.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(shown.headers.get("content-security-policy")).toBe(
      "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'self'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'",
    );
    const body = await shown.text();
    expect(body).toMatch(/^<!doctype html><html><head>.*color-scheme:light/);
    expect(body).toContain("<h1>Q3</h1><script>alert(1)</script></body></html>");
  });

  it("refuses to put text into an image artifact, or bytes into a text one", async () => {
    const { bot, ref } = await seedArtifact();
    await expect(
      artifactStore.commit(bot.conversationId!, {
        idempotencyKey: "key-bytes-into-text",
        slug: ref.slug,
        baseSeq: 1,
        op: "rewrite",
        content: new Uint8Array([0x89, 0x50]),
      }),
    ).rejects.toThrow(`${ref.slug} is text; this content is not. Create a new artifact for it.`);
  });

  it("saves the owner's edit as a new version, and refuses one made on an old version", async () => {
    const { bot, ref } = await seedArtifact();
    const base = `/api/v1/bots/${bot.id}/artifacts/${ref.id}`;

    const saved = await asOwner(`${base}/versions`, {
      method: "POST",
      json: { baseSeq: 1, content: "# Plan\n\n- one\n- two\n- three\n" },
    });
    expect(saved.status).toBe(200);
    expect(saved.body.data).toMatchObject({ headSeq: 2 });
    expect(saved.body.data.versions[0]).toMatchObject({ seq: 2, op: "edit", author: "owner" });
    expect((await asOwner(`${base}/versions/2`)).body.data.content).toBe(
      "# Plan\n\n- one\n- two\n- three\n",
    );

    const stale = await asOwner(`${base}/versions`, {
      method: "POST",
      json: { baseSeq: 1, content: "lost" },
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error?.message).toBe(
      "This artifact changed to v2 while you were editing. Copy your text, reload, and save again.",
    );
  });

  it("tells the bot, once per chat that saw it, that the owner changed an artifact", async () => {
    const { bot, ref } = await seedArtifact();
    const conversation = bot.conversationId!;
    const artifactNotices = (id: string) =>
      artifactsPlugin.context!({ conversationId: Number(id) || -1 });
    const base = `/api/v1/bots/${bot.id}/artifacts/${ref.id}`;
    expect(await artifactNotices(conversation)).toBeUndefined();

    await asOwner(`${base}/versions`, {
      method: "POST",
      json: { baseSeq: 1, content: "# Plan\n\n- owner's line\n" },
    });
    expect(await artifactNotices(conversation)).toBe(
      `The owner changed ${ref.slug} "Trip plan" to v2 after you saw v1. Read it before you change it.`,
    );
    expect(await artifactNotices("999999")).toBeUndefined();

    await artifactStore.read(conversation, ref.slug);
    expect(await artifactNotices(conversation)).toBeUndefined();
  });

  it("refuses an owner's text save onto an image", async () => {
    const bot = await seedBot();
    const ref = await artifactStore.create(bot.conversationId!, {
      idempotencyKey: "key-png-owner",
      title: "Chart",
      name: "chart.png",
      content: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    });
    const saved = await asOwner(`/api/v1/bots/${bot.id}/artifacts/${ref.id}/versions`, {
      method: "POST",
      json: { baseSeq: 1, content: "text" },
    });
    expect(saved.status).toBe(400);
    expect(saved.body.error?.message).toBe("Only text artifacts can be edited here.");
  });

  it("lets a guest read a shared bot's artifact but not restore it", async () => {
    const { bot, ref } = await seedArtifact();
    const email = `artifacts-guest-${Date.now()}@example.com`;
    const created = await asOwner("/api/v1/people", {
      method: "POST",
      json: { name: "Priya", email, password: "secret-pass" },
    });
    expect(created.status).toBe(201);
    const guestId: number = created.body.data.id;
    made.push(guestId);
    const guestToken = await authToken(email, guestId);
    const base = `/api/v1/bots/${bot.id}/artifacts/${ref.id}`;

    expect((await api(app, base, { token: guestToken })).status).toBe(404);

    await db.insert(botGuests).values({ botId: bot.id, userId: guestId });
    expect((await api(app, base, { token: guestToken })).status).toBe(200);
    expect((await api(app, `${base}/versions/1`, { token: guestToken })).status).toBe(200);
    const raw = await app.request(`${base}/versions/1/raw`, {
      headers: { authorization: `Bearer ${guestToken}` },
    });
    expect(raw.status).toBe(200);
    const restore = await api(app, `${base}/restore`, {
      method: "POST",
      json: { seq: 1 },
      token: guestToken,
    });
    expect(restore.status).toBe(403);
    const save = await api(app, `${base}/versions`, {
      method: "POST",
      json: { baseSeq: 1, content: "guest text" },
      token: guestToken,
    });
    expect(save.status).toBe(403);
  });

  it("drops a bot's artifacts with the bot", async () => {
    const { bot } = await seedArtifact();
    await db.delete(bots).where(eq(bots.id, bot.id));
    expect(await db.select().from(artifacts)).toEqual([]);
  });

  it("serves the frame shell with a sandboxing CSP and no artifact content", async () => {
    const response = await app.request("/api/v1/artifact-frame");
    expect(response.status).toBe(200);
    const csp = response.headers.get("content-security-policy") ?? "";
    expect(csp).toMatch(/^sandbox allow-scripts;/);
    expect(csp).not.toContain("allow-same-origin");
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-ancestors 'self'");
    const body = await response.text();
    expect(body).toContain('postMessage({ type: "artifact.ready", nonce: nonce }, appOrigin)');
  });

  it("lets a page load only the shelf's scripts, and serves Chart.js from the shelf", async () => {
    const frame = await app.request("/api/v1/artifact-frame");
    expect(frame.headers.get("content-security-policy")).toContain(
      "script-src 'unsafe-inline' 'self'",
    );

    const chart = await app.request("/api/v1/artifact-lib/chart.js");
    expect(chart.status).toBe(200);
    expect(chart.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    expect(chart.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await chart.text()).toContain("Chart.js v4");

    expect((await app.request("/api/v1/artifact-lib/other.js")).status).toBe(404);
  });

  it("serves a frame shell that only renders the artifact it asked for", async () => {
    const response = await app.request("/api/v1/artifact-frame");
    const body = await response.text();
    expect(body).toContain("artifact.ready");
    expect(body).toMatch(/nonce/);
    expect(body).toContain("data.nonce !== nonce");
    expect(body).toContain("event.origin !== appOrigin");
    expect(body).toContain("event.source !== window.parent");
    expect(body).toContain('data.type !== "artifact.render"');
    expect(body).toContain("window.parent.postMessage");
  });

  it("renders only a render request from the app origin that echoes the shell's nonce", async () => {
    const body = await (await app.request("/api/v1/artifact-frame")).text();
    const appOrigin = "http://localhost:3000";
    const dom = new JSDOM(body, {
      url: `${appOrigin}/api/v1/artifact-frame`,
      runScripts: "dangerously",
    });
    const shell = dom.window;
    const readies: { nonce: unknown }[] = [];
    shell.addEventListener("message", (event) => {
      const data = event.data as { type?: string; nonce?: unknown };
      if (data?.type === "artifact.ready") readies.push({ nonce: data.nonce });
    });
    const send = (over: Record<string, unknown>, origin: string) =>
      shell.dispatchEvent(
        new shell.MessageEvent("message", {
          data: { type: "artifact.render", kind: "html", content: "<p>FORGED</p>", ...over },
          origin,
          source: shell.parent,
        }),
      );

    send({ nonce: "attacker-guess" }, appOrigin);
    send({ nonce: null }, appOrigin);
    send({ nonce: "attacker-guess" }, "https://evil.example");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(shell.document.body.textContent).not.toContain("FORGED");
    expect(readies).toHaveLength(1);
    expect(typeof readies[0]!.nonce).toBe("string");
    expect((readies[0]!.nonce as string).length).toBeGreaterThanOrEqual(32);
    shell.close();
  });

  it("renders the artifact when the app origin echoes the shell's own nonce", async () => {
    const body = await (await app.request("/api/v1/artifact-frame")).text();
    const appOrigin = "http://localhost:3000";
    const dom = new JSDOM(body, {
      url: `${appOrigin}/api/v1/artifact-frame`,
      runScripts: "dangerously",
      beforeParse(window) {
        window.parent.postMessage = (data: unknown) => {
          const message = data as { type?: string; nonce?: unknown };
          if (message?.type === "artifact.ready" && typeof message.nonce === "string") {
            window.dispatchEvent(
              new window.MessageEvent("message", {
                data: {
                  type: "artifact.render",
                  kind: "html",
                  content: '<p id="real">REAL CONTENT</p>',
                  nonce: message.nonce,
                },
                origin: appOrigin,
                source: window.parent,
              }),
            );
          }
          return undefined;
        };
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(dom.window.document.querySelector("#real")?.textContent).toBe("REAL CONTENT");
    dom.window.close();
  });

  it("wraps an HTML fragment in a plain page, dark when the app is dark, and leaves a whole document alone", async () => {
    const body = await (await app.request("/api/v1/artifact-frame")).text();
    const render = async (content: string, theme?: string) => {
      const appOrigin = "http://localhost:3000";
      const dom = new JSDOM(body, {
        url: `${appOrigin}/api/v1/artifact-frame`,
        runScripts: "dangerously",
        beforeParse(window) {
          window.parent.postMessage = (data: unknown) => {
            const message = data as { type?: string; nonce?: unknown };
            if (message?.type === "artifact.ready") {
              window.dispatchEvent(
                new window.MessageEvent("message", {
                  data: {
                    type: "artifact.render",
                    kind: "html",
                    content,
                    nonce: message.nonce,
                    ...(theme ? { theme } : {}),
                  },
                  origin: appOrigin,
                  source: window.parent,
                }),
              );
            }
            return undefined;
          };
        },
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      const doc = dom.window.document;
      const seen = {
        styles: doc.querySelectorAll("style").length,
        scheme: doc.querySelector("style")?.textContent?.includes("color-scheme:light") ?? false,
        dark: doc.querySelector("style")?.textContent?.includes("color-scheme:dark") ?? false,
        heading: doc.querySelector("h1")?.textContent,
      };
      dom.window.close();
      return seen;
    };

    expect(await render("<h1>Q3</h1><p>Revenue up.</p>")).toEqual({
      styles: 1,
      scheme: true,
      dark: false,
      heading: "Q3",
    });
    expect(await render("<h1>Q3</h1>", "dark")).toEqual({
      styles: 1,
      scheme: false,
      dark: true,
      heading: "Q3",
    });
    expect(await render("  <!-- made by a script -->\n<h1>Q3</h1>")).toMatchObject({
      styles: 1,
      heading: "Q3",
    });
    expect(
      await render("<!doctype html><html><head></head><body><h1>Q3</h1></body></html>"),
    ).toEqual({ styles: 0, scheme: false, dark: false, heading: "Q3" });
    expect(
      await render("\n  <!-- built -->\n<!DOCTYPE html><html><body><h1>Q3</h1></body></html>"),
    ).toEqual({ styles: 0, scheme: false, dark: false, heading: "Q3" });
  });
});
