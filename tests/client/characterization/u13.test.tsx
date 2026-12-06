import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { HarnessInfo } from "@/lib/code/api";
import { useCodeStore } from "@/store/code";
import { codeStreams } from "../../../apps/web/src/shared/api/code";
import { ApiFailure, fakeApi } from "../fakes/api";
import { streamAt } from "../fakes/sse";

vi.mock("@/lib/sse", async () => (await import("../fakes/sse")).sseModule);

const harness = (id: string): HarnessInfo => ({
  id,
  kind: id,
  label: id,
  status: { state: "connected" },
  capabilities: {} as HarnessInfo["capabilities"],
  commands: [],
  ssh: { host: null, user: null, port: null, keyFile: null },
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
let api: ReturnType<typeof fakeApi>;
const statusRequests = () => api.sent("GET", "/code/status");
let connected = 0;
const connect = () => {
  connected += 1;
  useCodeStore.getState().connect();
};

beforeEach(() => {
  api = fakeApi();
  useCodeStore.setState({ harnesses: null, statuses: {}, threads: null });
});
afterEach(() => {
  for (; connected > 0; connected--) useCodeStore.getState().disconnect();
});

describe("U13: the client's harness list", () => {
  it("stays [] after one failed /code/status, while the shell stays mounted", async () => {
    api.get("/code/status", () => {
      throw new ApiFailure(502, "Bad gateway");
    });

    connect();
    await vi.waitFor(() => expect(useCodeStore.getState().harnesses).toEqual([]));
    expect(streamAt(codeStreams.events).isOpen).toBe(false);

    connect();
    connect();
    await flush();
    expect(statusRequests()).toHaveLength(1);
    expect(useCodeStore.getState().harnesses).toEqual([]);

    api.get("/code/status", () => ({ harnesses: [harness("shelley")] }));
    for (; connected > 0; connected--) useCodeStore.getState().disconnect();
    connect();
    await vi.waitFor(() =>
      expect(useCodeStore.getState().harnesses?.map((h) => h.id)).toEqual(["shelley"]),
    );
    expect(statusRequests()).toHaveLength(2);
  });

  it("keeps the boot-time list when the live stream reports a harness added later", async () => {
    api.get("/code/status", () => ({ harnesses: [harness("shelley")] }));
    connect();
    await vi.waitFor(() => expect(streamAt(codeStreams.events).isOpen).toBe(true));

    streamAt(codeStreams.events).send({
      type: "status",
      instances: { shelley: { state: "connected" }, "claude-code": { state: "connected" } },
    });
    expect(Object.keys(useCodeStore.getState().statuses)).toEqual(["shelley", "claude-code"]);
    expect(useCodeStore.getState().harnesses?.map((h) => h.id)).toEqual(["shelley"]);
    expect(statusRequests()).toHaveLength(1);
  });
});
