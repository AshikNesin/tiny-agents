import React from "react";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { apiClient } from "@groot/shell/lib/api";
import { startApp } from "@/boot";
import { watchFailedRequests } from "@/lib/crash";
import type { CrashReport } from "../../apps/web/src/shared/crash-report";
import { ApiFailure, fakeApi } from "./fakes/api";

const HREF = "https://app.t3.codes/threads/9ed47e88/abc";
const running = { id: "fix1", status: "running", existing: false, href: HREF };

let api: ReturnType<typeof fakeApi>;
let place: HTMLElement;

beforeEach(() => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  api = fakeApi();
  window.history.replaceState(null, "", "/");
  place = document.body.appendChild(document.createElement("div"));
  return () => {
    logged.mockRestore();
    place.remove();
  };
});

const t3 = (ready: boolean) =>
  api.get("/t3code", () => ({ ready, problem: ready ? null : "not_set_up", detail: null }));

function Broken(): React.ReactNode {
  throw new Error("boom");
}

const start = (load: () => Promise<React.ComponentType>) => act(() => startApp(place, load));
const crash = () => start(async () => Broken);
const button = (name: string) => screen.findByRole("button", { name });

describe("the full error screen", () => {
  it("replaces an app that crashes at its root, above every provider", async () => {
    t3(false);
    await crash();
    expect(await screen.findByText("Something went wrong")).toBeInTheDocument();
    expect(await button("Reload")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go home" })).toHaveAttribute("href", "/");
  });

  it("shows when the app's code does not load", async () => {
    t3(false);
    await start(async () => {
      throw new TypeError("Failed to fetch dynamically imported module: /assets/App-a1.js");
    });
    expect(await screen.findByText("This page could not load")).toBeInTheDocument();
    expect(await button("Reload")).toBeInTheDocument();
  });

  it("falls back to plain words when the error screen cannot be drawn either", async () => {
    const Trap = () => {
      throw Object.defineProperty(new Error("boom"), "message", {
        get() {
          throw new Error("trap");
        },
      });
    };
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
    await startApp(place, async () => Trap);
    expect(await screen.findByText("Something went wrong.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Reload the app" })).toHaveAttribute("href", "/");
  });

  it("names a plugin found in the stack, and switches it off for the owner", async () => {
    t3(false);
    api.delete("/owner-plugins/:id/approval", () => {
      throw new ApiFailure(500, "The disk is full", "DISK");
    });
    await start(
      async () =>
        function FromPlugin(): React.ReactNode {
          const error = new Error("boom");
          error.stack =
            "Error: boom\n    at Page (http://localhost/api/v1/owner-plugins/reading/page.js:1:2)";
          throw error;
        },
    );
    expect(await screen.findByText('The plugin "reading" stopped working')).toBeInTheDocument();
    await userEvent.click(await button("Switch off plugin"));
    expect(await screen.findByRole("alert")).toHaveTextContent("The disk is full");
    expect(api.sent("DELETE", "/owner-plugins/reading/approval")).toHaveLength(1);
  });
});

describe("Fix in T3 Code", () => {
  it("sends the crash with its context once, then links to the thread", async () => {
    t3(true);
    const stop = watchFailedRequests();
    api.get("/files", () => {
      throw new ApiFailure(500, "no");
    });
    await expect(apiClient.get("/files", { token: "abc" })).rejects.toThrow("no");
    api.post("/self-heal/reports", () => running);
    await crash();
    await userEvent.click(await button("Fix in T3 Code"));
    expect(await screen.findByRole("link", { name: "Open the thread" })).toHaveAttribute(
      "href",
      HREF,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Sent to T3 Code.");
    expect(screen.queryByRole("button", { name: "Fix in T3 Code" })).toBeNull();
    const sent = api.sent<CrashReport>("POST", "/self-heal/reports");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toMatchObject({
      name: "Error",
      message: "boom",
      path: "/",
      plugin: null,
      requests: [{ method: "GET", path: "/files", status: 500 }],
    });
    expect(sent[0]!.body.componentStack).toContain("Broken");
    stop();
  });

  it("says when T3 Code already has the error", async () => {
    t3(true);
    api.post("/self-heal/reports", () => ({ ...running, existing: true }));
    await crash();
    await userEvent.click(await button("Fix in T3 Code"));
    expect(await screen.findByText(/T3 Code already has this error/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the thread" })).toHaveAttribute("href", HREF);
  });

  it("says why when sending fails, and keeps both ways out", async () => {
    t3(true);
    api.post("/self-heal/reports", () => {
      throw new ApiFailure(424, "Nothing was sent. T3 Code did not answer.", "UPSTREAM");
    });
    await crash();
    await userEvent.click(await button("Fix in T3 Code"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing was sent.");
    expect(await button("Copy details")).toBeInTheDocument();
    expect(await button("Fix in T3 Code")).toBeEnabled();
  });

  it("still offers the fix when T3 Code did not answer last time", async () => {
    api.get("/t3code", () => ({ ready: false, problem: "unreachable", detail: "No answer" }));
    await crash();
    expect(await button("Fix in T3 Code")).toBeEnabled();
  });

  it.each([
    ["T3 Code is not connected", () => ({ ready: false, problem: "not_set_up", detail: null })],
    [
      "the visitor is a guest",
      () => {
        throw new ApiFailure(403, "Owner only");
      },
    ],
    [
      "nobody is signed in",
      () => {
        throw new ApiFailure(401, "Sign in");
      },
    ],
  ])("offers only Copy details when %s", async (_name, reply) => {
    api.get("/t3code", reply);
    await crash();
    await waitFor(() => expect(api.sent("GET", "/t3code")).toHaveLength(1));
    expect(await button("Copy details")).toBeInTheDocument();
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(screen.queryByRole("button", { name: "Fix in T3 Code" })).toBeNull();
  });

  it("copies the details without the address's query", async () => {
    t3(false);
    const user = userEvent.setup();
    vi.stubGlobal("isSecureContext", true);
    window.history.replaceState(null, "", "/storage?token=t0ps3cret#code");
    await crash();
    await user.click(await button("Copy details"));
    expect(await button("Copied")).toBeInTheDocument();
    const text = await navigator.clipboard.readText();
    expect(text).toContain("Error: boom");
    expect(text).toContain("Page: /storage");
    expect(text).not.toContain("t0ps3cret");
  });
});
