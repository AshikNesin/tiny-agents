/**
 * Layout scan: every page and settings section at one viewport
 * (LAYOUT_VIEWPORT=phone, the default, or desktop), over stress data with long
 * unbroken names, failing on any finding of scripts/layout-probe.mjs. Then a
 * canary: with overflow-wrap turned off on /tasks (the bug 60e2f5f0 fixed) the
 * probe must report the clipped title, or the scan has gone blind. Since the
 * Home redesign the desktop row truncates its title with an ellipsis by
 * design, which the probe rightly accepts, so the canary strips the ellipsis
 * too and asks for the clip-without-ellipsis the probe must catch.
 * Run it through `pnpm check:layout` (scripts/layout-scan.mjs), which owns the instance.
 */
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { journey, now } from "../scripts/lib.mjs";
import { CHECKS, VIEWPORTS, layoutPages, probe } from "../scripts/layout-probe.mjs";

const viewport = process.env.LAYOUT_VIEWPORT ?? "phone";
if (!VIEWPORTS[viewport]) {
  console.error(`LAYOUT_VIEWPORT must be one of ${Object.keys(VIEWPORTS).join(", ")}`);
  process.exit(2);
}
const LONG = "Supercalifragilistic".repeat(15);
const long = (max) => LONG.slice(0, max);

const findingsOf = (result) =>
  Object.keys(CHECKS).flatMap((check) =>
    (result[check] ?? []).map((detail) => `${CHECKS[check]}: ${detail}`),
  );

async function settle(page) {
  try {
    await page.locator("main, h1, [role=main]").first().waitFor({ timeout: 15_000 });
  } catch (error) {
    if (!/Timeout/.test(String(error))) throw error;
  }
  await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready).catch(() => {});
}

async function navigate(page, target) {
  await page.evaluate((to) => {
    history.pushState(null, "", to);
    dispatchEvent(new PopStateEvent("popstate"));
  }, target);
}

await journey(
  `layout-${viewport}`,
  async ({ page, step, proof, api }) => {
    const filled = {};
    await step("seed long unbroken names in every list", async () => {
      const models = await api.get("/models");
      const bot = await api.post("/bots", { name: long(100), modelId: models.defaultModelId });
      filled["/chats/:botId"] = `/chats/${bot.id}`;
      await api.post(`/bots/${bot.id}/messages`, { requestId: randomUUID(), text: long(300) });
      await api.put("/memory/pages", {
        scope: "bot",
        botId: bot.id,
        path: "MEMORY.md",
        content: `- ${long(300)}`,
      });
      await api.post("/tasks", {
        title: long(300),
        description: long(300),
        dueAt: now().toISOString(),
      });
      await api.post("/routines", {
        botId: bot.id,
        name: long(80),
        prompt: long(300),
        schedule: { kind: "interval", minutes: 60 },
        enabled: false,
      });
      const skill = await api.post("/skills", {
        name: long(64).toLowerCase(),
        description: long(300),
      });
      filled["/skills/:id"] = `/skills/${skill.id}`;
      const item = await api.post("/vault/items", {
        kind: "login",
        title: long(120),
        values: { username: long(120), password: long(40) },
        policy: { handle: long(48).toLowerCase() },
      });
      filled["/vault/items/:handle"] = `/vault/items/${item.handle ?? long(48).toLowerCase()}`;
      await api.post("/people", {
        email: `layout-${Date.now()}@example.com`,
        password: randomUUID(),
        name: long(120),
      });
    });

    const only = process.env.LAYOUT_PAGES?.split(",");
    const pages = layoutPages(process.cwd(), filled).filter((p) => !only || only.includes(p));
    await page.goto("/chats", { waitUntil: "domcontentloaded" });
    const report = [];
    for (const target of pages) {
      const started = Date.now();
      await navigate(page, target);
      await settle(page);
      const findings = findingsOf(await page.evaluate(probe));
      const landed = new URL(page.url()).pathname;
      if (landed === "/login") findings.push("the session ended: the page sent us to /login");
      report.push({ page: target, landed, ms: Date.now() - started, findings });
      console.log(
        `  ${findings.length ? "FAIL" : "ok  "} ${viewport} ${target}${landed === target ? "" : ` -> ${landed}`}`,
      );
      for (const finding of findings) console.log(`         ${finding}`);
      if (findings.length) await proof(`${target.replace(/\W+/g, "-").replace(/^-|-$/g, "")}`);
    }
    writeFileSync(
      path.join(process.env.TA_VERIFY_EVIDENCE, `layout-${viewport}`, "layout.json"),
      JSON.stringify({ viewport, pages: report }, null, 2),
    );
    const failing = report.filter((r) => r.findings.length);
    await step(`no layout findings on ${pages.length} pages at ${viewport} width`, async () => {
      if (failing.length)
        throw new Error(
          `${failing.length} page(s) with findings: ${failing.map((r) => r.page).join(", ")}`,
        );
    });

    await step("canary: the scan reports a task title that no longer wraps", async () => {
      await page.goto("/tasks", { waitUntil: "domcontentloaded" });
      await settle(page);
      await page.addStyleTag({
        content:
          "* { overflow-wrap: normal !important; word-break: normal !important;" +
          " text-overflow: clip !important; -webkit-line-clamp: none !important; }",
      });
      const findings = findingsOf(await page.evaluate(probe));
      if (!findings.some((finding) => finding.includes(LONG.slice(0, 30))))
        throw new Error(
          `with wrapping and the ellipsis off, the probe no longer reports the task title: ${JSON.stringify(findings)}`,
        );
    });
  },
  { contextOptions: { ...VIEWPORTS[viewport], deviceScaleFactor: 1, reducedMotion: "reduce" } },
);
