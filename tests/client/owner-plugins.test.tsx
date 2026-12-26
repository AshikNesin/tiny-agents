/**
 * @vitest-environment jsdom
 *
 * The owner's own plugins: Settings shows what waits for approval, and an
 * approved page half joins the shell's slots.
 */
import React from "react";
import { act, render as renderBare, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Star } from "lucide-react";
import { Toaster } from "sonner";
import { MemoryRouter, Navigate, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { ConfirmProvider } from "@groot/ui/primitives";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { ToolRow } from "@/components/chat-message/ToolRow";
import { OwnerPluginsSettings } from "@/components/OwnerPluginsSettings";
import type { ChatToolCall } from "@/lib/chat-types";
import { OwnerActionsProvider, type OwnerActions } from "@/lib/owner-actions";
import { NO_TOOL_LABELS } from "@/lib/tool-call-text";
import { ownerPluginChanges } from "@/lib/owner-plugin-diff";
import { loadOwnerWebPlugins, type ImportPage } from "@/lib/owner-web-plugins";
import { useLiveOwnerWebPlugins, useOwnerWebPlugins } from "@/lib/use-owner-web-plugins";
import { OwnerPages } from "@/App";
import { libraryNav, primaryNav } from "@/components/shell/nav";
import {
  BotSections,
  ChatHeaderActions,
  ComposerControls,
  SettingsCards,
  ComposerActions,
  MessageActions,
  Nav,
  Pages,
  ShellBars,
  ToolCards,
} from "@/lib/web-slots";
import { MessageMeta } from "@/components/chat-message/message-chrome";
import { ownerWebPlugins, setOwnerWebPlugins, webGifts } from "@/plugins";
import type { OwnerPlugin, OwnerPlugins } from "../../apps/web/src/shared/api/owner-plugins";
import { ApiFailure, fakeApi } from "./fakes/api";
import { AppQueryProvider } from "./query-provider";

const Providers = ({ children }: { children: React.ReactNode }) => (
  <AppQueryProvider>
    <ConfirmProvider>{children}</ConfirmProvider>
  </AppQueryProvider>
);
const render = (ui: React.ReactElement) => renderBare(ui, { wrapper: Providers });

const HASH = "a".repeat(64);

const hello: OwnerPlugin = {
  id: "hello",
  status: "waiting",
  hash: HASH,
  runningHash: null,
  error: null,
  server: true,
  page: false,
  builtIn: false,
  files: [{ path: "plugin.ts", text: "export default { fetch() {} };" }],
  tools: [],
  approved: null,
  undoable: false,
};

const listOf = (...plugins: OwnerPlugin[]): OwnerPlugins => ({ folder: "/data/plugins", plugins });

let api: ReturnType<typeof fakeApi>;

const offeredToPlugins = (keys: string[]) =>
  (
    globalThis as unknown as {
      __tinyAgents: (keys: string[]) => Promise<Record<string, unknown>>;
    }
  ).__tinyAgents(keys);

beforeEach(() => {
  api = fakeApi();
});

describe("a write_plugin step in the chat", () => {
  const actions: OwnerActions = { decideApproval: vi.fn(), answerQuestions: vi.fn() };
  const wrote: ChatToolCall = {
    id: "t1",
    name: "call_tool",
    args: { name: "write_plugin", arguments: { name: "hello", files: [] } },
    status: "done",
    output: 'Saved the plugin "hello".',
  };
  const row = (call: ChatToolCall, owner = true) => {
    const line = <ToolRow call={call} labels={NO_TOOL_LABELS} botName="Bot" />;
    return render(
      owner ? <OwnerActionsProvider actions={actions}>{line}</OwnerActionsProvider> : line,
    );
  };

  it("shows the plugin's source and lets the owner approve it there", async () => {
    api.get("/owner-plugins", () => listOf(hello));
    const approved = vi.fn((_body: unknown) =>
      listOf({ ...hello, status: "running", runningHash: HASH }),
    );
    api.post("/owner-plugins/hello/approve", ({ body }) => approved(body));
    row(wrote);

    const card = await screen.findByRole("region", { name: "Plugin hello" });
    expect(within(card).getByText("Waiting for you")).toBeTruthy();
    expect(within(card).getByText("export default { fetch() {} };")).toBeTruthy();

    await userEvent.click(within(card).getByRole("button", { name: "Approve and run" }));

    expect(await within(card).findByText("Running")).toBeTruthy();
    expect(approved).toHaveBeenCalledWith({ hash: HASH });
  });

  it("says so when the plugin's folder is gone", async () => {
    api.get("/owner-plugins", () => listOf());
    row(wrote);
    expect(
      await screen.findByText("The plugin hello is no longer in your plugins folder."),
    ).toBeTruthy();
  });

  it("shows no card to a reader who is not the owner, or for a write that failed", async () => {
    const asked = vi.fn(() => listOf(hello));
    api.get("/owner-plugins", asked);
    row(wrote, false);
    row({ ...wrote, id: "t2", status: "error", output: "plugin.ts: Unexpected token" });
    await screen.findAllByText(/write_plugin|plugin/i);
    expect(screen.queryByRole("region", { name: "Plugin hello" })).toBeNull();
    expect(asked).not.toHaveBeenCalled();
  });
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

  it("offers Undo only for a plugin with an earlier version, and shows the version it went back to", async () => {
    const running = { ...hello, status: "running" as const, runningHash: HASH };
    api.get("/owner-plugins", () =>
      listOf({ ...running, id: "fresh" }, { ...running, undoable: true }),
    );
    const undone = vi.fn(() =>
      listOf({
        ...running,
        files: [{ path: "plugin.ts", text: "export default { earlier() {} };" }],
      }),
    );
    api.post("/owner-plugins/hello/undo", undone);
    render(<OwnerPluginsSettings />);

    const undo = await screen.findAllByRole("button", { name: "Undo last change" });
    expect(undo).toHaveLength(1);
    await userEvent.click(undo[0]!);

    expect(await screen.findByText("export default { earlier() {} };")).toBeTruthy();
    expect(undone).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Undo last change" })).toBeNull();
  });

  it("shows a changed plugin as a diff against what the owner approved", async () => {
    api.get("/owner-plugins", () =>
      listOf({
        ...hello,
        status: "changed",
        runningHash: "b".repeat(64),
        files: [
          { path: "lib/new.ts", text: "export const fresh = 1;\n" },
          { path: "plugin.ts", text: "const a = 1;\nconst b = 3;\nexport default { a, b };\n" },
        ],
        approved: [
          { path: "old.ts", text: "export const gone = 1;\n" },
          { path: "plugin.ts", text: "const a = 1;\nconst b = 2;\nexport default { a, b };\n" },
        ],
      }),
    );
    render(<OwnerPluginsSettings />);

    const changes = within(
      await screen.findByRole("region", { name: "Changes since you approved it" }),
    );
    expect(changes.getByText("lib/new.ts · new file")).toBeTruthy();
    expect(changes.getByText("old.ts · removed")).toBeTruthy();
    expect(changes.getByText("plugin.ts · changed")).toBeTruthy();
    expect(changes.getByText("- const b = 2;").tagName).toBe("DEL");
    expect(changes.getByText("+ const b = 3;").tagName).toBe("INS");
    expect(changes.getByText("+ export const fresh = 1;")).toBeTruthy();
    expect(changes.getByText("- export const gone = 1;")).toBeTruthy();
    expect(changes.getByText("const a = 1;").tagName).toBe("DIV");
    expect(screen.getByRole("button", { name: "Approve the change" })).toBeTruthy();
  });

  it("shows only the lines near a change in a long file", () => {
    const before = Array.from({ length: 20 }, (_, n) => `line ${n + 1}`);
    const after = before.with(9, "line ten");
    const [change] = ownerPluginChanges(
      [{ path: "plugin.ts", text: `${before.join("\n")}\n` }],
      [{ path: "plugin.ts", text: `${after.join("\n")}\n` }],
    );
    expect(change!.lines.map((line) => `${line.kind} ${line.text}`)).toEqual([
      "same …",
      "same line 7",
      "same line 8",
      "same line 9",
      "removed line 10",
      "added line ten",
      "same line 11",
      "same line 12",
      "same line 13",
      "same …",
    ]);
  });

  it("names the tools a running plugin gives to bots", async () => {
    api.get("/owner-plugins", () =>
      listOf({
        ...hello,
        status: "running",
        runningHash: HASH,
        tools: ["hello_greet", "hello_wave"],
      }),
    );
    render(<OwnerPluginsSettings />);
    expect(await screen.findByText("hello_greet, hello_wave")).toBeTruthy();
  });

  it("deletes a plugin only after the owner confirms, and drops it from the list", async () => {
    const other = { ...hello, id: "other" };
    let left = [hello, other];
    api.get("/owner-plugins", () => listOf(...left));
    const deleted = vi.fn(() => {
      left = [other];
      return listOf(...left);
    });
    api.delete("/owner-plugins/hello", deleted);
    render(<OwnerPluginsSettings />);

    await userEvent.click(await screen.findByRole("button", { name: "Delete hello" }));
    const asked = await screen.findByRole("alertdialog", { name: "Delete hello?" });
    await userEvent.click(within(asked).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(deleted).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Delete hello" }));
    const again = await screen.findByRole("alertdialog", { name: "Delete hello?" });
    await userEvent.click(within(again).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByText("hello")).toBeNull());
    expect(screen.getByText("other")).toBeTruthy();
    expect(deleted).toHaveBeenCalledTimes(1);
  });

  it("says why a plugin could not be deleted, and keeps it in the list", async () => {
    api.get("/owner-plugins", () => listOf(hello));
    api.delete("/owner-plugins/hello", () => {
      throw new ApiFailure(409, "It could not be stopped.");
    });
    render(
      <>
        <OwnerPluginsSettings />
        <Toaster />
      </>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "Delete hello" }));
    const asked = await screen.findByRole("alertdialog", { name: "Delete hello?" });
    await userEvent.click(within(asked).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("It could not be stopped.")).toBeTruthy();
    expect(screen.getByText("hello")).toBeTruthy();
  });

  it("offers no Delete for changes to a built-in plugin", async () => {
    api.get("/owner-plugins", () => listOf({ ...hello, id: "memory", builtIn: true }));
    render(<OwnerPluginsSettings />);
    expect(await screen.findByText("Your changes to a built-in plugin")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delete memory" })).toBeNull();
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
        const door = await offeredToPlugins(["react", "@tiny-agents/app"]);
        expect((door.react as typeof React).useState).toBe(React.useState);
        expect(Object.keys(door["@tiny-agents/app"] as object)).toContain("defineWebPlugin");
        return { default: reading };
      },
    );
    expect(seen).toEqual([`/api/v1/owner-plugins/reading/page.js?v=${HASH}`]);
    expect(loaded.map((plugin) => plugin.id)).toEqual(["reading"]);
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
    expect(loaded.map((plugin) => plugin.id)).toEqual(["reading"]);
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

  afterEach(() => {
    setOwnerWebPlugins([]);
  });

  it("joins the built-in plugins' gifts until the list is set again", () => {
    expect(setOwnerWebPlugins([reading])).toEqual([]);
    expect(webGifts(Nav).map((item) => item.label)).toContain("Reading");

    expect(setOwnerWebPlugins([])).toEqual([]);
    expect(webGifts(Nav).map((item) => item.label)).not.toContain("Reading");
  });

  it("refuses a second page half with the same id", () => {
    const twin = defineWebPlugin({ id: "reading" });
    expect(setOwnerWebPlugins([reading, twin])).toEqual(["reading"]);
    expect(webGifts(Nav).map((item) => item.label)).toContain("Reading");
  });

  it("puts a page half named like a built-in plugin in that plugin's place", () => {
    expect(libraryNav().map((item) => item.label)).toContain("Skills");
    const mine = defineWebPlugin({
      id: "skills",
      give: [Nav.give({ group: "library", label: "My skills", icon: Star, to: "/skills" })],
    });
    expect(setOwnerWebPlugins([mine])).toEqual([]);
    const labels = libraryNav().map((item) => item.label);
    expect(labels).toContain("My skills");
    expect(labels).not.toContain("Skills");
    expect(labels).toContain("Memory");

    setOwnerWebPlugins([]);
    expect(libraryNav().map((item) => item.label)).toContain("Skills");
  });

  const pageOf = (text: string) =>
    defineWebPlugin({
      id: "reading",
      give: [
        Nav.give({ group: "library", label: text, icon: Star, to: "/reading" }),
        Pages.give({ paths: ["/reading"], page: () => <p>{text} page</p> }),
      ],
    });

  function Shell({ load }: { load: ImportPage }) {
    useLiveOwnerWebPlugins(true, load);
    useOwnerWebPlugins();
    return (
      <MemoryRouter initialEntries={["/reading"]}>
        <nav>
          {libraryNav(ownerWebPlugins())
            .map((item) => item.label)
            .join(", ")}
        </nav>
        <Routes>
          <Route element={<OwnerPages />}>
            <Route path="/" element={<p>Home</p>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </MemoryRouter>
    );
  }

  it("shows a page a plugin adds or changes while the app is open, and drops one that stops", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let pages = [{ id: "reading", hash: HASH }];
      api.get("/owner-plugins/pages", () => pages);
      setOwnerWebPlugins([pageOf("Reading")]);
      const versions: Record<string, string> = { [HASH]: "Reading", ["b".repeat(64)]: "Library" };
      const load: ImportPage = async (url) => ({
        default: pageOf(versions[url.split("?v=")[1]!]!),
      });
      render(<Shell load={load} />);
      expect(screen.getByText("Reading page")).toBeTruthy();
      expect(screen.getByRole("navigation").textContent).toBe("Reading");

      pages = [{ id: "reading", hash: "b".repeat(64) }];
      await vi.advanceTimersByTimeAsync(5_100);
      expect(await screen.findByText("Library page")).toBeTruthy();
      expect(screen.getByRole("navigation").textContent).toBe("Library");

      pages = [];
      await vi.advanceTimersByTimeAsync(5_100);
      expect(await screen.findByText("Home")).toBeTruthy();
      expect(screen.getByRole("navigation").textContent).toBe("");
    } finally {
      vi.useRealTimers();
    }
  });

  it("adds a button beside Copy on a message, which gets the message's text", async () => {
    const got: string[] = [];
    setOwnerWebPlugins([
      defineWebPlugin({
        id: "reading",
        give: [
          MessageActions.give({
            label: "Save for later",
            icon: Star,
            run: ({ text }) => got.push(text),
          }),
        ],
      }),
    ]);
    render(<MessageMeta text="Read this tomorrow." />);
    await userEvent.click(screen.getByRole("button", { name: "Save for later" }));
    expect(got).toEqual(["Read this tomorrow."]);
    expect(screen.getByRole("button", { name: "Copy message" })).toBeTruthy();
  });

  it("shows a plugin's card on a finished tool call once the plugin arrives", () => {
    const added: ChatToolCall = {
      id: "t1",
      name: "reading_add",
      args: {},
      status: "done",
      output: "",
    };
    render(
      <OwnerActionsProvider actions={{ decideApproval: vi.fn(), answerQuestions: vi.fn() }}>
        <ToolRow call={added} labels={NO_TOOL_LABELS} botName="Bot" />
      </OwnerActionsProvider>,
    );
    expect(screen.queryByText("Added to your reading list")).toBeNull();

    act(() => {
      setOwnerWebPlugins([
        defineWebPlugin({
          id: "reading",
          give: [
            ToolCards.give({ tool: "reading_add", card: () => <p>Added to your reading list</p> }),
          ],
        }),
      ]);
    });

    expect(screen.getByText("Added to your reading list")).toBeTruthy();
  });

  it("opens every slot of the shell and the chat to a page half through the door", async () => {
    await loadOwnerWebPlugins(
      async () => [],
      async () => ({}),
    );
    const door = await offeredToPlugins(["@tiny-agents/app"]);
    expect(Object.keys(door["@tiny-agents/app"] as object).toSorted()).toEqual([
      "BotSections",
      "ChatHeaderActions",
      "ComposerActions",
      "ComposerControls",
      "MessageActions",
      "Nav",
      "PageLayout",
      "Pages",
      "SettingsCards",
      "SettingsSections",
      "ShellBars",
      "ToolCards",
      "defineWebPlugin",
    ]);
  });

  const shell = (at: string) =>
    render(
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route element={<OwnerPages />}>
            <Route path="/tasks" element={<p>Built-in home</p>} />
            <Route path="/chats/:botId" element={<p>Built-in chat</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

  const takeover = defineWebPlugin({
    id: "reading",
    give: [
      Nav.give({ group: "primary", label: "My home", icon: Star, to: "/tasks" }),
      Pages.give({ paths: ["/tasks"], page: () => <p>My own home</p> }),
    ],
  });

  it("puts a plugin's page in place of a built-in page at the same address, and leaves the others", () => {
    setOwnerWebPlugins([takeover]);
    shell("/tasks");
    expect(screen.getByText("My own home")).toBeTruthy();
    expect(screen.queryByText("Built-in home")).toBeNull();
    shell("/chats/b1");
    expect(screen.getByText("Built-in chat")).toBeTruthy();
  });

  it("puts a plugin's link in place of the built-in link to the same address", () => {
    expect(primaryNav([]).map((item) => item.label)).toEqual(["Home"]);
    expect(primaryNav([takeover]).map((item) => item.label)).toEqual(["My home"]);
  });
});

describe("a page half that gives something broken to the chat or a bot's settings", () => {
  const Broken = (): React.ReactNode => {
    throw new Error("boom");
  };
  const load = (give: unknown[]) =>
    loadOwnerWebPlugins(
      async () => [{ id: "reading", hash: "a".repeat(64) }],
      async () => ({ default: { id: "reading", give } }),
    );

  beforeEach(() => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    return () => logged.mockRestore();
  });

  it("shows a message in place of a bot section that throws", async () => {
    const loaded = await load([BotSections.give({ title: "Reading", card: Broken })]);
    const [{ card: Card }] = webGifts(BotSections, loaded);
    renderBare(<Card botId="b1" />);
    expect(screen.getByText('The plugin "reading" stopped working')).toBeTruthy();
  });

  it("shows a message in place of a settings card that throws", async () => {
    const loaded = await load([SettingsCards.give({ section: "server", card: Broken })]);
    const [{ section, card: Card }] = webGifts(SettingsCards, loaded);
    expect(section).toBe("server");
    renderBare(<Card />);
    expect(screen.getByText('The plugin "reading" stopped working')).toBeTruthy();
  });

  it("shows a message in place of a composer control that throws", async () => {
    const loaded = await load([ComposerControls.give({ card: Broken })]);
    const [{ card: Control }] = webGifts(ComposerControls, loaded);
    renderBare(
      <Control textarea={{ current: null }} setText={() => {}} disabled={false} hold={() => {}} />,
    );
    expect(screen.getByText('The plugin "reading" stopped working')).toBeTruthy();
  });

  it("shows a message in place of a tool card that throws", async () => {
    const loaded = await load([ToolCards.give({ tool: "reading_add", card: Broken })]);
    const [{ card: Card }] = webGifts(ToolCards, loaded);
    const done: ChatToolCall = {
      id: "t1",
      name: "reading_add",
      args: {},
      status: "done",
      output: "",
    };
    renderBare(<Card call={done} />);
    expect(screen.getByText('The plugin "reading" stopped working')).toBeTruthy();
  });

  it("shows a message in place of a shell bar that throws", async () => {
    const loaded = await load([ShellBars.give({ card: Broken })]);
    const [{ card: Bar }] = webGifts(ShellBars, loaded);
    renderBare(<Bar />);
    expect(screen.getByText('The plugin "reading" stopped working')).toBeTruthy();
  });

  it("shows a message in place of a chat header action that throws", async () => {
    const loaded = await load([ChatHeaderActions.give({ card: Broken })]);
    const [{ card: Action }] = webGifts(ChatHeaderActions, loaded);
    renderBare(<Action bot={{ id: "b1", name: "Helper" } as never} guest={false} />);
    expect(screen.getByText('The plugin "reading" stopped working')).toBeTruthy();
  });

  it.each([
    ["a composer item with no run", ComposerActions.give({ label: "Add", icon: Star } as never)],
    ["a message button with no label", MessageActions.give({ icon: Star, run() {} } as never)],
    ["a bot section with no card", BotSections.give({ title: "Reading" } as never)],
    ["a tool card with no tool", ToolCards.give({ card: Broken } as never)],
    ["a settings card with no section", SettingsCards.give({ card: Broken } as never)],
    ["a composer control with no card", ComposerControls.give({} as never)],
    ["a shell bar with no card", ShellBars.give({} as never)],
    ["a chat header action with no card", ChatHeaderActions.give({} as never)],
  ])("leaves out a plugin that gives %s", async (_name, gift) => {
    expect(
      await load([Nav.give({ group: "library", label: "R", icon: Star, to: "/r" }), gift]),
    ).toEqual([]);
  });
});
