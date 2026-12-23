import { describe, expect, it } from "vite-plus/test";
import {
  handoffLink,
  parseT3ThreadUri,
  resolveT3ThreadHref,
} from "../../../apps/web/src/core-plugins/t3code/web/handoff-link";

describe("parseT3ThreadUri", () => {
  it("parses a v2 thread URI and preserves colons in the thread id", () => {
    expect(parseT3ThreadUri("t3-thread://v2/env-1/mcp:launch:abc123")).toEqual({
      environmentId: "env-1",
      threadId: "mcp:launch:abc123",
    });
  });

  it("rejects malformed or non-v2 URIs", () => {
    expect(parseT3ThreadUri("t3-thread://v1/th1")).toBeNull();
    expect(parseT3ThreadUri("t3-thread://v2/only-one")).toBeNull();
    expect(parseT3ThreadUri("t3-thread://v2/env-1/")).toBeNull();
    expect(parseT3ThreadUri("t3-thread://v2//th1")).toBeNull();
    expect(parseT3ThreadUri("t3-thread://v2/env 1/th1")).toBeNull();
    expect(parseT3ThreadUri("https://t3.test/env-1/th1")).toBeNull();
    expect(parseT3ThreadUri("javascript:alert(1)")).toBeNull();
  });
});

describe("resolveT3ThreadHref", () => {
  it("resolves both the web URL and desktop deep link when baseUrl is configured", () => {
    expect(
      resolveT3ThreadHref("t3-thread://v2/env-1/mcp:launch:abc123", "https://t3.example.com/"),
    ).toEqual({
      href: "https://t3.example.com/env-1/mcp%3Alaunch%3Aabc123",
      appHref: "t3code://threads/env-1/mcp%3Alaunch%3Aabc123",
    });
  });

  it("falls back to the desktop deep link when baseUrl is missing or unsafe", () => {
    expect(resolveT3ThreadHref("t3-thread://v2/env-1/mcp:launch:abc123", null)).toEqual({
      href: "t3code://threads/env-1/mcp%3Alaunch%3Aabc123",
      appHref: "t3code://threads/env-1/mcp%3Alaunch%3Aabc123",
    });
    expect(
      resolveT3ThreadHref("t3-thread://v2/env-1/mcp:launch:abc123", "javascript:alert(1)"),
    ).toEqual({
      href: "t3code://threads/env-1/mcp%3Alaunch%3Aabc123",
      appHref: "t3code://threads/env-1/mcp%3Alaunch%3Aabc123",
    });
  });
});

describe("handoffLink", () => {
  it("parses Markdown t3-thread links into web and desktop URLs", () => {
    expect(
      handoffLink("[Fix login](t3-thread://v2/env-1/mcp:launch:abc123)", "https://t3.example.com"),
    ).toEqual({
      text: "Fix login",
      href: "https://t3.example.com/env-1/mcp%3Alaunch%3Aabc123",
      appHref: "t3code://threads/env-1/mcp%3Alaunch%3Aabc123",
    });
  });

  it("falls back to t3code:// when baseUrl is null", () => {
    expect(handoffLink("[Fix login](t3-thread://v2/env-1/mcp:launch:abc123)", null)).toEqual({
      text: "Fix login",
      href: "t3code://threads/env-1/mcp%3Alaunch%3Aabc123",
      appHref: "t3code://threads/env-1/mcp%3Alaunch%3Aabc123",
    });
  });

  it("parses bare t3-thread URIs", () => {
    expect(handoffLink("t3-thread://v2/env-1/thread-42", "https://t3.example.com/app/")).toEqual({
      text: "t3-thread://v2/env-1/thread-42",
      href: "https://t3.example.com/app/env-1/thread-42",
      appHref: "t3code://threads/env-1/thread-42",
    });
  });

  it("keeps normal http/https links clickable with no desktop appHref", () => {
    expect(handoffLink("[Billing tests](https://t3.test/threads/th2)")).toEqual({
      text: "Billing tests",
      href: "https://t3.test/threads/th2",
      appHref: null,
    });
    expect(handoffLink("https://t3.test/threads/th1")).toEqual({
      text: "https://t3.test/threads/th1",
      href: "https://t3.test/threads/th1",
      appHref: null,
    });
  });

  it("rejects unsafe schemes and plain text", () => {
    expect(handoffLink("[open](javascript:alert(1))", "https://t3.example.com")).toEqual({
      text: "[open](javascript:alert(1))",
      href: null,
      appHref: null,
    });
    expect(handoffLink("[bad](t3-thread://v2/only-one)", "https://t3.example.com")).toEqual({
      text: "[bad](t3-thread://v2/only-one)",
      href: null,
      appHref: null,
    });
    expect(handoffLink("thread th3 on the office Mac")).toEqual({
      text: "thread th3 on the office Mac",
      href: null,
      appHref: null,
    });
  });
});
