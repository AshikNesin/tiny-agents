/**
 * @vitest-environment jsdom
 *
 * The owner's own plugins: Settings shows what waits for approval, and an
 * approved page half joins the shell's slots.
 */
import React from "react";
import { render as renderBare, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Star } from "lucide-react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { OwnerPluginsSettings } from "@/components/OwnerPluginsSettings";
import { loadOwnerWebPlugins } from "@/lib/owner-web-plugins";
import { Nav } from "@/lib/web-slots";
import { addOwnerWebPlugins, webGifts } from "@/plugins";
import type { OwnerPlugin, OwnerPlugins } from "../../apps/web/src/shared/api/owner-plugins";
import { fakeApi } from "./fakes/api";
import { AppQueryProvider } from "./query-provider";

const render = (ui: React.ReactElement) => renderBare(ui, { wrapper: AppQueryProvider });

const HASH = "a".repeat(64);

const hello: OwnerPlugin = {
  id: "hello",
  status: "waiting",
  hash: HASH,
  runningHash: null,
  error: null,
  server: true,
  page: false,
  files: [{ path: "plugin.ts", text: "export default { fetch() {} };" }],
};

const listOf = (...plugins: OwnerPlugin[]): OwnerPlugins => ({ folder: "/data/plugins", plugins });

let api: ReturnType<typeof fakeApi>;

beforeEach(() => {
  api = fakeApi();
});

describe("OwnerPluginsSettings", () => {
  it("says where plugins go when there are none", async () => {
    api.get("/owner-plugins", () => listOf());
    render(<OwnerPluginsSettings />);
    expect(await screen.findByText(/No plugins yet/)).toBeTruthy();
    expect(screen.getByText("/data/plugins")).toBeTruthy();
  });

  it("shows a waiting plugin's source and runs it once the owner approves that hash", async () => {
    api.get("/owner-plugins", () => listOf(hello));
    const approved = vi.fn((_body: unknown) =>
      listOf({ ...hello, status: "running", runningHash: HASH }),
    );
    api.post("/owner-plugins/hello/approve", ({ body }) => approved(body));
    render(<OwnerPluginsSettings />);

    expect(await screen.findByText("Waiting for you")).toBeTruthy();
    expect(screen.getByText("export default { fetch() {} };")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Switch off" })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Approve and run" }));

    expect(await screen.findByText("Running")).toBeTruthy();
    expect(approved).toHaveBeenCalledWith({ hash: HASH });
    expect(screen.getByRole("button", { name: "Switch off" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve and run" })).toBeNull();
  });

  it("shows why a plugin failed", async () => {
    api.get("/owner-plugins", () =>
      listOf({ ...hello, status: "failed", runningHash: HASH, error: "It has no fetch." }),
    );
    render(<OwnerPluginsSettings />);
    expect(await screen.findByText("Failed to load")).toBeTruthy();
    expect(screen.getByText("It has no fetch.")).toBeTruthy();
  });
});

describe("an owner plugin's page half", () => {
  const reading = defineWebPlugin({
    id: "reading",
    give: [Nav.give({ group: "library", label: "Reading", icon: Star, to: "/reading" })],
  });

  it("is imported from the server by id and hash, with the door in place first", async () => {
    const seen: string[] = [];
    const loaded = await loadOwnerWebPlugins(
      async () => [{ id: "reading", hash: HASH }],
      async (url) => {
        seen.push(url);
        const door = (globalThis as { __tinyAgents?: Record<string, unknown> }).__tinyAgents!;
        expect((door.react as typeof React).useState).toBe(React.useState);
        expect(Object.keys(door["@tiny-agents/app"] as object)).toContain("defineWebPlugin");
        return { default: reading };
      },
    );
    expect(seen).toEqual([`/api/v1/owner-plugins/reading/page.js?v=${HASH}`]);
    expect(loaded).toEqual([reading]);
  });

  it("skips a page that fails to load or names another id, and loads the rest", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const loaded = await loadOwnerWebPlugins(
      async () => [
        { id: "broken", hash: HASH },
        { id: "other", hash: HASH },
        { id: "reading", hash: HASH },
      ],
      async (url) => {
        if (url.includes("/broken/")) throw new Error("syntax error");
        return { default: reading };
      },
    );
    expect(loaded).toEqual([reading]);
    expect(quiet).toHaveBeenCalledTimes(2);
    quiet.mockRestore();
  });

  it("loads nothing when the list cannot be read, as for a guest", async () => {
    const loaded = await loadOwnerWebPlugins(
      async () => {
        throw new Error("403");
      },
      async () => ({ default: reading }),
    );
    expect(loaded).toEqual([]);
  });

  it("joins the built-in plugins' gifts, and a second one with the same id is refused", () => {
    expect(addOwnerWebPlugins([reading])).toEqual([]);
    expect(webGifts(Nav).map((item) => item.label)).toContain("Reading");
    expect(addOwnerWebPlugins([reading, defineWebPlugin({ id: "skills" })])).toEqual([
      "reading",
      "skills",
    ]);
  });
});
