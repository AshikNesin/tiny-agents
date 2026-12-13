import { describe, expect, it } from "vite-plus/test";
import { linkTarget } from "@/lib/link-target";

const APP = "http://localhost:3000";

describe("linkTarget", () => {
  it("routes an app path through the client router", () => {
    expect(linkTarget("/code/t/abc", APP)).toEqual({ kind: "internal", href: "/code/t/abc" });
    expect(linkTarget("/chats/b1?x=1#top", APP)).toEqual({
      kind: "internal",
      href: "/chats/b1?x=1#top",
    });
  });

  it("keeps an absolute http link as an external anchor", () => {
    expect(linkTarget("https://example.com/x", APP)).toEqual({
      kind: "external",
      href: "https://example.com/x",
    });
    expect(linkTarget("http://example.com/x", APP)).toEqual({
      kind: "external",
      href: "http://example.com/x",
    });
  });

  it("treats a protocol-relative URL as external, never as an app path", () => {
    expect(linkTarget("//evil.com/x", APP)).toEqual({ kind: "external", href: "//evil.com/x" });
    expect(linkTarget("//evil.com/x", APP).kind).toBe("external");
  });

  it("never renders a javascript: URL as a link", () => {
    expect(linkTarget("javascript:alert(1)", APP)).toEqual({
      kind: "text",
      href: "javascript:alert(1)",
    });
  });

  it("drops other schemes to text", () => {
    expect(linkTarget("data:text/html,<b>x</b>", APP).kind).toBe("text");
    expect(linkTarget("vbscript:msgbox", APP).kind).toBe("text");
    expect(linkTarget("file:///etc/passwd", APP).kind).toBe("text");
  });

  it("keeps a same-origin absolute URL internal", () => {
    expect(linkTarget(`${APP}/routines`, APP)).toEqual({
      kind: "internal",
      href: "/routines",
    });
  });

  it("treats a backslash-prefixed host as external", () => {
    expect(linkTarget("/\\evil.com", APP).kind).toBe("external");
  });

  it("treats a relative reference as an app path, never a scheme", () => {
    expect(linkTarget("docs/x", APP).kind).toBe("internal");
    expect(linkTarget("not a url at all", APP).kind).toBe("internal");
  });

  it("keeps a mailto link as an external anchor", () => {
    expect(linkTarget("mailto:a@b.example", APP).kind).toBe("external");
  });

  it("keeps a fragment-only link internal so it does not reload the app", () => {
    expect(linkTarget("#section", APP).kind).toBe("internal");
  });
});
