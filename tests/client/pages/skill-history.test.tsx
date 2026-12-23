/**
 * @vitest-environment jsdom
 */
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { RouterProvider, createMemoryRouter } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui";
import { SkillDetail } from "../../../apps/web/src/core-plugins/skills/web/SkillDetail";
import type { Skill, SkillRevision } from "../../../apps/web/src/core-plugins/skills/contract";
import { FIXED_NOW } from "../../test-clock";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

vi.mock("@/lib/sse", async () => (await import("../fakes/sse")).sseModule);

let api: ReturnType<typeof fakeApi>;

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
const user = userEvent.setup();

const skill: Skill = {
  id: "s1",
  name: "deploy",
  description: "Deploy the app",
  body: "Run it fast.",
  files: [],
  source: "manual",
  sourceUrl: null,
  allBots: true,
  botIds: [],
  revision: 2,
  createdAt: FIXED_NOW,
  updatedAt: FIXED_NOW,
};

const revision = (n: number, source: SkillRevision["source"], body: string): SkillRevision => ({
  id: `r${n}`,
  revision: n,
  source,
  botId: null,
  reason: "",
  description: "Deploy the app",
  body,
  createdAt: FIXED_NOW,
});

function mount() {
  const router = createMemoryRouter([{ path: "/skills/:id", element: <SkillDetail id="s1" /> }], {
    initialEntries: ["/skills/s1"],
  });
  render(
    <AppQueryProvider>
      <GrootUIProvider>
        <RouterProvider router={router} />
      </GrootUIProvider>
    </AppQueryProvider>,
  );
}

beforeEach(() => {
  api = fakeApi();
  api.get("/bots", () => []);
  api.get("/skills", (): Skill[] => []);
  api.get("/skills/:id", () => skill);
  api.get("/skills/:id/revisions", () => [
    revision(2, "tool", "Run it fast."),
    revision(1, "user", "Run it carefully."),
  ]);
});

describe("skill history", () => {
  it("lists revisions and restores an older one into the editor", async () => {
    api.post("/skills/:id/revisions/:revision/restore", (): Skill => ({
      ...skill,
      body: "Run it carefully.",
      revision: 3,
    }));
    mount();
    await settle();

    expect(await screen.findByText("v2 · Bot")).toBeTruthy();
    expect(screen.getByText("v1 · You")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Restore v2/ })).toBeNull();

    await user.click(screen.getByRole("button", { name: /Restore v1/ }));
    await settle();

    expect(api.sent("POST", "/skills/s1/revisions/1/restore")).toHaveLength(1);
    expect(
      (screen.getByLabelText("Skill instructions (markdown)") as HTMLTextAreaElement).value,
    ).toBe("Run it carefully.");
    expect(screen.getByText("revision 3")).toBeTruthy();
  });

  it("sends the revision it loaded when saving the text", async () => {
    api.patch("/skills/:id", (): Skill => ({ ...skill, body: "Run it slowly.", revision: 3 }));
    mount();
    await settle();

    const editor = await screen.findByLabelText("Skill instructions (markdown)");
    await user.clear(editor);
    await user.type(editor, "Run it slowly.");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await settle();

    expect(api.sent("PATCH", "/skills/s1").map((request) => request.body)).toEqual([
      { description: "Deploy the app", body: "Run it slowly.", revision: 2 },
    ]);
  });

  it("saves the text with Cmd+S and with Cmd+Enter", async () => {
    api.patch("/skills/:id", (request): Skill => ({
      ...skill,
      ...(request.body as Partial<Skill>),
      revision: 3,
    }));
    mount();
    await settle();

    const editor = await screen.findByLabelText("Skill instructions (markdown)");
    await user.clear(editor);
    await user.type(editor, "Run it slowly.");
    await user.keyboard("{Meta>}s{/Meta}");
    await settle();
    expect(api.sent("PATCH", "/skills/s1").map((request) => request.body)).toEqual([
      { description: "Deploy the app", body: "Run it slowly.", revision: 2 },
    ]);

    await user.type(screen.getByLabelText("Description"), " safely");
    await user.keyboard("{Control>}{Enter}{/Control}");
    await settle();
    expect(api.sent("PATCH", "/skills/s1").map((request) => request.body)).toEqual([
      { description: "Deploy the app", body: "Run it slowly.", revision: 2 },
      { description: "Deploy the app safely", body: "Run it slowly.", revision: 3 },
    ]);
  });
});
