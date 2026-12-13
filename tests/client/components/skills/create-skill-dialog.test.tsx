import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { GrootUIProvider } from "@groot/ui";
import { CreateSkillDialog } from "@/components/skills/CreateSkillDialog";
import type { Skill } from "../../../../apps/web/src/shared/api/skills";
import { fakeApi } from "../../fakes/api";
import { AppQueryProvider } from "../../query-provider";

let api: ReturnType<typeof fakeApi>;

function skill(partial: Partial<Skill> = {}): Skill {
  return {
    id: "s1",
    name: "pdf-fill",
    description: "Fills PDFs",
    body: "",
    files: [],
    source: "manual",
    sourceUrl: null,
    allBots: false,
    botIds: [],
    revision: 1,
    createdAt: "2026-11-02T00:00:00.000Z",
    updatedAt: "2026-11-02T00:00:00.000Z",
    ...partial,
  };
}

function mount() {
  return render(
    <AppQueryProvider>
      <GrootUIProvider>
        <CreateSkillDialog open onOpenChange={() => {}} onCreated={() => {}} />
      </GrootUIProvider>
    </AppQueryProvider>,
  );
}

describe("CreateSkillDialog validation (issue #122)", () => {
  beforeEach(() => {
    api = fakeApi();
  });

  it("shows the name error after blur when the name has invalid characters", async () => {
    const user = userEvent.setup();
    mount();
    const name = screen.getByLabelText("Name");
    await user.type(name, "Bad Name!");
    await user.tab();
    expect(await screen.findByText(/Lowercase letters, digits/i)).toBeTruthy();
  });

  it("shows the description error after blur when it is empty", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByLabelText("Description"));
    await user.tab();
    expect(await screen.findByText("Description is required.")).toBeTruthy();
  });

  it("keeps errors hidden until the field is touched", async () => {
    mount();
    expect(screen.queryByText("Description is required.")).toBeNull();
    expect(screen.queryByText(/single hyphens/i)).toBeNull();
  });

  it("creates the skill when the form is valid", async () => {
    api.post("/skills", () => skill());
    const user = userEvent.setup();
    mount();
    await user.type(screen.getByLabelText("Name"), "pdf-fill");
    await user.type(screen.getByLabelText("Description"), "Fills PDFs");
    await user.click(screen.getByRole("button", { name: "Create skill" }));
    await vi.waitFor(() =>
      expect(api.sent("POST", "/skills").map((request) => request.body)).toEqual([
        { name: "pdf-fill", description: "Fills PDFs", body: "" },
      ]),
    );
  });

  it("turns a typed title into the skill name", async () => {
    api.post("/skills", () => skill({ name: "daily-notes" }));
    const user = userEvent.setup();
    mount();
    await user.type(screen.getByLabelText("Name"), "Daily Notes ");
    await user.type(screen.getByLabelText("Description"), "Writes notes");
    await user.click(screen.getByRole("button", { name: "Create skill" }));
    await vi.waitFor(() =>
      expect(api.sent("POST", "/skills").map((request) => request.body)).toEqual([
        { name: "daily-notes", description: "Writes notes", body: "" },
      ]),
    );
  });
});
