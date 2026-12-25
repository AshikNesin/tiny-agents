/**
 * @vitest-environment jsdom
 */
import React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { MemoryRouter, useLocation } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui/provider";
import { ArtifactsPage } from "../../../apps/web/src/core-plugins/artifacts/web/Artifacts";
import { useArtifactPanel } from "../../../apps/web/src/core-plugins/artifacts/web/store";
import type {
  ArtifactDetail,
  ArtifactListItem,
  ArtifactVersion,
} from "../../../apps/web/src/core-plugins/artifacts/contract";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";
import { FIXED_NOW } from "../../test-clock";

const at = new Date(FIXED_NOW).toISOString();

const LIBRARY: ArtifactListItem[] = [
  {
    id: "row-plan",
    botId: "b1",
    botName: "Planner",
    slug: "art_plan01",
    title: "Trip plan",
    name: "trip-plan.md",
    kind: "markdown",
    headSeq: 3,
    preview: "Trip plan\nTake the train to Porto",
    createdAt: at,
    updatedAt: at,
  },
  {
    id: "row-page",
    botId: "b2",
    botName: "Builder",
    slug: "art_page01",
    title: "Counter page",
    name: "counter.html",
    kind: "html",
    headSeq: 1,
    preview: null,
    createdAt: at,
    updatedAt: at,
  },
];

function Where() {
  const location = useLocation();
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>;
}

function mount(at = "/artifacts") {
  const api = fakeApi();
  api.get("/artifacts", () => LIBRARY);
  api.get("/bots/:id/artifacts/:artifactId", (): ArtifactDetail => ({
    id: "row-plan",
    botId: "b1",
    slug: "art_plan01",
    title: "Trip plan",
    name: "trip-plan.md",
    kind: "markdown",
    language: null,
    headSeq: 3,
    createdAt: at,
    updatedAt: at,
    versions: [{ seq: 3, op: "edit", title: "Trip plan", author: "bot", createdAt: at }],
  }));
  api.get("/bots/:id/artifacts/:artifactId/versions/:seq", (): ArtifactVersion => ({
    seq: 3,
    op: "edit",
    title: "Trip plan",
    content: "# Trip plan\n\nTake the train.",
    createdAt: at,
  }));
  return render(
    <AppQueryProvider>
      <MemoryRouter initialEntries={[at]}>
        <GrootUIProvider>
          <ArtifactsPage />
          <Where />
        </GrootUIProvider>
      </MemoryRouter>
    </AppQueryProvider>,
  );
}

afterEach(() => {
  cleanup();
  useArtifactPanel.setState({ open: null });
});

describe("Artifacts page", () => {
  it("lists every bot's artifacts with their file, title, bot and kind", async () => {
    mount();
    const list = await screen.findByTestId("artifact-library");
    const rows = within(list).getAllByRole("button");
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining("Take the train to PortoTrip planPlanner · markdown · "),
      expect.stringContaining("counter.htmlCounter pageBuilder · html · "),
    ]);
  });

  it("previews the first lines of an artifact on its card, and falls back to its file name", async () => {
    mount();
    const thumbs = await screen.findAllByTestId("artifact-thumb");
    expect(thumbs.map((thumb) => thumb.textContent)).toEqual([
      "Trip plan\nTake the train to Porto",
      "counter.html",
    ]);
  });

  it("narrows the list as the owner types", async () => {
    mount();
    await screen.findByTestId("artifact-library");
    await userEvent.type(screen.getByRole("searchbox", { name: "Search artifacts" }), "counter");
    const rows = within(screen.getByTestId("artifact-library")).getAllByRole("button");
    expect(rows.map((row) => row.textContent)).toEqual([expect.stringContaining("Counter page")]);
  });

  it("opens the artifact a ⌘K link names beside the list", async () => {
    mount("/artifacts?artifact=row-plan");
    expect(await screen.findByText("Take the train.")).toBeTruthy();
    expect(screen.getByTestId("where").textContent).toBe("/artifacts?artifact=row-plan");
  });

  it("opens an artifact beside the list", async () => {
    mount();
    await userEvent.click(await screen.findByRole("button", { name: /Trip plan/ }));
    expect(await screen.findByText("Take the train.")).toBeTruthy();
  });

  it("links an open artifact back to its bot's chat", async () => {
    mount();
    await userEvent.click(await screen.findByRole("button", { name: /Trip plan/ }));
    expect(await screen.findByRole("link", { name: "Open chat" })).toHaveAttribute(
      "href",
      "/chats/b1",
    );
  });
});
