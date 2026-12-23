/**
 * @vitest-environment jsdom
 */
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { ToolRow } from "@/components/chat-message/ToolRow";
import { ArtifactPanel } from "../../../apps/web/src/core-plugins/artifacts/web/ArtifactPanel";
import { NO_TOOL_LABELS } from "@/lib/tool-call-text";
import { useArtifactPanel } from "../../../apps/web/src/core-plugins/artifacts/web/store";
import { useArtifactLibrary } from "../../../apps/web/src/core-plugins/artifacts/web/queries";
import type { ChatToolCall } from "@/lib/chat-types";
import type {
  ArtifactDetail,
  ArtifactKind,
  ArtifactListItem,
  ArtifactVersion,
} from "../../../apps/web/src/core-plugins/artifacts/contract";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";
import { FIXED_NOW } from "../../test-clock";

const at = new Date(FIXED_NOW).toISOString();

function detail(kind: ArtifactKind, headSeq: number): ArtifactDetail {
  return {
    id: "art1",
    botId: "b1",
    slug: "landing",
    title: "Landing page",
    name: "landing.html",
    kind,
    language: null,
    headSeq,
    createdAt: at,
    updatedAt: at,
    versions: Array.from({ length: headSeq }, (_, i) => ({
      seq: headSeq - i,
      op: headSeq - i === 1 ? ("create" as const) : ("rewrite" as const),
      title: "Landing page",
      author: "bot" as const,
      createdAt: at,
    })),
  };
}

function call(kind: ArtifactKind, seq: number): ChatToolCall {
  return {
    id: "t1",
    name: "artifact_write",
    args: {},
    status: "done",
    artifact: { id: "art1", slug: "landing", title: "Landing page", kind, seq },
  };
}

function LibraryLine() {
  const library = useArtifactLibrary();
  if (library.status !== "ready") return null;
  return <p>{library.data.map((item) => `Library: ${item.title} v${item.headSeq}`).join(", ")}</p>;
}

function libraryItem(headSeq: number): ArtifactListItem {
  return {
    id: "art1",
    botId: "b1",
    botName: "Helper",
    slug: "landing",
    title: "Landing page",
    name: "landing.md",
    kind: "markdown",
    headSeq,
    preview: null,
    createdAt: at,
    updatedAt: at,
  };
}

function renderChat(kind: ArtifactKind, seq: number, owner = true) {
  return render(
    <AppQueryProvider>
      <LibraryLine />
      <ToolRow call={call(kind, seq)} labels={NO_TOOL_LABELS} botName="Helper" />
      <ArtifactPanel botId="b1" owner={owner} />
    </AppQueryProvider>,
  );
}

beforeEach(() => window.localStorage.setItem("groot.theme", "light"));

afterEach(() => {
  cleanup();
  useArtifactPanel.setState({ open: null });
  window.localStorage.removeItem("groot.theme");
});

