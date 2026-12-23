import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { render as renderPlain, screen, waitFor, within } from "@testing-library/react";
import { AppQueryProvider } from "../query-provider";
import userEvent from "@testing-library/user-event";
import React from "react";
import { MemoryRouter } from "react-router-dom";
import { BotDialog } from "@/components/BotDialog";
import { BotSections } from "@/lib/web-slots";
import { setOwnerWebPlugins } from "@/plugins";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import type { Bot } from "../../../apps/web/src/shared/api/bots";
import type { Connection } from "../../../apps/web/src/core-plugins/connections/contract";
import type { GuestList } from "../../../apps/web/src/shared/api/people";
import type { Skill } from "../../../apps/web/src/core-plugins/skills/contract";
import { ApiFailure, fakeApi } from "../fakes/api";
import type { CatalogModel } from "../../../apps/web/src/shared/api/models";
import type { BotListEntry } from "../../../apps/web/src/shared/api/bots";
import { useBotsStore } from "@/store/bots";

const connection = (fields: Partial<Connection>): Connection =>
  ({ status: "connected", tools: [], botIds: [], ...fields }) as Connection;
const skill = (fields: Partial<Skill>): Skill =>
  ({ description: "", botIds: [], ...fields }) as Skill;

const Wrapper = ({ children }: { children: React.ReactNode }) => (
  <MemoryRouter>
    <AppQueryProvider>{children}</AppQueryProvider>
  </MemoryRouter>
);
const render = (ui: React.ReactElement) => renderPlain(ui, { wrapper: Wrapper });

let api: ReturnType<typeof fakeApi>;

beforeEach(() => {
  api = fakeApi();
  api.get("/skills", (): Skill[] => []);
  api.get("/connections", (): Connection[] => []);
  api.get("/people", (): GuestList => ({ guests: [] }));
  api.get("/tool-permissions", () => ({}));
  api.get("/capabilities", () => ({ capabilities: [] }));
});

const models: CatalogModel[] = [
  {
    id: "test-model",
    name: "Test Model (faux)",
    providerId: "faux",
    providerName: "Faux",
    providerKind: "faux",
    upstreamId: "test-model",
    type: "chat",
    maxOutputTokens: 16_384,
    enabled: true,
    available: true,
    reasoning: true,
    contextWindow: 128000,
    vision: false,
  },
];

const editing = {
  id: "b1",
  name: "Ada",
  description: "",
  systemPrompt: "",
  modelId: "test-model",
  toolPermissions: {},
  skillIds: [],
  connectionIds: [],
  autonomy: "prepare",
  yoloByDefault: true,
  autoReview: true,
  guestIds: [],
} as unknown as Bot;

