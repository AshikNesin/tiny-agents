/**
 * @vitest-environment jsdom
 */
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { useCapabilities } from "@/queries/capabilities";
import type { CapabilityInfo, CapabilityList } from "../../../apps/web/src/shared/api/bots";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

const capability: CapabilityInfo = {
  id: "tasks",
  kind: "toolkit",
  name: "Tasks",
  description: "",
  tools: [],
};

let api: ReturnType<typeof fakeApi>;

beforeEach(() => {
  api = fakeApi();
});

describe("useCapabilities", () => {
  it("returns the array, not the { capabilities } wrapper", async () => {
    api.get("/capabilities", (): CapabilityList => ({ capabilities: [capability] }));
    const { result } = renderHook(() => useCapabilities("failed"), { wrapper: AppQueryProvider });
    await waitFor(() =>
      expect(result.current).toMatchObject({ status: "ready", data: [capability] }),
    );
  });

  it("survives an empty response", async () => {
    api.get("/capabilities", () => ({}));
    const { result } = renderHook(() => useCapabilities("failed"), { wrapper: AppQueryProvider });
    await waitFor(() => expect(result.current).toMatchObject({ status: "ready", data: [] }));
  });
});
