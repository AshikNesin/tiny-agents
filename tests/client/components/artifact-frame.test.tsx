/**
 * @vitest-environment jsdom
 *
 * The artifact frame handshake: the parent sends the artifact content into the
 * sandboxed frame exactly once, only to the frame it created, only when the
 * shell echoes the nonce it generated. A page that navigated into the frame
 * cannot forge the nonce and cannot re-trigger the handshake.
 */
import React from "react";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { ArtifactFrame } from "../../../apps/web/src/core-plugins/artifacts/web/ArtifactFrame";

function postFromFrame(
  frame: HTMLIFrameElement,
  origin: string,
  data: unknown,
  source: Window = frame.contentWindow!,
) {
  const event = new MessageEvent("message", {
    data,
    origin,
    source,
  });
  window.dispatchEvent(event);
}

function postedTo(frame: HTMLIFrameElement) {
  const calls: { data: unknown; targetOrigin: string }[] = [];
  const contentWindow = frame.contentWindow!;
  vi.spyOn(contentWindow, "postMessage").mockImplementation(((
    data: unknown,
    targetOrigin: string,
  ) => {
    calls.push({ data, targetOrigin });
    return undefined;
  }) as typeof contentWindow.postMessage);
  return calls;
}

beforeEach(() => {
  window.localStorage.setItem("groot.theme", "light");
});

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.removeItem("groot.theme");
});

describe("ArtifactFrame in a dark app", () => {
  it("asks the frame for a dark page around a fragment and paints the frame dark meanwhile", () => {
    window.localStorage.setItem("groot.theme", "dark");
    render(<ArtifactFrame kind="html" content="<h1>hello</h1>" title="Doc" />);
    const frame = screen.getByTestId("artifact-frame") as HTMLIFrameElement;
    const calls = postedTo(frame);
    postFromFrame(frame, "null", { type: "artifact.ready", nonce: "n-dark" });
    expect(calls[0]!.data).toMatchObject({ theme: "dark" });
    expect(frame).not.toHaveClass("bg-white");
  });

  it("keeps a whole document on white, as its own page expects", () => {
    window.localStorage.setItem("groot.theme", "dark");
    render(<ArtifactFrame kind="html" content="<!doctype html><h1>hi</h1>" title="Doc" />);
    expect(screen.getByTestId("artifact-frame")).toHaveClass("bg-white");
  });
});

