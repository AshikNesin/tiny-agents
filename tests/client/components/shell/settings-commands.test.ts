import { describe, expect, it } from "vite-plus/test";
import { settingsCommandGroup } from "@/components/shell/settings-commands";
import { ApiFailure, fakeApi } from "../../fakes/api";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the ⌘K Settings group", () => {
  it("opens each of the owner's sections, and can check for updates", () => {
    const opened: string[] = [];
    const group = settingsCommandGroup(false, (to) => opened.push(to));
    expect(group.heading).toBe("Settings");
    expect(group.items.map((i) => i.label)).toEqual([
      "Account",
      "Notifications",
      "Models",
      "People",
      "Browser",
      "Sandbox",
      "Features",
      "Use from other apps",
      "Plugins",
      "Self-heal",
      "Server",
      "Check for updates",
    ]);
    group.items.find((i) => i.label === "Notifications")!.onSelect();
    expect(opened).toEqual(["/settings/notifications"]);
  });

  it("opens Sandbox settings and finds it by its keywords", () => {
    const opened: string[] = [];
    const group = settingsCommandGroup(false, (to) => opened.push(to));
    const item = group.items.find((i) => i.label === "Sandbox")!;
    expect(item.keywords).toContain("computer");
    expect(item.keywords).toContain("instabox");
    item.onSelect();
    expect(opened).toEqual(["/settings/sandbox"]);
  });

  it("finds T3 Code under Use from other apps and Observability under Server by their keywords", () => {
    const opened: string[] = [];
    const group = settingsCommandGroup(false, (to) => opened.push(to));
    const apps = group.items.find((i) => i.label === "Use from other apps")!;
    expect(apps.keywords).toEqual(
      expect.arrayContaining(["t3", "t3 code", "code", "orchestrator", "token", "sign in"]),
    );
    apps.onSelect();

    const server = group.items.find((i) => i.label === "Server")!;
    expect(server.keywords).toEqual(
      expect.arrayContaining([
        "observability",
        "otel",
        "otlp",
        "opentelemetry",
        "logs",
        "collector",
      ]),
    );
    server.onSelect();

    expect(opened).toEqual(["/settings/mcp", "/settings/server"]);
  });

  it("finds time zone and clock under Account for the owner, not Features", () => {
    const opened: string[] = [];
    const group = settingsCommandGroup(false, (to) => opened.push(to));
    const account = group.items.find((i) => i.label === "Account")!;
    const features = group.items.find((i) => i.label === "Features")!;
    expect(account.keywords).toContain("time zone");
    expect(account.keywords).toContain("clock");
    expect(features.keywords).not.toContain("time zone");
    expect(features.keywords).not.toContain("clock");
    account.onSelect();
    expect(opened).toEqual(["/settings/account"]);
  });

  it("gives a guest only Account, with no update check or owner clock keywords", () => {
    const group = settingsCommandGroup(true, () => undefined);
    expect(group.items.map((i) => i.label)).toEqual(["Account"]);
    expect(group.items[0]!.keywords).not.toContain("time zone");
    expect(group.items[0]!.keywords).not.toContain("clock");
  });

  it("checks for updates, then opens Server even when the server refuses", async () => {
    const api = fakeApi();
    api.post("/system/update/check", () => {
      throw new ApiFailure(409, "An update is already running", "CONFLICT");
    });
    const opened: string[] = [];
    const group = settingsCommandGroup(false, (to) => opened.push(to));
    group.items.find((i) => i.label === "Check for updates")!.onSelect();
    await flush();
    expect(api.sent("POST", "/system/update/check")).toHaveLength(1);
    expect(opened).toEqual(["/settings/server"]);
  });
});
