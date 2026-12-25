import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { render as renderPlain, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { toast } from "sonner";
import { AllowedToolsSection } from "@/components/bot-dialog/AllowedToolsSection";
import type { Bot } from "../../../../apps/web/src/shared/api/bots";
import { AppQueryProvider } from "../../query-provider";
import { ApiFailure, fakeApi } from "../../fakes/api";

const render = (ui: React.ReactElement) =>
  renderPlain(ui, {
    wrapper: ({ children }) => <AppQueryProvider>{children}</AppQueryProvider>,
  });

const bot = {
  id: "b1",
  name: "Ada",
  toolPermissions: { exec: "allow", web_fetch: "ask" },
  connectionCapabilities: ["connection:linear"],
} as unknown as Bot;

const capabilities = [
  {
    id: "core",
    kind: "toolkit",
    name: "Core",
    description: "",
    tools: [
      { name: "exec", label: "Ran a command", description: "" },
      { name: "web_fetch", label: "Fetched a page", description: "" },
      { name: "web_search", label: "Searched the web", description: "" },
      { name: "ask_owner", label: "Asked you", description: "", askOnly: true },
      { name: "chat_only", label: "Chatted", description: "", chatOnly: true },
      { name: "routine_only", label: "Ran unattended", description: "", unattendedOnly: true },
    ],
  },
  {
    id: "browser",
    kind: "toolkit",
    name: "Browser",
    description: "",
    tools: [
      { name: "browser_run", label: "Used the browser", description: "" },
      {
        name: "browser_fill_secret",
        label: "Filled a saved login",
        description: "",
        vault: true,
      },
    ],
  },
  {
    id: "connection:linear",
    kind: "connection",
    name: "Linear",
    description: "",
    tools: [{ name: "mcp__linear__list_issues", label: "Listed issues", description: "" }],
  },
  {
    id: "connection:github",
    kind: "connection",
    name: "GitHub",
    description: "",
    tools: [{ name: "mcp__github__list_prs", label: "Listed PRs", description: "" }],
  },
];

let api: ReturnType<typeof fakeApi>;
let toastError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  toastError = vi.spyOn(toast, "error");
  api = fakeApi();
  api.get("/capabilities", () => ({ capabilities }));
  api.get("/tool-permissions", () => ({ web_search: "allow" }));
});

afterEach(() => {
  vi.restoreAllMocks();
});

const options = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByRole("combobox", { name: "Add a tool" }));
  return (await screen.findAllByRole("option")).map((option) => option.textContent);
};

describe("AllowedToolsSection picker", () => {
  it("offers only the bot's tools that can be allowed and are not allowed yet", async () => {
    render(<AllowedToolsSection bot={bot} />);
    await screen.findByRole("list", { name: "Every bot runs without asking" });
    expect(await options(userEvent.setup())).toEqual([
      "Fetched a page",
      "Used the browser",
      "Filled a saved login",
      "Listed issues",
    ]);
  });

  it("saves the picked tool as allowed on top of the bot's own permissions", async () => {
    api.patch("/bots/b1", (request) => ({ ...bot, ...(request.body as object) }));
    render(<AllowedToolsSection bot={bot} />);
    await screen.findByRole("list", { name: "Every bot runs without asking" });
    const user = userEvent.setup();
    await options(user);
    await user.click(await screen.findByRole("option", { name: "Filled a saved login" }));

    await waitFor(() =>
      expect(api.sent("PATCH", "/bots/b1").map((request) => request.body)).toEqual([
        { toolPermissions: { exec: "allow", web_fetch: "ask", browser_fill_secret: "allow" } },
      ]),
    );
    const own = screen.getByRole("list", { name: "Ada runs without asking" });
    expect(within(own).getByText("Filled a saved login")).toBeInTheDocument();
    expect(
      screen.getByText("Vault fills still need Use in schedules on the vault item."),
    ).toBeInTheDocument();
    expect(toastError).not.toHaveBeenCalled();
  });

  it("takes the chip back and shows the error when the save fails", async () => {
    api.patch("/bots/b1", () => {
      throw new ApiFailure(500, "Database is locked", "INTERNAL");
    });
    render(<AllowedToolsSection bot={bot} />);
    await screen.findByRole("list", { name: "Every bot runs without asking" });
    const user = userEvent.setup();
    await options(user);
    await user.click(await screen.findByRole("option", { name: "Used the browser" }));

    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Database is locked"));
    const own = screen.getByRole("list", { name: "Ada runs without asking" });
    expect(within(own).queryByText("Used the browser")).toBeNull();
    expect(within(own).getByText("Ran a command")).toBeInTheDocument();
  });
});
