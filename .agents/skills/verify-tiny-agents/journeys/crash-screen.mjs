// Feature: crash-screen (features/crash-screen.md). A page that crashes shows the app's
// own error screen, and one click hands the crash to T3 Code. T3 Code is a small local
// MCP server this journey starts, and the crash comes from a reply the page cannot draw.
import http from "node:http";
import { journey, expect } from "../scripts/lib.mjs";

const THREAD = "crash-journey-orchestrator";
const LINK = `https://app.t3.codes/threads/9ed47e88/${THREAD}`;

function fakeT3() {
  const sent = [];
  const state = { down: false };
  const results = {
    t3_thread_read: () => ({ thread: { status: "idle" } }),
    t3_thread_send: (args) => {
      sent.push(args);
      return { threadId: THREAD, runId: `run-${sent.length}`, link: LINK, status: "queued" };
    },
    t3_thread_wait: ({ runId }) => ({ threadId: THREAD, runId, status: "running", timedOut: true }),
  };
  const server = http.createServer(async (request, response) => {
    let text = "";
    for await (const part of request) text += part;
    const body = text ? JSON.parse(text) : {};
    const answer = (status, value) => {
      response.writeHead(status, { "content-type": "application/json", "mcp-session-id": "s1" });
      response.end(value === undefined ? "" : JSON.stringify(value));
    };
    if (state.down) return answer(503, { error: "down" });
    if (body.method === "notifications/initialized") return answer(202);
    const result =
      body.method === "initialize"
        ? {
            protocolVersion: "2025-06-18",
            capabilities: { tools: {} },
            serverInfo: { name: "T3 Code", version: "0" },
          }
        : { structuredContent: results[body.params.name](body.params.arguments), isError: false };
    answer(200, { jsonrpc: "2.0", id: body.id, result });
  });
  return { server, sent, state };
}

await journey("crash-screen", async ({ page, step, proof, cleanup, api }) => {
  const t3 = fakeT3();
  const connect = (url) => api.put("/options/t3codeUrl", { value: url });
  const fix = page.getByRole("button", { name: "Fix in T3 Code" });
  const copy = page.getByRole("button", { name: "Copy details" });

  await step("setup: connect a local T3 Code, and break the reply Storage reads", async () => {
    await new Promise((resolve) => t3.server.listen(0, "127.0.0.1", resolve));
    cleanup(() => t3.server.close());
    await connect(`http://127.0.0.1:${t3.server.address().port}`);
    cleanup(() => connect(""));
    await api.put("/options/t3codeToken", { value: "journey" });
    await api.put("/options/t3codeOrchestratorThread", { value: THREAD });
    expect((await api.get("/t3code")).ready).toBe(true);
    await page.route("**/api/v1/storage/files*", (route) =>
      route.fulfill({ json: { success: true, data: [null] } }),
    );
  });

  await step("a crashed page keeps the sidebar and hides the technical details", async () => {
    await page.goto("/storage?token=t0ps3cret");
    await expect(page.getByText("Something went wrong", { exact: true })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Go home" })).toBeVisible();
    await expect(fix).toBeVisible();
    await expect(copy).toBeHidden();
    await proof("page");
    await page.getByText("Technical details").click();
    await expect(page.getByText("Page: /storage (route /storage)")).toBeVisible();
    await expect(copy).toBeVisible();
    await expect(page.getByText("t0ps3cret")).toHaveCount(0);
    await proof("details");
  });

  await step("when T3 Code does not answer it says so and offers the details", async () => {
    t3.state.down = true;
    await fix.click();
    await expect(page.getByRole("alert")).toContainText("Nothing was sent.");
    await expect(copy).toBeVisible();
    await proof("not-sent");
    t3.state.down = false;
  });

  await step("one click sends the crash with its source files and shows the thread", async () => {
    await fix.click();
    const link = page.getByRole("link", { name: "Open the thread" });
    await expect(link).toHaveAttribute("href", new RegExp(THREAD));
    await expect(page.getByText("Sent to T3 Code. It is working on a fix.")).toBeVisible();
    await proof("sent");
    expect(t3.sent).toHaveLength(1);
    expect(t3.sent[0].message).toContain('route: "/storage"');
    expect(t3.sent[0].message).toMatch(/packages\/shell\/src\/pages\/storage\/[\w/]+\.tsx:\d+:\d+/);
    expect(t3.sent[0].message).not.toContain("t0ps3cret");
  });

  await step("the same crash opens the first thread", async () => {
    await page.reload();
    await fix.click();
    await expect(page.getByText("T3 Code already has this error.")).toBeVisible();
    expect(t3.sent).toHaveLength(1);
  });

  await step("without T3 Code only the details are offered", async () => {
    await connect("");
    await page.reload();
    await expect(copy).toBeVisible();
    await expect(fix).toHaveCount(0);
    await proof("not-connected");
  });

  await step("an app that cannot load reloads once, then shows the full screen", async () => {
    const built = (await page.locator('script[src^="/assets/"]').count()) > 0;
    let loads = 0;
    page.on("request", (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) loads += 1;
    });
    await page.route("**/{assets/App-*.js,src/client/App.tsx*}", (route) => route.abort());
    await page.goto("/tasks");
    await expect(page.getByText("This page could not load")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("navigation", { name: "Primary" })).toHaveCount(0);
    expect(loads).toBe(built ? 2 : 1);
    await proof("full");
    await page.unrouteAll();
    await page.getByRole("link", { name: "Go home" }).click();
    await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
  });
});
