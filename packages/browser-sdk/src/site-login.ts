import type { Cookie, Page } from "playwright-core";
import { alreadyClosed } from "./failures";

export interface LoginCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires?: number;
  httpOnly: boolean;
  secure: boolean;
  sameSite?: "Strict" | "Lax" | "None";
}

export interface SiteLogin {
  site: string;
  cookies: readonly LoginCookie[];
  storage: readonly { origin: string; items: Readonly<Record<string, string>> }[];
}

const BLANK_PAGE_MS = 10_000;

export function belongsTo(site: string, host: string): boolean {
  const name = host.toLowerCase().replace(/^\./, "");
  return name === site || name.endsWith(`.${site}`);
}

const identity = (cookie: Pick<LoginCookie, "name" | "domain" | "path">) =>
  JSON.stringify([cookie.name, cookie.domain, cookie.path]);

async function forget(page: Page, cookies: readonly Cookie[]): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    for (const { name, domain, path } of cookies) {
      await cdp.send("Network.deleteCookies", {
        name,
        domain,
        path,
      });
    }
  } finally {
    await cdp.detach().catch(alreadyClosed("detaching the login session"));
  }
}

async function putStorage(page: Page, storage: SiteLogin["storage"], onlyEmpty: boolean) {
  if (storage.length === 0) return;
  const blank = await page.context().newPage();
  try {
    const cdp = await blank.context().newCDPSession(blank);
    await cdp.send("Network.enable");
    await cdp.send("Network.setBypassServiceWorker", { bypass: true });
    await blank.route("**/*", (route) =>
      route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
    );
    for (const { origin, items } of storage) {
      await blank.goto(origin, { timeout: BLANK_PAGE_MS });
      await blank.evaluate(
        ({ entries, keep }) => {
          if (keep && localStorage.length > 0) return;
          localStorage.clear();
          for (const [key, value] of entries) localStorage.setItem(key, value);
        },
        { entries: Object.entries(items), keep: onlyEmpty },
      );
    }
  } finally {
    await blank.close().catch(alreadyClosed("closing the login page"));
  }
}

async function heldBy(page: Page, site: string): Promise<Cookie[]> {
  const all = await page.context().cookies();
  return all.filter((cookie) => !cookie.partitionKey && belongsTo(site, cookie.domain));
}

export async function replaceLogin(page: Page, login: SiteLogin): Promise<void> {
  await forget(page, await heldBy(page, login.site));
  if (login.cookies.length > 0) await page.context().addCookies([...login.cookies]);
  await putStorage(page, login.storage, false);
}

export async function restoreLogin(page: Page, login: SiteLogin): Promise<void> {
  const held = await heldBy(page, login.site);
  const has = new Set(held.map(identity));
  const lost = login.cookies.filter(
    (cookie) => held.length === 0 || (cookie.expires === undefined && !has.has(identity(cookie))),
  );
  if (lost.length > 0) await page.context().addCookies(lost);
  await putStorage(page, login.storage, true);
}
