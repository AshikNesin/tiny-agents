import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { api, createTestApp } from "../helpers";
import { endAllSse } from "../../../apps/web/src/server/api/streams/streams.sse";
import {
  authToken,
  closeAppRuntime,
  openAppRuntime,
  resetAppTables,
  TEST_MODEL,
} from "../fixtures";

const token = await authToken("streams-test@example.com");
const app = createTestApp();

interface Frame {
  stream: number;
  event?: { type: string; message?: string };
  refused?: number;
}

async function readStreams(paths: string[], done: (frames: Frame[]) => boolean) {
  const query = new URLSearchParams(paths.map((path) => ["path", path]));
  const response = await app.request(`/api/v1/streams?${query}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const frames: Frame[] = [];
  if (!response.body) return { status: response.status, frames };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  const deadline = Date.now() + 5_000;
  try {
    while (!done(frames) && Date.now() < deadline) {
      const { value, done: ended } = await reader.read();
      if (ended) break;
      text += decoder.decode(value, { stream: true });
      let boundary: number;
      while ((boundary = text.indexOf("\n\n")) !== -1) {
        frames.push(JSON.parse(text.slice(0, boundary).replace(/^data: /, "")) as Frame);
        text = text.slice(boundary + 2);
      }
    }
  } finally {
    await reader.cancel();
  }
  return { status: response.status, contentType: response.headers.get("content-type"), frames };
}

describe("one connection for every stream a tab follows", () => {
  beforeEach(async () => {
    await openAppRuntime();
    await resetAppTables();
  });

  afterEach(async () => {
    endAllSse();
    await resetAppTables();
    await closeAppRuntime();
  });

  it("carries each stream's events tagged with its place in the list", async () => {
    const created = await api<{ id: string }>(app, "/api/v1/bots", {
      method: "POST",
      token,
      json: { name: "Streamed", description: "", systemPrompt: "", modelId: TEST_MODEL },
    });
    const botStream = `/api/v1/bots/${created.body.data!.id}/stream`;

    const { status, contentType, frames } = await readStreams(
      ["/api/v1/events", botStream],
      (seen) =>
        seen.some((f) => f.stream === 0 && f.event?.type === "activity") &&
        seen.some((f) => f.stream === 1 && f.event?.type === "snapshot"),
    );

    expect(status).toBe(200);
    expect(contentType).toContain("text/event-stream");
    expect(frames).toContainEqual(
      expect.objectContaining({ stream: 0, event: expect.objectContaining({ type: "activity" }) }),
    );
    expect(frames).toContainEqual(
      expect.objectContaining({ stream: 1, event: expect.objectContaining({ type: "snapshot" }) }),
    );
  });

  it("names a refused stream's status in its place, not an event, and keeps the others open", async () => {
    const { frames } = await readStreams(
      ["/api/v1/bots/nosuchbot/stream", "/api/v1/events"],
      (seen) => seen.some((f) => f.stream === 0) && seen.some((f) => f.stream === 1),
    );

    expect(frames.filter((f) => f.stream === 0)).toEqual([{ stream: 0, refused: 404 }]);
    expect(frames).toContainEqual(
      expect.objectContaining({ stream: 1, event: expect.objectContaining({ type: "activity" }) }),
    );
  });

  it("follows only the app's own API, and never itself", async () => {
    const outside = await readStreams(["/health"], () => true);
    const itself = await readStreams(["/api/v1/streams?path=/api/v1/events"], () => true);

    expect(outside.status).toBe(400);
    expect(itself.status).toBe(400);
  });

  it("asks for a session like any other route", async () => {
    const response = await app.request("/api/v1/streams?path=/api/v1/events");

    expect(response.status).toBe(401);
  });
});
