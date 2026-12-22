import { siteOf } from "./cdp-rules.js";

const GONE = 404;
const SEND_AFTER_MS = 3_000;
const MOST_STORAGE_CHARS = 500_000;
const SAME_SITE = { no_restriction: "None", lax: "Lax", strict: "Strict" };

const belongsTo = (site, host) => host === site || host.endsWith(`.${site}`);
const couldNotRead = () => [];

const hostOf = (url) => {
  const { protocol, hostname } = new URL(url || "about:blank");
  return /^https?:$/.test(protocol) ? hostname : "";
};

export async function siteToCopy(url) {
  const host = hostOf(url);
  if (!host) return "";
  const cookies = await chrome.cookies.getAll({ url });
  const domains = cookies.map((cookie) => siteOf(cookie.domain));
  return [host, ...domains].reduce((best, next) => (next.length < best.length ? next : best));
}

const copied = (cookie) => ({
  name: cookie.name,
  value: cookie.value,
  domain: cookie.domain,
  path: cookie.path,
  httpOnly: cookie.httpOnly,
  secure: cookie.secure,
  ...(cookie.expirationDate ? { expires: cookie.expirationDate } : {}),
  ...(SAME_SITE[cookie.sameSite] ? { sameSite: SAME_SITE[cookie.sameSite] } : {}),
});

async function storageOf(site) {
  const tabs = await chrome.tabs.query({ url: ["http://*/*", "https://*/*"], discarded: false });
  const read = await Promise.all(
    tabs
      .filter((tab) => belongsTo(site, hostOf(tab.url)))
      .map((tab) =>
        chrome.scripting
          .executeScript({
            target: { tabId: tab.id },
            func: () => ({ origin: location.origin, items: { ...localStorage } }),
          })
          .catch(couldNotRead),
      ),
  );
  const byOrigin = new Map();
  for (const { result } of read.flat()) {
    if (!result || !belongsTo(site, hostOf(result.origin))) continue;
    if (JSON.stringify(result.items).length > MOST_STORAGE_CHARS) continue;
    byOrigin.set(result.origin, result);
  }
  return [...byOrigin.values()];
}

export function createLogins({ post, sites, save, onProblem }) {
  const waiting = new Set();
  let timer;

  async function send(site, starts) {
    const cookies = await chrome.cookies.getAll({ domain: site });
    await post("copy-login", {
      site,
      starts,
      cookies: cookies.map(copied),
      storage: await storageOf(site),
    });
  }

  const remember = () => chrome.storage.session.set({ waiting: [...waiting] });

  async function flush() {
    timer = undefined;
    for (const site of [...waiting]) {
      waiting.delete(site);
      if (!sites().includes(site)) continue;
      try {
        await send(site, false);
        onProblem("");
      } catch (error) {
        if (error.status === GONE) await save(sites().filter((one) => one !== site));
        else {
          waiting.add(site);
          onProblem(`Could not copy ${site}: ${error.message}`);
        }
      }
    }
    await remember();
  }

  const later = (site) => {
    waiting.add(site);
    void remember();
    timer ??= setTimeout(() => void flush(), SEND_AFTER_MS);
  };

  const changedAt = (host) => {
    for (const site of sites()) if (belongsTo(site, host)) later(site);
  };

  return {
    async add(site) {
      await send(site, true);
      if (!sites().includes(site)) await save([...sites(), site]);
    },
    async remove(site) {
      await post("forget-login", { site });
      await save(sites().filter((one) => one !== site));
    },
    cookieChanged: ({ cookie }) => changedAt(siteOf(cookie.domain)),
    tabLoaded: (_id, { status }, tab) => {
      if (status === "complete") changedAt(hostOf(tab.url));
    },
    async resume() {
      const left = await chrome.storage.session.get({ waiting: [] });
      left.waiting.forEach(later);
    },
    sendAll: () => sites().forEach(later),
    retry: () => {
      if (waiting.size > 0) void flush();
    },
  };
}
