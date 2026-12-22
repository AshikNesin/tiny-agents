import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { definePlugin } from "../../../../packages/plugin/src/index";
import {
  browserLiveViewHint,
  browserPlace,
} from "../../../../apps/web/src/server/api/bots/browser.sessions";
import {
  placeSetting,
  checkPlaceSettings,
} from "../../../../apps/web/src/server/api/options/place-settings";
import { setFeature } from "../../../../apps/web/src/server/api/options/features";
import { appEnv } from "../../../../apps/web/src/server/env";
import type { AppPlugin } from "../../../../apps/web/src/server/plugins";
import { BrowserPlaces } from "../../../../apps/web/src/server/api/bots/browser-place";
import { browserPlaces } from "../../../../apps/web/src/server/api/bots/browser-places";
import { until } from "../../fixtures/until";

const chromiumPath = [
  chromium.executablePath(),
  "/usr/bin/chromium",
  "/usr/bin/google-chrome",
].find((path) => path && existsSync(path));

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  setFeature("sandbox", true);
  setFeature("browser", true);
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function onlyBrowserPlace(env: Record<string, string>) {
  setFeature("browser", true);
  for (const [name, value] of Object.entries({
    BROWSER_PROVIDER: "",
    BROWSER_EXECUTABLE_PATH: "",
    BROWSER_CDP_URL: "",
    SANDBOX_HOST: "",
    ...env,
  })) {
    vi.stubEnv(name, value);
  }
}

describe("where the browser runs", () => {
  it("offers the local, CDP-URL and sandbox places as plugins", () => {
    expect(browserPlaces().map((place) => place.id)).toEqual(["local", "cdp", "sandbox"]);
  });

  it("keeps a headless browser on this server when BROWSER_EXECUTABLE_PATH is set", () => {
    onlyBrowserPlace({ BROWSER_EXECUTABLE_PATH: "/usr/bin/chromium", SANDBOX_HOST: "vm.example" });
    expect(browserLiveViewHint()).toBe(
      "BROWSER_EXECUTABLE_PATH runs a headless browser on this server, so there is nothing to show. Unset it and turn on Sandbox in Settings → Features for a live browser on the sandbox VM.",
    );
  });

  it("uses the sandbox's browser, with a live view, once a sandbox host is set", () => {
    onlyBrowserPlace({ SANDBOX_HOST: "vm.example" });
    setFeature("sandbox", true);
    expect(browserLiveViewHint()).toBeUndefined();
  });

  it("falls back to a headless browser here with no sandbox and no CDP URL", () => {
    onlyBrowserPlace({});
    setFeature("sandbox", false);
    expect(browserLiveViewHint()).toBe(
      "Bots browse headless on this server, so there is nothing to show. For a live browser on the sandbox: Turn on Sandbox in Settings → Features.",
    );
  });

  it("uses a CDP URL when one is set, and says it has no live view here", () => {
    onlyBrowserPlace({ BROWSER_CDP_URL: "ws://chrome.example:9222/devtools/browser/x" });
    expect(browserLiveViewHint()).toBe(
      "The browser runs at a CDP URL, which has no live view here. Open its service's own page to watch it.",
    );
  });

  it("says where on the sandbox its profiles live only when the browser runs there, for the Computer to share", () => {
    onlyBrowserPlace({ SANDBOX_HOST: "vm.example" });
    setFeature("sandbox", true);
    expect(browserPlace(appEnv()).sandboxProfilesDir).toBe("./data/browser-profiles");

    onlyBrowserPlace({ BROWSER_EXECUTABLE_PATH: "/usr/bin/chromium", SANDBOX_HOST: "vm.example" });
    expect(browserPlace(appEnv()).sandboxProfilesDir).toBeUndefined();

    onlyBrowserPlace({
      BROWSER_CDP_URL: "ws://chrome.example:9222/devtools/browser/x",
      SANDBOX_HOST: "vm.example",
    });
    expect(browserPlace(appEnv()).sandboxProfilesDir).toBeUndefined();
  });

  it("names the places on offer when BROWSER_PROVIDER names none of them", () => {
    onlyBrowserPlace({ BROWSER_PROVIDER: "upsy" });
    expect(() => browserLiveViewHint()).toThrow(
      'No plugin offers the browser place "upsy". Offered: local, cdp, sandbox.',
    );
  });

  it("refuses a browser place setting that the core or a sandbox place already has", () => {
    const declaring = (key: string) => ({
      id: "boxed",
      label: "Boxed",
      options: { [key]: { label: key, hint: "" } },
      transport: () => async () => ({}) as never,
    });
    expect(() => checkPlaceSettings({ browser: [declaring("sandboxHost")] })).toThrow(
      "The browser place boxed declares the setting sandboxHost, which a sandbox place already has. Give it another name.",
    );
    expect(() => checkPlaceSettings({ browser: [declaring("browserLocale")] })).toThrow(
      "The browser place boxed declares the setting browserLocale, which the core already has. Give it another name.",
    );
  });

  it("refuses two plugins that offer one browser place", () => {
    const twin = (id: string): AppPlugin =>
      definePlugin({
        id,
        give: [
          BrowserPlaces.give({
            id: "cdp",
            label: "Twin",
            transport: () => async () => ({}) as never,
          }),
        ],
      });
    expect(() => browserPlaces([twin("a"), twin("b")])).toThrow(
      'Two plugins offer the browser place "cdp".',
    );
  });
});

async function headlessShellWithDebugPort(): Promise<string> {
  const profile = mkdtempSync(join(tmpdir(), "browser-place-cdp-"));
  const context = await chromium.launchPersistentContext(profile, {
    ...(existsSync(chromium.executablePath()) ? {} : { executablePath: chromiumPath! }),
    args: ["--no-sandbox", "--remote-debugging-port=0"],
  });
  cleanups.push(async () => {
    await context.close();
    rmSync(profile, { recursive: true, force: true });
  });
  const activePort = join(profile, "DevToolsActivePort");
  const [, port, path] = await until(
    () =>
      existsSync(activePort) &&
      /^(\d+)\n(\/devtools\/browser\/\S+)/.exec(readFileSync(activePort, "utf8")),
    "Chromium's DevToolsActivePort",
  );
  return `ws://127.0.0.1:${port}${path}`;
}

describe.skipIf(!chromiumPath)("the CDP-URL browser place", () => {
  it("drives the browser at BROWSER_CDP_URL", async () => {
    const server: Server = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<title>Remote</title><p>Reached</p>");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    cleanups.push(() => new Promise((resolve) => server.close(resolve)));
    onlyBrowserPlace({ BROWSER_CDP_URL: await headlessShellWithDebugPort() });

    const place = browserPlaces().find((candidate) => candidate.id === "cdp")!;
    const env = appEnv();
    const session = await place.transport(
      { env, setting: placeSetting(place, env) },
      { locale: "en-IN", timezone: "Asia/Kolkata" },
    )("", { viewportWidth: 1024, viewportHeight: 768, allowedPrivateHosts: "localhost" });
    cleanups.push(() => session.close());
    const url = `http://localhost:${(server.address() as AddressInfo).port}/`;

    expect(await session.navigate(url)).toEqual({ url, status: 200, title: "Remote" });
    expect(await session.text!()).toBe("Reached");
  }, 15_000);
});
