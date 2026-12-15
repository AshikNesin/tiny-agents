import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vite-plus/test";

const PUBLIC = path.resolve(import.meta.dirname, "../../../../apps/web/public");
const INDEX_HTML = path.resolve(import.meta.dirname, "../../../../apps/web/index.html");

interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose: string;
}

function readManifest() {
  return JSON.parse(readFileSync(path.join(PUBLIC, "manifest.webmanifest"), "utf8")) as {
    id: string;
    name: string;
    short_name: string;
    start_url: string;
    scope: string;
    display: string;
    theme_color: string;
    background_color: string;
    icons: ManifestIcon[];
  };
}

function pngSize(file: string): string {
  const bytes = readFileSync(path.join(PUBLIC, file));
  expect(bytes.subarray(1, 4).toString("ascii")).toBe("PNG");
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
}

type Listener = (event: Record<string, unknown>) => void;

interface FakeClient {
  url: string;
  focused: boolean;
  posted: unknown[];
  focusCalls: number;
  postMessage(message: unknown, options: { transfer: unknown[] }): void;
  focus(): Promise<FakeClient>;
}

function fakeClient(url: string, focused = false): FakeClient {
  return {
    url,
    focused,
    posted: [],
    focusCalls: 0,
    postMessage(message: unknown, _options: { transfer: unknown[] }) {
      this.posted.push(message);
    },
    focus() {
      this.focusCalls += 1;
      return Promise.resolve(this);
    },
  };
}

function loadWorker(clients: FakeClient[]) {
  const listeners = new Map<string, Listener>();
  const opened: string[] = [];
  const shown: Array<{ title: string; options: Record<string, unknown> }> = [];
  const scope = {
    location: { origin: "https://agents.example" },
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    skipWaiting: () => Promise.resolve(),
    clients: {
      claim: () => Promise.resolve(),
      matchAll: () => Promise.resolve(clients),
      openWindow: (url: string) => {
        opened.push(url);
        return Promise.resolve(null);
      },
    },
    registration: {
      showNotification: (title: string, options: Record<string, unknown>) => {
        shown.push({ title, options });
        return Promise.resolve();
      },
      getNotifications: () => Promise.resolve([]),
    },
  };
  vm.runInNewContext(readFileSync(path.join(PUBLIC, "sw.js"), "utf8"), {
    self: scope,
    URL,
    SyntaxError,
  });

  async function fire(type: string, event: Record<string, unknown>) {
    let pending: Promise<unknown> = Promise.resolve();
    listeners.get(type)?.({ ...event, waitUntil: (p: Promise<unknown>) => (pending = p) });
    await pending;
  }

  async function click(notificationPath: unknown) {
    await fire("notificationclick", {
      notification: { data: { path: notificationPath }, close: () => {} },
    });
  }

  return { listeners, opened, shown, fire, click };
}

describe("installable web app", () => {
  it("installs standalone with app colours and icons that exist at their stated size", () => {
    const manifest = readManifest();
    expect(manifest).toMatchObject({
      id: "/",
      name: "tiny-agents",
      short_name: "tiny-agents",
      start_url: "/",
      scope: "/",
      display: "standalone",
      theme_color: "#0e0e0e",
      background_color: "#0e0e0e",
    });
    const pngs = manifest.icons.filter((icon) => icon.type === "image/png");
    for (const icon of pngs) expect(pngSize(icon.src.slice(1))).toBe(icon.sizes);
    expect(pngs.filter((icon) => icon.purpose === "maskable").map((icon) => icon.sizes)).toEqual([
      "192x192",
      "512x512",
    ]);
    expect(pngs.filter((icon) => icon.purpose === "any").map((icon) => icon.sizes)).toEqual([
      "192x192",
      "512x512",
    ]);
    expect(pngSize("apple-touch-icon.png")).toBe("180x180");
  });

  it("declares the iOS and theme-colour tags and lets content run under the notch", () => {
    const html = readFileSync(INDEX_HTML, "utf8");
    expect(html).toContain("viewport-fit=cover");
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
    expect(html).toContain('<meta name="apple-mobile-web-app-capable" content="yes" />');
    expect(html).toContain(
      '<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />',
    );
    expect(html).toContain(
      '<meta name="theme-color" content="#0e0e0e" media="(prefers-color-scheme: dark)" />',
    );
  });

  it("never answers a fetch, so API calls, streams and new deploys always hit the network", () => {
    const worker = loadWorker([]);
    expect([...worker.listeners.keys()].sort()).toEqual([
      "activate",
      "install",
      "notificationclick",
      "push",
    ]);
  });

  it("shows a pushed notification that remembers the page it points at", async () => {
    const worker = loadWorker([]);
    await worker.fire("push", {
      data: {
        json: () => ({
          v: 1,
          kind: "show",
          tag: "t1",
          title: "Approve?",
          message: "Run tests",
          path: "/tasks/42",
        }),
      },
    });
    expect(worker.shown).toEqual([
      {
        title: "Approve?",
        options: {
          body: "Run tests",
          tag: "t1",
          icon: "/icon-192.png",
          badge: "/icon-192.png",
          data: { path: "/tasks/42" },
        },
      },
    ]);
  });

  it("routes a click to the open window instead of reloading it", async () => {
    const background = fakeClient("https://agents.example/");
    const focused = fakeClient("https://agents.example/chats", true);
    const worker = loadWorker([fakeClient("https://other.example/"), background, focused]);
    await worker.click("/tasks/42");
    expect(focused.posted).toEqual([{ type: "tiny-agents:navigate", path: "/tasks/42" }]);
    expect(focused.focusCalls).toBe(1);
    expect(background.posted).toEqual([]);
    expect(worker.opened).toEqual([]);
  });

  it("opens a new window when the app is closed, and never leaves the app's origin", async () => {
    const worker = loadWorker([]);
    await worker.click("/tasks/42");
    await worker.click("https://evil.example/");
    await worker.click("//evil.example/");
    expect(worker.opened).toEqual([
      "https://agents.example/tasks/42",
      "https://agents.example/",
      "https://agents.example/",
    ]);
  });
});