describe("BotDialog", () => {
  const offerMyChrome = () =>
    api.get("/features", () => ({
      features: {},
      switches: [],
      plugins: [],
      sandboxPlaces: [],
      browserPlaces: [],
      botBrowserPlaces: [
        { id: "own-chrome", label: "My Chrome", note: "Your computer must be on." },
      ],
    }));
  const dialog = (bot: Bot) =>
    render(
      <BotDialog
        open
        onOpenChange={() => {}}
        models={models}
        defaultModelId="test-model"
        bot={bot}
        onSaved={() => {}}
      />,
    );

  it("lets a bot browse in the owner's Chrome", async () => {
    offerMyChrome();
    const saved: unknown[] = [];
    api.patch("/bots/:id", (request) => {
      saved.push(request.body);
      return { ...editing, browserPlace: "own-chrome" };
    });
    dialog(editing);
    await userEvent.click(await screen.findByLabelText("Where it browses"));
    await userEvent.click(await screen.findByRole("option", { name: "My Chrome" }));
    expect(await screen.findByText("Your computer must be on.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(saved).toMatchObject([{ browserPlace: "own-chrome" }]));
  });

  it("keeps a shared bot on the server's browser and says why", async () => {
    offerMyChrome();
    dialog({ ...editing, guestIds: [7] });
    const choice = await screen.findByLabelText("Where it browses");
    expect(choice).toHaveProperty("disabled", true);
    expect(screen.getByText(/guests never act with your logins/)).toBeTruthy();
  });

  it("shows a section a plugin gives, with the bot it is for", async () => {
    setOwnerWebPlugins([
      defineWebPlugin({
        id: "reading",
        give: [
          BotSections.give({
            title: "Reading list",
            card: ({ botId }) => <p>Reading for {botId}</p>,
          }),
        ],
      }),
    ]);
    try {
      dialog(editing);
      const section = await screen.findByRole("region", { name: "Reading list" });
      expect(within(section).getByText(`Reading for ${editing.id}`)).toBeTruthy();
    } finally {
      setOwnerWebPlugins([]);
    }
  });

  it("is one form with the autonomy dial and no tabs, model, reasoning, YOLO or tool permissions", async () => {
    render(
      <BotDialog
        open
        onOpenChange={() => {}}
        models={models}
        defaultModelId="test-model"
        bot={editing}
        onSaved={() => {}}
      />,
    );
    expect(screen.getByText("Works on its own")).toBeTruthy();
    expect(screen.getAllByRole("radio").map((level) => level.textContent)).toEqual([
      "Only when asked",
      "Suggest",
      "Do the safe part",
      "Do it, tell me",
    ]);
    expect(screen.getByLabelText("Instructions")).toBeTruthy();
    expect(screen.getByText("What it can reach")).toBeTruthy();
    expect(screen.getByText("Sharing")).toBeTruthy();
    expect(document.querySelector('[role="tab"], [role="tablist"]')).toBeNull();
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/model|reasoning|yolo|auto-review|search tools/i);
    expect(screen.queryByRole("button", { name: "Test Model (faux)" })).toBeNull();
  });

  it("creates a bot with the catalog's default model and the dial's level", async () => {
    api.post("/bots", (request) => ({ ...editing, ...(request.body as object), id: "b2" }));
    const onSaved = vi.fn();
    render(
      <BotDialog
        open
        onOpenChange={() => {}}
        models={models}
        defaultModelId="test-model"
        bot={null}
        onSaved={onSaved}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("Name"));
    await user.paste(" Scout ");
    await user.click(screen.getByLabelText("Instructions"));
    await user.paste("Watch the repo.");
    await user.click(screen.getByRole("radio", { name: "Do it, tell me" }));
    await user.click(screen.getByRole("button", { name: /create bot/i }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(api.sent("POST", "/bots").map((request) => request.body)).toEqual([
      {
        name: "Scout",
        description: "",
        systemPrompt: "Watch the repo.",
        modelId: "test-model",
        skillIds: [],
        connectionIds: [],
        autonomy: "act",
        browserPlace: null,
        guestIds: [],
      },
    ]);
  });

  it("creates a bot with Enter in the Name field, no reach for the mouse", async () => {
    api.post("/bots", (request) => ({ ...editing, ...(request.body as object), id: "b2" }));
    const onSaved = vi.fn();
    render(
      <BotDialog
        open
        onOpenChange={() => {}}
        models={models}
        defaultModelId="test-model"
        bot={null}
        onSaved={onSaved}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("Name"));
    await user.keyboard("Scout{Enter}");

    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(
      api.sent("POST", "/bots").map((request) => (request.body as { name: string }).name),
    ).toEqual(["Scout"]);
  });

  it("links to Settings when there are no skills or guests to pick, and closes on the way", async () => {
    const onOpenChange = vi.fn();
    render(
      <BotDialog
        open
        onOpenChange={onOpenChange}
        models={models}
        defaultModelId="test-model"
        bot={null}
        onSaved={() => {}}
      />,
    );
    const skills = await screen.findByRole("link", { name: "Create or import one" });
    expect(skills).toHaveAttribute("href", "/skills");
    expect(screen.getByRole("link", { name: "Connect an app" })).toHaveAttribute(
      "href",
      "/connections",
    );
    expect(screen.getByRole("link", { name: "Add a guest" })).toHaveAttribute(
      "href",
      "/settings/people",
    );
    await userEvent.setup().click(skills);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("says why Create is off when there is no model, with the way to add one", async () => {
    const onOpenChange = vi.fn();
    render(
      <BotDialog open onOpenChange={onOpenChange} models={[]} bot={null} onSaved={() => {}} />,
    );
    await userEvent.setup().type(screen.getByLabelText("Name"), "Scout");
    expect(screen.getByRole("button", { name: /create bot/i })).toBeDisabled();
    const link = screen.getByRole("link", { name: "Add a model" });
    expect(link).toHaveAttribute("href", "/settings/models");
  });

  it("leaves tool permissions, YOLO and auto-review as stored when an edit is saved", async () => {
    api.patch("/bots/b1", (request) => ({ ...editing, ...(request.body as object) }));
    const onSaved = vi.fn();
    render(
      <BotDialog
        open
        onOpenChange={() => {}}
        models={models}
        defaultModelId="test-model"
        bot={editing}
        onSaved={onSaved}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    const [body] = api.sent("PATCH", "/bots/b1").map((request) => request.body);
    expect(body).not.toHaveProperty("toolPermissions");
    expect(body).not.toHaveProperty("yoloByDefault");
    expect(body).not.toHaveProperty("autoReview");
    expect(body).toMatchObject({ name: "Ada", modelId: "test-model", autonomy: "prepare" });
  });

  it("deletes an edited bot at once from the footer: no confirm, and the server waits for Undo", async () => {
    const bot = { ...editing, isDefault: false } as Bot;
    const onOpenChange = vi.fn();
    useBotsStore.setState({ bots: [{ id: "b1", name: "Ada" } as BotListEntry] });
    render(
      <BotDialog open onOpenChange={onOpenChange} models={models} bot={bot} onSaved={() => {}} />,
    );
    await userEvent.setup().click(screen.getByRole("button", { name: "Delete bot" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(useBotsStore.getState().bots).toEqual([]);
    expect(api.sent("DELETE", "/bots/b1")).toHaveLength(0);
  });

  it("starts a new bot with every connection and skill marked for every bot", async () => {
    api.get("/connections", () => [
      connection({ id: "c-all", name: "GitHub", allBots: true }),
      connection({ id: "c-some", name: "Linear", allBots: false }),
    ]);
    api.get("/skills", () => [skill({ id: "s-all", name: "Deploy", allBots: true })]);
    api.post("/bots", (request) => ({ ...editing, ...(request.body as object), id: "b2" }));
    const onSaved = vi.fn();
    render(
      <BotDialog
        open
        onOpenChange={() => {}}
        models={models}
        defaultModelId="test-model"
        bot={null}
        onSaved={onSaved}
      />,
    );
    expect(await screen.findByRole("switch", { name: "Enable GitHub" })).toBeChecked();
    expect(screen.getByRole("switch", { name: "Enable Linear" })).not.toBeChecked();
    expect(screen.getByRole("switch", { name: "Assign Deploy" })).toBeChecked();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Name"), "Scout{Enter}");

    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(api.sent("POST", "/bots").map((request) => request.body)).toEqual([
      expect.objectContaining({ connectionIds: ["c-all"], skillIds: ["s-all"] }),
    ]);
  });

  it("keeps typed changes on an outside click, and asks before Cancel throws them away", async () => {
    const onOpenChange = vi.fn();
    render(
      <BotDialog
        open
        onOpenChange={onOpenChange}
        models={models}
        defaultModelId="test-model"
        bot={editing}
        onSaved={() => {}}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("Instructions"));
    await user.paste("Be brief.");
    await user.click(document.querySelector('[data-slot="dialog-overlay"]')!);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("Discard your changes?")).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.getByLabelText("Instructions")).toHaveValue("Be brief.");

    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Discard" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("closes an untouched dialog on Cancel without asking", async () => {
    const onOpenChange = vi.fn();
    render(
      <BotDialog
        open
        onOpenChange={onOpenChange}
        models={models}
        defaultModelId="test-model"
        bot={editing}
        onSaved={() => {}}
      />,
    );
    await userEvent.setup().click(screen.getByRole("button", { name: "Cancel" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("lists what runs without asking, and the cross asks first again", async () => {
    api.get("/tool-permissions", () => ({ web_search: "allow" }));
    api.get("/capabilities", () => ({ capabilities: [] }));
    api.patch("/bots/b1", (request) => ({ ...editing, ...(request.body as object) }));
    render(
      <BotDialog
        open
        onOpenChange={() => {}}
        models={models}
        defaultModelId="test-model"
        bot={{ ...editing, toolPermissions: { tasks_add: "allow", exec: "ask" } }}
        onSaved={() => {}}
      />,
    );
    const own = screen.getByRole("list", { name: "Ada runs without asking" });
    expect(
      within(own)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["tasks add"]);
    const shared = await screen.findByRole("list", { name: "Every bot runs without asking" });
    expect(within(shared).getByText("web search")).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole("button", { name: "Ask before: tasks add" }));
    await waitFor(() =>
      expect(api.sent("PATCH", "/bots/b1").map((request) => request.body)).toEqual([
        { toolPermissions: { exec: "ask" } },
      ]),
    );
    expect(screen.queryByRole("list", { name: "Ada runs without asking" })).toBeNull();
  });

  it("keeps the owner's edits when the model catalog arrives after the dialog opened", async () => {
    const { rerender } = render(
      <BotDialog open onOpenChange={() => {}} models={[]} bot={null} onSaved={() => {}} />,
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Name"), "Ada");
    expect(screen.getByRole("button", { name: /create bot/i })).toBeDisabled();

    rerender(
      <BotDialog
        open
        onOpenChange={() => {}}
        models={models}
        defaultModelId="test-model"
        bot={null}
        onSaved={() => {}}
      />,
    );
    expect(screen.getByLabelText("Name")).toHaveValue("Ada");
    await waitFor(() => expect(screen.getByRole("button", { name: /create bot/i })).toBeEnabled());
  });

  it("starts the form over only when it opens again", async () => {
    const { rerender } = render(
      <BotDialog
        open
        onOpenChange={() => {}}
        models={models}
        defaultModelId="test-model"
        bot={null}
        onSaved={() => {}}
      />,
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Name"), "Ada");
    rerender(
      <BotDialog
        open={false}
        onOpenChange={() => {}}
        models={models}
        defaultModelId="test-model"
        bot={null}
        onSaved={() => {}}
      />,
    );
    rerender(
      <BotDialog
        open
        onOpenChange={() => {}}
        models={models}
        defaultModelId="test-model"
        bot={null}
        onSaved={() => {}}
      />,
    );
    expect(screen.getByLabelText("Name")).toHaveValue("");
  });

  it("offers no delete while creating", () => {
    render(
      <BotDialog open onOpenChange={() => {}} models={models} bot={null} onSaved={() => {}} />,
    );
    expect(screen.queryByRole("button", { name: "Delete bot" })).toBeNull();
  });

  it("shows a taken name under the Name field, in the server's words (issue #80)", async () => {
    const message = 'A bot named "Echo" already exists';
    api.post("/bots", () => {
      throw new ApiFailure(409, message, "CONFLICT");
    });
    const onOpenChange = vi.fn();
    render(
      <BotDialog
        open
        onOpenChange={onOpenChange}
        models={models}
        defaultModelId="test-model"
        bot={null}
        onSaved={() => {}}
      />,
    );
    const user = userEvent.setup();
    const name = screen.getByLabelText("Name");
    await user.type(name, " echo ");
    await user.click(screen.getByRole("button", { name: /create bot/i }));

    await waitFor(() => expect(screen.getByText(message)).toBeTruthy());
    expect(api.sent("POST", "/bots").map((request) => request.body)).toEqual([
      expect.objectContaining({ name: "echo" }),
    ]);
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(onOpenChange).not.toHaveBeenCalledWith(false);

    await user.type(name, "2");
    expect(screen.queryByText(message)).toBeNull();
  });
});