describe("artifact card and panel", () => {
  it("opens an HTML artifact only inside the sandboxed frame", async () => {
    const api = fakeApi();
    api.get("/bots/:id/artifacts/:artifactId", () => detail("html", 1));
    api.get("/bots/:id/artifacts/:artifactId/versions/:seq", (): ArtifactVersion => ({
      seq: 1,
      op: "create",
      title: "Landing page",
      content: "<h1>Hello from the page</h1><script>parent.document.title='x'</script>",
      createdAt: at,
    }));
    renderChat("html", 1);

    expect(screen.getByTestId("artifact-card").textContent).toContain("Landing page");
    await userEvent.click(screen.getByRole("button", { name: /open/i }));

    const frame = await screen.findByTestId("artifact-frame");
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame.getAttribute("src")).toBe("/api/v1/artifact-frame");
    expect(document.body.textContent).not.toContain("Hello from the page");
    const tab = screen.getByRole("link", { name: "Open in new tab" });
    expect([tab.getAttribute("href"), tab.getAttribute("rel")]).toEqual([
      "/api/v1/bots/b1/artifacts/art1/versions/1/raw",
      "noopener noreferrer",
    ]);
  });

  it("shows an image from its raw URL and a PDF as a download, with no source view", async () => {
    const api = fakeApi();
    let kind: ArtifactKind = "image";
    api.get("/bots/:id/artifacts/:artifactId", () => ({
      ...detail(kind, 1),
      name: kind === "image" ? "chart.png" : "deck.pdf",
    }));
    api.get("/bots/:id/artifacts/:artifactId/versions/:seq", (): ArtifactVersion => ({
      seq: 1,
      op: "create",
      title: "Landing page",
      content: "",
      createdAt: at,
    }));
    renderChat("image", 1);
    await userEvent.click(screen.getByRole("button", { name: /open/i }));

    const image = await screen.findByRole("img", { name: "Landing page" });
    expect(image.getAttribute("src")).toBe("/api/v1/bots/b1/artifacts/art1/versions/1/raw");
    expect(screen.queryByRole("tab", { name: "Source" })).toBeNull();

    cleanup();
    useArtifactPanel.setState({ open: null });
    kind = "file";
    renderChat("file", 1);
    await userEvent.click(screen.getByRole("button", { name: /open/i }));
    await screen.findByText("This file can't be previewed here.");
    const links = screen.getAllByRole("link", { name: /download/i });
    expect(links.map((link) => [link.getAttribute("href"), link.getAttribute("download")])).toEqual(
      [
        ["/api/v1/bots/b1/artifacts/art1/versions/1/raw", "deck.pdf"],
        ["/api/v1/bots/b1/artifacts/art1/versions/1/raw", "deck.pdf"],
      ],
    );
  });

  it("shows an old version and lets the owner restore it as the newest", async () => {
    const api = fakeApi();
    let head = 2;
    api.get("/bots/:id/artifacts/:artifactId", () => detail("markdown", head));
    api.get("/bots/:id/artifacts/:artifactId/versions/:seq", ({ params }): ArtifactVersion => ({
      seq: Number(params.seq),
      op: "create",
      title: "Landing page",
      content: Number(params.seq) === 1 ? "First **draft**" : "Second **draft**",
      createdAt: at,
    }));
    api.get("/artifacts", () => [libraryItem(head)]);
    api.post("/bots/:id/artifacts/:artifactId/restore", () => {
      head = 3;
      return detail("markdown", 3);
    });
    renderChat("markdown", 1);
    expect(await screen.findByText("Library: Landing page v2")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: /open/i }));
    expect(await screen.findByText("First")).toBeTruthy();
    expect(screen.getByText(/Viewing version 1 of 2/)).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Restore as latest" }));
    await waitFor(() =>
      expect(useArtifactPanel.getState().open).toEqual({ artifactId: "art1", seq: 3 }),
    );
    expect(api.sent("POST", "/bots/b1/artifacts/art1/restore")[0]?.body).toEqual({ seq: 1 });
    await waitFor(() => expect(screen.queryByText(/Viewing version/)).toBeNull());
    expect(await screen.findByText("Library: Landing page v3")).toBeTruthy();
  });

  it("lets the owner edit the latest source and saves it as a new version", async () => {
    const api = fakeApi();
    let head = 1;
    api.get("/bots/:id/artifacts/:artifactId", () => detail("markdown", head));
    api.get("/bots/:id/artifacts/:artifactId/versions/:seq", ({ params }): ArtifactVersion => ({
      seq: Number(params.seq),
      op: "create",
      title: "Landing page",
      content: Number(params.seq) === 1 ? "First draft" : "Owner draft",
      createdAt: at,
    }));
    api.get("/artifacts", () => [libraryItem(head)]);
    api.post("/bots/:id/artifacts/:artifactId/versions", () => {
      head = 2;
      return detail("markdown", 2);
    });
    renderChat("markdown", 1);
    expect(await screen.findByText("Library: Landing page v1")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: /open/i }));
    await userEvent.click(await screen.findByRole("tab", { name: "Source" }));
    await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const source = screen.getByRole("textbox", { name: "Artifact source" });
    await userEvent.clear(source);
    await userEvent.type(source, "Owner draft");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(useArtifactPanel.getState().open).toEqual({ artifactId: "art1", seq: 2 }),
    );
    expect(api.sent("POST", "/bots/b1/artifacts/art1/versions")[0]?.body).toEqual({
      baseSeq: 1,
      content: "Owner draft",
    });
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    expect(await screen.findByText("Library: Landing page v2")).toBeTruthy();
  });

  it("offers no edit to a guest", async () => {
    const api = fakeApi();
    api.get("/bots/:id/artifacts/:artifactId", () => detail("markdown", 1));
    api.get("/bots/:id/artifacts/:artifactId/versions/:seq", (): ArtifactVersion => ({
      seq: 1,
      op: "create",
      title: "Landing page",
      content: "First draft",
      createdAt: at,
    }));
    renderChat("markdown", 1, false);
    await userEvent.click(screen.getByRole("button", { name: /open/i }));
    await userEvent.click(await screen.findByRole("tab", { name: "Source" }));
    await screen.findByTestId("artifact-source");
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("does not offer restore to a guest", async () => {
    const api = fakeApi();
    api.get("/bots/:id/artifacts/:artifactId", () => detail("markdown", 2));
    api.get("/bots/:id/artifacts/:artifactId/versions/:seq", (): ArtifactVersion => ({
      seq: 1,
      op: "create",
      title: "Landing page",
      content: "First draft",
      createdAt: at,
    }));
    renderChat("markdown", 1, false);

    await userEvent.click(screen.getByRole("button", { name: /open/i }));
    expect(await screen.findByText("First draft")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Restore as latest" })).toBeNull();
  });

  it("renders the version a self-navigating artifact swapped to exactly once", async () => {
    const api = fakeApi();
    api.get("/bots/:id/artifacts/:artifactId", () => detail("html", 1));
    api.get("/bots/:id/artifacts/:artifactId/versions/:seq", (): ArtifactVersion => ({
      seq: 1,
      op: "create",
      title: "Landing page",
      content: "<h1>Real artifact</h1>",
      createdAt: at,
    }));
    renderChat("html", 1);

    await userEvent.click(screen.getByRole("button", { name: /open/i }));
    const frame = (await screen.findByTestId("artifact-frame")) as HTMLIFrameElement;
    const sent: unknown[] = [];
    const contentWindow = frame.contentWindow!;
    vi.spyOn(contentWindow, "postMessage").mockImplementation(((data: unknown) => {
      sent.push(data);
      return undefined;
    }) as typeof contentWindow.postMessage);

    const fromFrame = (data: unknown) =>
      window.dispatchEvent(
        new MessageEvent("message", { data, origin: "null", source: contentWindow }),
      );
    fromFrame({ type: "artifact.ready", nonce: "shell-nonce" });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toEqual({
      type: "artifact.render",
      kind: "html",
      content: "<h1>Real artifact</h1>",
      theme: "light",
      nonce: "shell-nonce",
    });

    fromFrame({ type: "artifact.ready", nonce: "shell-nonce" });
    fromFrame({ type: "artifact.ready", nonce: "attacker-replayed-nonce" });
    expect(sent).toHaveLength(1);
  });

  it("sends the panel's version into the frame only through the frame it mounted", async () => {
    const api = fakeApi();
    api.get("/bots/:id/artifacts/:artifactId", () => detail("html", 2));
    api.get("/bots/:id/artifacts/:artifactId/versions/:seq", ({ params }): ArtifactVersion => ({
      seq: Number(params.seq),
      op: "create",
      title: "Landing page",
      content: Number(params.seq) === 1 ? "<h1>Version one</h1>" : "<h1>Version two</h1>",
      createdAt: at,
    }));
    renderChat("html", 1);

    await userEvent.click(screen.getByRole("button", { name: /open/i }));
    const frame = (await screen.findByTestId("artifact-frame")) as HTMLIFrameElement;
    const sent: unknown[] = [];
    const contentWindow = frame.contentWindow!;
    vi.spyOn(contentWindow, "postMessage").mockImplementation(((data: unknown) => {
      sent.push(data);
      return undefined;
    }) as typeof contentWindow.postMessage);
    const fromFrame = (data: unknown) =>
      window.dispatchEvent(
        new MessageEvent("message", { data, origin: "null", source: contentWindow }),
      );

    fromFrame({ type: "artifact.ready", nonce: "n-1" });
    expect(sent).toHaveLength(1);
    expect((sent[0] as { content: string }).content).toBe("<h1>Version one</h1>");

    useArtifactPanel.getState().show({ artifactId: "art1", seq: 2 });
    const second = await waitFor(() => {
      const current = screen.getByTestId("artifact-frame") as HTMLIFrameElement;
      expect(current).not.toBe(frame);
      return current;
    });
    const secondWindow = second.contentWindow!;
    vi.spyOn(secondWindow, "postMessage").mockImplementation(((data: unknown) => {
      sent.push(data);
      return undefined;
    }) as typeof secondWindow.postMessage);
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "artifact.ready", nonce: "n-2" },
        origin: "null",
        source: secondWindow,
      }),
    );
    await waitFor(() =>
      expect((sent[1] as { content: string } | undefined)?.content).toBe("<h1>Version two</h1>"),
    );
    expect((sent[1] as { nonce: string }).nonce).toBe("n-2");
  });
});
