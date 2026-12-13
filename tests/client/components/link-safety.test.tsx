/**
 * @vitest-environment jsdom
 *
 * The link surfaces that render model-controlled URLs: markdown anchors and
 * tool source links. Both go through linkTarget, so a javascript: URL or a
 * protocol-relative URL can never become an anchor the browser will follow.
 */
import React from "react";
import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vite-plus/test";
import { markdownComponents } from "@/lib/markdown-view";
import { ToolRow } from "@/components/chat-message/ToolRow";
import { NO_TOOL_LABELS } from "@/lib/tool-call-text";
import type { ChatToolCall } from "@/lib/chat-types";

const A = markdownComponents.a!;

function callWithSources(sources: { url: string; title: string }[]): ChatToolCall {
  return {
    id: "t1",
    name: "web_search",
    args: { query: "tiny-agents" },
    status: "done",
    output: "[]",
    sources,
  };
}

describe("MarkdownAnchor", () => {
  it("routes an app path through react-router and never an external href", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/"]}>
        <A href="/code/t/abc">thread</A>
      </MemoryRouter>,
    );
    const anchor = container.querySelector("a");
    expect(anchor?.getAttribute("href")).toBe("/code/t/abc");
  });

  it("keeps an external http link a plain anchor", () => {
    const { container } = render(
      <MemoryRouter>
        <A href="https://example.com/x">web</A>
      </MemoryRouter>,
    );
    const anchor = container.querySelector("a");
    expect(anchor?.getAttribute("href")).toBe("https://example.com/x");
  });

  it("renders a javascript: link as text, not an anchor", () => {
    const { container } = render(
      <MemoryRouter>
        <A href="javascript:alert(document.domain)">click</A>
      </MemoryRouter>,
    );
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toContain("click");
  });

  it("renders a protocol-relative link as an external anchor, not an app path", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/"]}>
        <A href="//evil.com/x">continue</A>
      </MemoryRouter>,
    );
    const anchor = container.querySelector("a");
    expect(anchor?.getAttribute("href")).toBe("//evil.com/x");
  });

  it("renders a data: link as text", () => {
    const { container } = render(
      <MemoryRouter>
        <A href="data:text/html,<script>alert(1)</script>">doc</A>
      </MemoryRouter>,
    );
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toContain("doc");
  });
});

describe("ToolRow sources", () => {
  async function openRow(sources: { url: string; title: string }[]) {
    const view = render(
      <ToolRow call={callWithSources(sources)} labels={NO_TOOL_LABELS} botName="Chief" />,
    );
    await userEvent.click(view.getByRole("button", { name: /web search/i }));
    return view;
  }

  it("links an https source with rel=noreferrer", async () => {
    const { container } = await openRow([{ url: "https://example.com/a", title: "Example" }]);
    const anchor = container.querySelector("a");
    expect(anchor?.getAttribute("href")).toBe("https://example.com/a");
    expect(anchor?.getAttribute("rel")).toBe("noreferrer");
    expect(anchor?.getAttribute("target")).toBe("_blank");
    expect(anchor?.textContent).toContain("Example");
  });

  it("renders a javascript: source URL as text with no anchor", async () => {
    const { container } = await openRow([
      { url: "javascript:alert(document.domain)", title: "Evil source" },
    ]);
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toContain("Evil source");
    expect(container.textContent).not.toContain("javascript:");
  });

  it("renders a data: source URL as text with no anchor", async () => {
    const { container } = await openRow([
      { url: "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==", title: "Payload" },
    ]);
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toContain("Payload");
  });

  it("renders a protocol-relative source URL as an external link", async () => {
    const { container } = await openRow([{ url: "//evil.example/x", title: "Off-site" }]);
    const anchor = container.querySelector("a");
    expect(anchor?.getAttribute("href")).toBe("//evil.example/x");
    expect(anchor?.getAttribute("rel")).toBe("noreferrer");
  });

  it("keeps a second valid link when the first source is unsafe", async () => {
    const { container } = await openRow([
      { url: "javascript:alert(1)", title: "Evil" },
      { url: "https://example.com/b", title: "Good" },
    ]);
    const anchors = container.querySelectorAll("a");
    expect(anchors).toHaveLength(1);
    expect(anchors[0]?.getAttribute("href")).toBe("https://example.com/b");
  });
});
