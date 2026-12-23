/**
 * @vitest-environment jsdom
 *
 * The open artifact lives in the URL (`?artifact=<id>&v=<seq>`): a cold link
 * opens it and keeps it, leaving the page closes it, and Esc hands focus back
 * to the button that opened it. The chat follows only artifacts that arrive
 * while you watch, not ones in an older page you scroll back to.
 */
import React, { StrictMode, useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { Link, MemoryRouter, Route, Routes, useLocation, useParams } from "react-router-dom";
import { useArtifactUrl } from "../../../apps/web/src/core-plugins/artifacts/web/use-artifact-url";
import { useArtifactFollow } from "../../../apps/web/src/core-plugins/artifacts/web/use-artifact-follow";
import { useHotkey } from "@groot/ui/hotkeys";
import {
  dismissArtifactPanel,
  useArtifactPanel,
} from "../../../apps/web/src/core-plugins/artifacts/web/store";
import type { ChatMessage } from "@/lib/chat-types";

afterEach(() => {
  cleanup();
  useArtifactPanel.setState({ open: null, opener: null });
});

function Where() {
  const location = useLocation();
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>;
}

function Pane() {
  const { botId } = useParams();
  useArtifactUrl();
  useHotkey("escape", dismissArtifactPanel);
  const open = useArtifactPanel((s) => s.open);
  const show = useArtifactPanel((s) => s.show);
  return (
    <div>
      <p data-testid="panel">{open ? `${open.artifactId} v${open.seq}` : "closed"}</p>
      <button
        type="button"
        onClick={(event) => show({ artifactId: "art1", seq: 1 }, event.currentTarget)}
      >
        Open {botId}
      </button>
      <Link to="/chats/writer">Writer</Link>
    </div>
  );
}

function mount(at: string) {
  return render(
    <StrictMode>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route
            path="/chats/:botId"
            element={
              <>
                <KeyedPane />
                <Where />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </StrictMode>,
  );
}

function KeyedPane() {
  const { botId } = useParams();
  return <Pane key={botId} />;
}

describe("the artifact in the URL", () => {
  it("opens from a cold link and keeps the link", () => {
    mount("/chats/code?artifact=art1&v=1");
    expect(screen.getByTestId("panel").textContent).toBe("art1 v1");
    expect(screen.getByTestId("where").textContent).toBe("/chats/code?artifact=art1&v=1");
  });

  it("closes and leaves the URL clean when you open another bot", () => {
    mount("/chats/code");
    fireEvent.click(screen.getByRole("button", { name: "Open code" }));
    expect(screen.getByTestId("where").textContent).toBe("/chats/code?artifact=art1&v=1");

    fireEvent.click(screen.getByRole("link", { name: "Writer" }));
    expect(screen.getByTestId("where").textContent).toBe("/chats/writer");
    expect(screen.getByTestId("panel").textContent).toBe("closed");
  });

  it("closes on Esc and puts focus back on the button that opened it", () => {
    mount("/chats/code");
    const opener = screen.getByRole("button", { name: "Open code" });
    fireEvent.click(opener);
    act(() => (document.activeElement as HTMLElement | null)?.blur());

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByTestId("panel").textContent).toBe("closed");
    expect(document.activeElement).toBe(opener);
    expect(screen.getByTestId("where").textContent).toBe("/chats/code");
  });
});

const message = (id: string, createdAt: number, artifact?: string): ChatMessage => ({
  id,
  role: "assistant",
  text: id,
  status: "done",
  createdAt,
  ...(artifact
    ? {
        toolCalls: [
          {
            id: `call-${id}`,
            name: "artifact_write",
            args: {},
            status: "done" as const,
            artifact: { id: artifact, slug: artifact, title: artifact, kind: "markdown", seq: 2 },
          },
        ],
      }
    : {}),
});

function Follower({ initial }: { initial: ChatMessage[] }) {
  const [messages, setMessages] = useState(initial);
  useArtifactFollow(messages, true);
  const open = useArtifactPanel((s) => s.open);
  return (
    <div>
      <p data-testid="panel">{open ? open.artifactId : "closed"}</p>
      <button
        type="button"
        onClick={() => setMessages((m) => [message("e1", 100, "trip-plan"), ...m])}
      >
        Load older
      </button>
      <button
        type="button"
        onClick={() => setMessages((m) => [...m, message("e9", 900, "report")])}
      >
        New reply
      </button>
    </div>
  );
}

describe("following the bot's artifacts", () => {
  it("ignores an artifact in an older page and opens one the bot makes now", () => {
    render(<Follower initial={[message("e5", 500), message("e6", 600)]} />);
    fireEvent.click(screen.getByRole("button", { name: "Load older" }));
    expect(screen.getByTestId("panel").textContent).toBe("closed");

    fireEvent.click(screen.getByRole("button", { name: "New reply" }));
    expect(screen.getByTestId("panel").textContent).toBe("report");
  });
});
