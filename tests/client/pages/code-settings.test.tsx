import React from "react";
import { render as renderBare, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { NO_CAPABILITIES } from "@tiny-agents/code/contracts";
import { CodeWorkspace } from "@/pages/code/Workspace";
import { SettingsPage } from "@/pages/settings/SettingsPage";
import { useBotsStore } from "@/store/bots";
import { useCodeStore } from "@/store/code";
import type { HarnessInfo } from "@/lib/code/api";
import type { Bot, BotListEntry } from "../../../apps/web/src/shared/api/bots";
import type { GitHubStatus, ProjectView } from "../../../apps/web/src/shared/api/code";
import type {
  InboxPullView,
  PullReviewView,
  ReviewInboxSettings,
} from "../../../apps/web/src/shared/api/reviews";
import type { CatalogModel } from "../../../apps/web/src/shared/api/models";
import { FIXED_NOW } from "../../test-clock";
import { ApiFailure, fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";
import { signedInAs } from "../fakes/viewer";
import { toast } from "sonner";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const render = (ui: Parameters<typeof renderBare>[0]) =>
  renderBare(ui, { wrapper: AppQueryProvider });

let api: ReturnType<typeof fakeApi>;
const patches = () => api.sent("PATCH", "/code/projects/p1").map((request) => request.body);
const puts = () => api.sent("PUT", "/code/reviews/settings").map((request) => request.body);
const posts = () =>
  api.requests.filter((request) => request.method === "POST").map((request) => request.path);

const project: ProjectView = {
  id: "p1",
  name: "tiny-agents",
  repo: { owner: "AshikNesin", name: "tiny-agents" },
  transport: "app",
  baseBranch: "main",
  checkoutPath: "/home/exedev/tiny-agents-code/AshikNesin--tiny-agents/checkout",
  defaultInstanceId: null,
  defaultModel: null,
  chatBotId: null,
  settings: {
    scripts: {},
    archiveOnMerge: true,
    draftPulls: true,
    autoPublish: true,
    workers: {},
    branchPrefix: "ta/",
    protectedPaths: [".github/workflows/**"],
    workflowInstructions: "",
    instructions: "",
    autofix: {
      triggers: { checks: true, reviews: true, conflicts: true },
      trustedBots: ["coderabbitai[bot]"],
      hourlyLimit: 6,
      noOwnerLimit: 10,
      passMinutes: 20,
      onByDefault: false,
    },
  },
  createdAt: "2026-11-01T10:00:00Z",
};

const inbox: ReviewInboxSettings = {
  repos: "all",
  direct: true,
  drafts: false,
  bots: false,
  mute: [],
  limit: 10,
};

const model: CatalogModel = {
  id: "m1",
  name: "Model one",
  providerId: "acc1",
  providerName: "Anthropic",
  providerKind: "anthropic",
  upstreamId: "model-one",
  type: "chat",
  engine: "pi",
  contextWindow: 200_000,
  maxOutputTokens: 32_000,
  vision: false,
  reasoning: false,
  enabled: true,
  available: true,
};

const projectChat: Bot = {
  id: "b2",
  name: "web",
  description: "",
  systemPrompt: "",
  modelId: "m1",
  conversationId: "c-b2",
  chatStartedAt: FIXED_NOW,
  lastReadAt: null,
  lastActivityAt: FIXED_NOW,
  lastMessagePreview: null,
  memoryEnabled: true,
  autoReview: false,
  autonomy: "prepare",
  yoloByDefault: false,
  memoryCapturedThrough: null,
  pinnedAt: null,
  browserProfile: "shared",
  projectId: "p2",
  createdAt: FIXED_NOW,
  updatedAt: FIXED_NOW,
  toolPermissions: {},
  skillIds: [],
  connectionIds: [],
  connectionCapabilities: [],
  guestIds: [],
};

const github: GitHubStatus = {
  credential: "gh",
  tokenHandle: null,
  app: { slug: "nesinio-tiny-agents", name: "nesinio-tiny-agents", webhooks: true },
  sandbox: true,
  tools: { git: true, gh: true },
  login: "AshikNesin",
  error: null,
};

const shelley: HarnessInfo = {
  id: "shelley",
  kind: "shelley",
  label: "Shelley",
  status: { state: "connected" },
  capabilities: NO_CAPABILITIES,
  commands: [],
  ssh: { host: null, user: null, port: null, keyFile: null },
};

const ampWorker: HarnessInfo = {
  ...shelley,
  id: "amp",
  kind: "amp",
  label: "Amp",
  binding: {
    label: "Amp project",
    hint: "The project at ampcode.com.",
    placeholder: "acme/website",
    settings: ["ampAccessToken"],
    suggests: false,
    signIn: false,
  },
};

const t3Worker: HarnessInfo = {
  ...shelley,
  id: "t3code",
  kind: "t3code",
  label: "T3 Code",
  binding: {
    label: "T3 Code project",
    hint: "The project on the T3 Code server.",
    placeholder: null,
    settings: ["t3codeUrl", "t3codeToken"],
    suggests: true,
    signIn: true,
  },
};

const ampToken = {
  key: "ampAccessToken",
  secret: true,
  value: null,
  set: false,
  env: null,
  field: null,
  core: {
    feature: "codeWorkers" as const,
    label: "Amp access token",
    hint: "A personal access token from ampcode.com.",
    placeholder: null,
  },
};

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{pathname + search}</output>;
}

function renderAt(path: string) {
  return render(
    <ConfirmProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          {["/code", "/code/new", "/code/:conversationId"].map((p) => (
            <Route key={p} path={p} element={<CodeWorkspace />} />
          ))}
          <Route path="/settings/*" element={<SettingsPage />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </ConfirmProvider>,
  );
}

beforeEach(() => {
  api = fakeApi();
  signedInAs(api, "owner");
  api.get("/code/projects", () => [project]);
  api.get("/code/github", () => github);
  api.get("/code/github/app/repositories", () => []);
  api.get("/code/reviews/settings", () => inbox);
  api.get("/code/reviews/inbox", (): InboxPullView[] => []);
  api.get("/code/reviews", (): PullReviewView[] => []);
  api.get("/bots", (): BotListEntry[] => []);
  api.post("/code/projects", (): ProjectView => ({ ...project, id: "p2" }));
  api.post("/code/projects/p2/chat", () => projectChat);
  api.patch("/code/projects/:id", () => project);
  api.put("/code/reviews/settings", ({ body }): ReviewInboxSettings => ({
    ...inbox,
    ...(body as Partial<ReviewInboxSettings>),
  }));
  useCodeStore.setState({ harnesses: [shelley], statuses: {}, threads: [] });
});

describe("Code settings", () => {
  it("lives in the app's Settings, beside its other sections", async () => {
    renderAt("/settings/projects");
    const nav = await screen.findByRole("navigation", { name: /settings/i });
    for (const name of ["Models", "Projects", "GitHub", "Reviews"]) {
      expect(within(nav).getByRole("link", { name: new RegExp(name) })).toBeInTheDocument();
    }
  });

  it("keeps a deep link while Code's agents are still loading", async () => {
    useCodeStore.setState({ harnesses: null });
    renderAt("/settings/projects?project=p1");
    expect(screen.getByTestId("where")).toHaveTextContent("/settings/projects?project=p1");
    useCodeStore.setState({ harnesses: [shelley] });
    expect(await screen.findByRole("textbox", { name: "Base branch" })).toHaveValue("main");
    expect(screen.getByTestId("where")).toHaveTextContent("/settings/projects?project=p1");
  });

  it("lists the projects as pages, not a dialog", async () => {
    renderAt("/settings/projects");
    const main = await screen.findByRole("main");
    const link = await within(main).findByRole("link", { name: /tiny-agents/ });
    expect(link).toHaveAttribute("href", "/settings/projects?project=p1");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("makes a new project's chat when it is added, so Chat lists it", async () => {
    useBotsStore.setState({ models: [model] });
    renderAt("/settings/projects");
    const viaApp = await screen.findByRole("switch", { name: "Use the GitHub App" });
    await waitFor(() => expect(viaApp).toBeChecked());
    await userEvent.click(viaApp);
    await userEvent.type(await screen.findByPlaceholderText(/owner\/repository/), "acme/web");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(posts()).toContain("/code/projects/p2/chat"));
    await waitFor(() => expect(useBotsStore.getState().fullBots.b2?.projectId).toBe("p2"));
    expect(posts()).toEqual(["/code/projects", "/code/projects/p2/chat"]);
  });

  it("starts Add a project with the repository the Reviews screen asked for (#386)", async () => {
    renderAt("/settings/projects?repo=other%2Flib");
    const add = await screen.findByRole("button", { name: "Add" });
    await waitFor(() => expect(add).toBeEnabled());
    expect(await screen.findByText("other/lib")).toBeInTheDocument();
  });

  it("saves each project setting on its own page", async () => {
    renderAt("/settings/projects?project=p1");
    const branch = await screen.findByRole("textbox", { name: "Base branch" });
    expect(branch).toHaveValue("main");
    await userEvent.clear(branch);
    await userEvent.type(branch, "develop");
    await userEvent.tab();
    await waitFor(() => expect(patches()).toContainEqual({ baseBranch: "develop" }));

    const prefix = screen.getByRole("textbox", { name: "Branch prefix" });
    expect(prefix).toHaveValue("ta/");
    await userEvent.clear(prefix);
    await userEvent.type(prefix, "ashik/");
    await userEvent.tab();
    await waitFor(() => expect(patches().at(-1)).toEqual({ settings: { branchPrefix: "ashik/" } }));

    await userEvent.type(screen.getByRole("textbox", { name: "Setup script" }), "pnpm install");
    await userEvent.tab();
    await waitFor(() =>
      expect(patches().at(-1)).toEqual({ settings: { scripts: { setup: "pnpm install" } } }),
    );
    await userEvent.click(screen.getByRole("switch", { name: "Resolve conflicts" }));
    await waitFor(() =>
      expect(patches().at(-1)).toEqual({
        settings: { autofix: { triggers: { conflicts: false } } },
      }),
    );
    await userEvent.type(
      screen.getByRole("textbox", { name: "Instructions for every workflow" }),
      "Run the tests first",
    );
    await userEvent.tab();
    await waitFor(() =>
      expect(patches().at(-1)).toEqual({
        settings: { workflowInstructions: "Run the tests first" },
      }),
    );
    const drafts = screen.getByRole("switch", { name: "Open new PRs as drafts" });
    expect(drafts).toBeChecked();
    await userEvent.click(drafts);
    await waitFor(() => expect(patches().at(-1)).toEqual({ settings: { draftPulls: false } }));
  });

  it("saves where an outside worker does the project's work, and only shows workers that need it", async () => {
    const amp: HarnessInfo = {
      ...shelley,
      id: "amp",
      kind: "amp",
      label: "Amp",
      binding: {
        label: "Amp project",
        hint: "The project at ampcode.com.",
        placeholder: "acme/website",
        settings: ["ampAccessToken"],
        suggests: false,
        signIn: false,
      },
    };
    useCodeStore.setState({ harnesses: [shelley, amp], statuses: {}, threads: [] });
    renderAt("/settings/projects?project=p1");
    const field = await screen.findByRole("textbox", { name: "Amp project" });
    expect(field).toHaveValue("");
    expect(screen.queryByRole("textbox", { name: /Shelley/ })).toBeNull();
    await userEvent.type(field, "acme/website");
    await userEvent.tab();
    await waitFor(() =>
      expect(patches().at(-1)).toEqual({ settings: { workers: { amp: "acme/website" } } }),
    );
  });

  it("turns off opening a PR when a bot's task finishes", async () => {
    renderAt("/settings/projects?project=p1");
    const auto = await screen.findByRole("switch", {
      name: "Open a PR when a bot's task finishes",
    });
    expect(auto).toBeChecked();
    await userEvent.click(auto);
    await waitFor(() => expect(patches().at(-1)).toEqual({ settings: { autoPublish: false } }));
  });

  it("saves an outside worker's access token from the Projects page", async () => {
    useCodeStore.setState({ harnesses: [shelley, ampWorker], statuses: {}, threads: [] });
    api.get("/options", () => ({ options: [ampToken] }));
    api.put("/options/:key", () => ({ options: [{ ...ampToken, set: true }] }));
    renderAt("/settings/projects");
    const group = await screen.findByRole("region", { name: "Amp" });
    const field = await within(group).findByLabelText("Amp access token");
    await userEvent.type(field, "tok-1");
    await userEvent.click(within(group).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api.sent("PUT", "/options/ampAccessToken").map((r) => r.body)).toEqual([
        { value: "tok-1" },
      ]),
    );
  });

  it("checks an outside worker's connection and shows why it failed", async () => {
    useCodeStore.setState({
      harnesses: [shelley, { ...ampWorker, status: { state: "connecting" } }],
      statuses: {},
      threads: [],
    });
    api.get("/options", () => ({ options: [{ ...ampToken, set: true }] }));
    api.post("/code/workers/:worker/check", () => ({
      status: { state: "disabled", detail: "Amp refused the access token: Unauthorized." },
    }));
    renderAt("/settings/projects");
    const group = await screen.findByRole("region", { name: "Amp" });
    expect(within(group).getByRole("status")).toHaveTextContent("Checking…");
    await userEvent.click(within(group).getByRole("button", { name: "Check connection" }));
    await waitFor(() =>
      expect(within(group).getByRole("status")).toHaveTextContent(
        "Amp refused the access token: Unauthorized.",
      ),
    );
    expect(posts()).toContain("/code/workers/amp/check");
  });

  describe("signing in to an outside worker", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.clearAllMocks();
    });

    it("opens the worker's sign-in page in a popup, then reloads its settings once it signs in", async () => {
      const popup = { location: { href: "about:blank" }, close: vi.fn() };
      const open = vi.fn(() => popup);
      vi.stubGlobal("open", open);
      useCodeStore.setState({
        harnesses: [
          shelley,
          ampWorker,
          {
            ...t3Worker,
            status: { state: "disabled", detail: "T3 Code refused the token (HTTP 401)" },
          },
        ],
        statuses: {},
        threads: [],
      });
      api.get("/options", () => ({ options: [] }));
      api.post("/code/workers/:worker/sign-in", () => ({
        authorizationUrl: "https://t3.test/oauth/mcp/authorize?state=s1",
      }));
      renderAt("/settings/projects");

      const amp = await screen.findByRole("region", { name: "Amp" });
      expect(within(amp).queryByRole("button", { name: "Sign in" })).toBeNull();
      const t3 = screen.getByRole("region", { name: "T3 Code" });
      await userEvent.click(within(t3).getByRole("button", { name: "Sign in" }));
      await waitFor(() =>
        expect(popup.location.href).toBe("https://t3.test/oauth/mcp/authorize?state=s1"),
      );
      expect(posts()).toContain("/code/workers/t3code/sign-in");

      window.dispatchEvent(
        new MessageEvent("message", {
          origin: window.location.origin,
          data: { type: "tiny-agents:oauth", id: "t3code" },
        }),
      );
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Signed in to T3 Code"));
      await waitFor(() => expect(api.sent("GET", "/options")).toHaveLength(2));
    });

    it("shows why the sign-in failed", async () => {
      vi.stubGlobal(
        "open",
        vi.fn(() => ({ location: { href: "" }, close: vi.fn() })),
      );
      useCodeStore.setState({ harnesses: [shelley, t3Worker], statuses: {}, threads: [] });
      api.get("/options", () => ({ options: [] }));
      renderAt("/settings/projects");
      await screen.findByRole("region", { name: "T3 Code" });
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: window.location.origin,
          data: { type: "tiny-agents:oauth", id: "t3code", error: "access_denied" },
        }),
      );
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith("access_denied"));
      expect(toast.success).not.toHaveBeenCalled();
    });
  });

  it("lists T3 Code's projects to pick from, the repository's checkouts marked", async () => {
    useCodeStore.setState({ harnesses: [shelley, t3Worker], statuses: {}, threads: [] });
    api.get("/code/projects/:project/workers/:worker/choices", () => [
      { value: "t3-a", label: "tiny-agents · AshikNesin/tiny-agents", matchesRepo: true },
      { value: "t3-b", label: "scratch · /home/me/scratch", matchesRepo: false },
    ]);
    renderAt("/settings/projects?project=p1");
    expect(
      await screen.findByText(
        "Left empty, the first task uses tiny-agents · AshikNesin/tiny-agents, the only one that is a checkout of this repository.",
      ),
    ).toBeInTheDocument();
    expect(api.sent("GET", "/code/projects/p1/workers/t3code/choices")).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "T3 Code project" }));
    expect(await screen.findByText("A checkout of AshikNesin/tiny-agents")).toBeInTheDocument();
    await userEvent.click(screen.getByText("scratch · /home/me/scratch"));
    await waitFor(() =>
      expect(patches().at(-1)).toEqual({ settings: { workers: { t3code: "t3-b" } } }),
    );
  });

  it("falls back to typing T3 Code's project id when the list cannot be read", async () => {
    useCodeStore.setState({ harnesses: [shelley, t3Worker], statuses: {}, threads: [] });
    api.get("/code/projects/:project/workers/:worker/choices", () => {
      throw new ApiFailure(424, "T3 Code refused the token (HTTP 401).");
    });
    renderAt("/settings/projects?project=p1");
    const field = await screen.findByRole("textbox", { name: "T3 Code project" });
    expect(await screen.findByText(/T3 Code refused the token \(HTTP 401\)/)).toBeInTheDocument();
    await userEvent.type(field, "t3-typed");
    await userEvent.tab();
    await waitFor(() =>
      expect(patches().at(-1)).toEqual({ settings: { workers: { t3code: "t3-typed" } } }),
    );
  });

  it("returns from GitHub's App setup to the GitHub settings page", async () => {
    renderAt("/code?github=installed");
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/settings/github"));
    expect(await screen.findByText("nesinio-tiny-agents")).toBeInTheDocument();
  });

  it("starts a project's new thread with that project picked", async () => {
    renderAt("/code/new?project=p1");
    const picker = await screen.findByRole("button", { name: "Project" });
    await waitFor(() => expect(picker).toHaveTextContent("tiny-agents"));
    expect(screen.queryByRole("button", { name: "Working directory" })).toBeNull();
  });
});

describe("Review list settings", () => {
  it("saves what the sidebar's Reviews list leaves out", async () => {
    renderAt("/settings/reviews");

    const direct = await screen.findByRole("switch", { name: "Only requests to you" });
    expect(direct).toBeChecked();
    await userEvent.click(direct);
    await waitFor(() => expect(puts().at(-1)).toEqual({ direct: false }));

    await userEvent.click(screen.getByRole("switch", { name: "Only project repositories" }));
    await waitFor(() => expect(puts().at(-1)).toEqual({ repos: "projects" }));

    await userEvent.type(
      screen.getByRole("textbox", { name: "Hide PRs matching" }),
      "back-merge, @release-bot{Enter}",
    );
    await waitFor(() => expect(puts().at(-1)).toEqual({ mute: ["back-merge", "@release-bot"] }));
  });
});