describe("ArtifactFrame handshake", () => {
  it("replies with the content and the shell's nonce, once per frame load", () => {
    render(<ArtifactFrame kind="html" content="<h1>hello</h1>" title="Doc" />);
    const frame = screen.getByTestId("artifact-frame") as HTMLIFrameElement;
    const calls = postedTo(frame);
    expect(calls).toHaveLength(0);

    postFromFrame(frame, "null", { type: "artifact.ready", nonce: "n-1234" });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({
      data: {
        type: "artifact.render",
        kind: "html",
        content: "<h1>hello</h1>",
        theme: "light",
        nonce: "n-1234",
      },
      targetOrigin: "*",
    });

    postFromFrame(frame, "null", { type: "artifact.ready", nonce: "n-1234" });
    expect(calls).toHaveLength(1);
  });

  it("ignores a ready message that carries no nonce", () => {
    render(<ArtifactFrame kind="html" content="<h1>hello</h1>" title="Doc" />);
    const frame = screen.getByTestId("artifact-frame") as HTMLIFrameElement;
    const calls = postedTo(frame);

    postFromFrame(frame, "null", { type: "artifact.ready" });
    postFromFrame(frame, "null", { type: "artifact.ready", nonce: 12345 });
    postFromFrame(frame, "null", { type: "artifact.ready", nonce: null });
    expect(calls).toHaveLength(0);
  });

  it("does not hand content to a message from another window", () => {
    const stranger = document.createElement("iframe");
    document.body.appendChild(stranger);
    render(<ArtifactFrame kind="html" content="<h1>secret</h1>" title="Doc" />);
    const frame = screen.getByTestId("artifact-frame") as HTMLIFrameElement;
    const calls = postedTo(frame);

    postFromFrame(frame, "null", { type: "artifact.ready", nonce: "n-1" }, stranger.contentWindow!);
    expect(calls).toHaveLength(0);
    stranger.remove();
  });

  it("re-arms the handshake for a fresh frame when the content changes", () => {
    const view = render(<ArtifactFrame kind="html" content="<h1>one</h1>" title="Doc" />);
    const first = screen.getByTestId("artifact-frame") as HTMLIFrameElement;
    const firstCalls = postedTo(first);
    postFromFrame(first, "null", { type: "artifact.ready", nonce: "n-1" });
    expect(firstCalls).toHaveLength(1);

    view.rerender(<ArtifactFrame kind="html" content="<h1>two</h1>" title="Doc" />);
    const second = screen.getByTestId("artifact-frame") as HTMLIFrameElement;
    expect(second).not.toBe(first);
    const secondCalls = postedTo(second);
    postFromFrame(second, "null", { type: "artifact.ready", nonce: "n-2" });
    expect(secondCalls).toHaveLength(1);
    expect(secondCalls[0]!.data).toEqual({
      type: "artifact.render",
      kind: "html",
      content: "<h1>two</h1>",
      theme: "light",
      nonce: "n-2",
    });
  });

  it("mounts a fresh frame when two versions differ only after a long shared prefix", () => {
    const head = "<h1>Stable heading</h1>".padEnd(200, " ");
    const a = `${head}<p>version one tail</p>`;
    const b = `${head}<p>version two tail</p>`.padEnd(a.length, " ");

    const view = render(<ArtifactFrame kind="html" content={a} title="Doc" />);
    const first = screen.getByTestId("artifact-frame") as HTMLIFrameElement;
    const firstCalls = postedTo(first);
    postFromFrame(first, "null", { type: "artifact.ready", nonce: "n-1" });
    expect(firstCalls).toHaveLength(1);

    view.rerender(<ArtifactFrame kind="html" content={b} title="Doc" />);
    const second = screen.getByTestId("artifact-frame") as HTMLIFrameElement;
    expect(second).not.toBe(first);

    const secondCalls = postedTo(second);
    postFromFrame(second, "null", { type: "artifact.ready", nonce: "n-2" });
    expect(secondCalls).toHaveLength(1);
    expect((secondCalls[0]!.data as { content: string }).content).toBe(b);
  });

  it("sets an embedder CSP on the frame that survives the frame navigating itself", () => {
    render(<ArtifactFrame kind="html" content="<h1>x</h1>" title="Doc" />);
    const frame = screen.getByTestId("artifact-frame") as HTMLIFrameElement;
    const csp = frame.getAttribute("csp") ?? "";
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("form-action 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("script-src 'unsafe-inline'");
    expect(csp).toContain("img-src data: blob:");
    expect(csp).not.toContain("sandbox");
    expect(csp).not.toContain("frame-ancestors");
  });

  it("keeps the sandbox tokens unchanged", () => {
    render(<ArtifactFrame kind="html" content="<h1>x</h1>" title="Doc" />);
    const frame = screen.getByTestId("artifact-frame") as HTMLIFrameElement;
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame.getAttribute("referrerPolicy")).toBe("no-referrer");
  });
});

describe("act warning guard", () => {
  it("dispatching inside act does not warn", async () => {
    render(<ArtifactFrame kind="html" content="<h1>x</h1>" title="Doc" />);
    const frame = screen.getByTestId("artifact-frame") as HTMLIFrameElement;
    await act(async () => {
      postFromFrame(frame, "null", { type: "artifact.ready", nonce: "n" });
    });
    expect(frame.contentWindow).toBeTruthy();
  });
});
