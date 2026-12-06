import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vite-plus/test";
import { useLiveChanges } from "@/lib/code/use-live-changes";
import { codeStreams } from "../../../apps/web/src/shared/api/code";
import { streamAt } from "../fakes/sse";

vi.mock("@/lib/sse", async () => (await import("../fakes/sse")).sseModule);

const changesOf = () => streamAt(codeStreams.threadChanges, { id: "t1" });

describe("useLiveChanges", () => {
  it("follows pushed versions and falls back when it cannot watch", () => {
    const { result } = renderHook(() => useLiveChanges("t1", true));
    expect(result.current).toBeNull();

    changesOf().send({ type: "changes", version: 0 }, { type: "changes", version: 3 });
    expect(result.current).toBe(3);

    changesOf().send({ type: "unavailable", message: "Cannot reach the sandbox" });
    expect(result.current).toBeNull();

    changesOf().send({ type: "changes", version: 4 });
    changesOf().drop();
    expect(result.current).toBeNull();

    changesOf().send({ type: "changes", version: 5 });
    changesOf().refuse(404);
    expect(result.current).toBeNull();
  });

  it("opens no stream while the panel is closed, and closes it when the panel closes", () => {
    const { rerender } = renderHook(({ open }) => useLiveChanges("t1", open), {
      initialProps: { open: false },
    });
    expect(changesOf().isOpen).toBe(false);
    rerender({ open: true });
    expect(changesOf().isOpen).toBe(true);
    rerender({ open: false });
    expect(changesOf().isOpen).toBe(false);
  });
});
