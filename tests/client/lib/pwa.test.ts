import { afterEach, describe, expect, it } from "vite-plus/test";
import {
  inAppPath,
  onNotificationNavigate,
  syncThemeColor,
} from "../../../apps/web/src/client/lib/pwa";

function themeColors() {
  return [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map(
    (meta) => ({
      content: meta.content,
      media: meta.getAttribute("media"),
    }),
  );
}

describe("pwa", () => {
  afterEach(() => {
    document.head.innerHTML = "";
  });

  it("paints the status bar with the theme the app picked, not the OS", () => {
    document.head.innerHTML = `
      <meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />
      <meta name="theme-color" content="#0e0e0e" media="(prefers-color-scheme: dark)" />`;
    syncThemeColor("light");
    expect(themeColors()).toEqual([{ content: "#ffffff", media: null }]);
    syncThemeColor("dark");
    expect(themeColors()).toEqual([{ content: "#0e0e0e", media: null }]);
  });

  it("only follows notification links inside the app", () => {
    expect(inAppPath("/tasks/42?tab=log")).toBe("/tasks/42?tab=log");
    expect(inAppPath("https://evil.example/")).toBeNull();
    expect(inAppPath("//evil.example/")).toBeNull();
    expect(inAppPath("/\\evil.example")).toBeNull();
    expect(inAppPath(42)).toBeNull();
  });

  it("navigates when the service worker forwards a notification click", () => {
    const target = new EventTarget();
    Object.defineProperty(navigator, "serviceWorker", { value: target, configurable: true });
    const visited: string[] = [];
    const stop = onNotificationNavigate((path) => visited.push(path));
    const send = (data: unknown) => target.dispatchEvent(new MessageEvent("message", { data }));
    send({ type: "tiny-agents:navigate", path: "/tasks/42" });
    send({ type: "tiny-agents:navigate", path: "https://evil.example/" });
    send({ type: "other", path: "/x" });
    stop();
    send({ type: "tiny-agents:navigate", path: "/after-stop" });
    expect(visited).toEqual(["/tasks/42"]);
    Reflect.deleteProperty(navigator, "serviceWorker");
  });
});
