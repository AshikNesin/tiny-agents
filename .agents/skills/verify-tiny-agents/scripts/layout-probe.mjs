/**
 * The layout scan's page list and its in-page probe (journeys/layout.mjs).
 *
 * The page list comes from the client router (`apps/web/src/client/App.tsx`),
 * the pages plugins give (`*.web.tsx` and `plugins/<id>/web.tsx` under `apps/web/src`)
 * and the settings sections (`apps/web/src/client/pages/settings/sections.ts`),
 * so a new page or section is scanned without editing this file.
 * tests/client/layout-pages.test.ts holds the derivation to `appRoutes`.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export const VIEWPORTS = {
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1280, height: 800 } },
};

const SIGNED_OUT = new Set(["/", "/login", "/setup"]);

export function routePaths(appSource) {
  return [...new Set([...appSource.matchAll(/\bpath:\s*"([^"]+)"/g)].map((m) => m[1]))];
}

export function pluginPagePaths(webSource) {
  return [...webSource.matchAll(/\bpaths:\s*\[([^\]]*)\]/g)].flatMap((m) =>
    [...m[1].matchAll(/"([^"]+)"/g)].map((quoted) => quoted[1]),
  );
}

function pluginPageSources(repo) {
  const src = path.join(repo, "apps/web/src");
  return readdirSync(src, { recursive: true })
    .map(String)
    .filter((file) => file.endsWith(".web.tsx") || /^plugins\/[^/]+\/web\.tsx$/.test(file))
    .map((file) => readFileSync(path.join(src, file), "utf8"));
}

export function sectionIds(sectionsSource) {
  return [...new Set([...sectionsSource.matchAll(/\bid: "([a-z-]+)"/g)].map((m) => m[1]))];
}

/**
 * Every page to visit: static routes as they are, a route with params only when
 * `filled` maps it to a concrete path (a seeded row), and every settings section.
 */
export function layoutPages(repo, filled = {}) {
  const app = readFileSync(path.join(repo, "apps/web/src/client/App.tsx"), "utf8");
  const sections = readFileSync(
    path.join(repo, "apps/web/src/client/pages/settings/sections.ts"),
    "utf8",
  );
  const pages = [];
  const routes = [
    ...new Set([...routePaths(app), ...pluginPageSources(repo).flatMap(pluginPagePaths)]),
  ];
  for (const route of routes) {
    if (SIGNED_OUT.has(route) || route.includes("*")) continue;
    if (!route.includes(":")) pages.push(route);
    else if (filled[route]) pages.push(filled[route]);
  }
  for (const id of sectionIds(sections)) pages.push(`/settings/${id}`);
  return pages;
}

/**
 * Runs in the page (page.evaluate): serialised as source, so it must not close
 * over anything outside itself.
 */
export function probe() {
  const vw = document.documentElement.clientWidth;
  const found = {
    pageOverflow: [],
    wide: [],
    offscreen: [],
    sidewaysRegion: [],
    clippedText: [],
    unnamed: [],
    tallScroller: [],
  };
  const describe = (el) => {
    const id = el.id ? `#${el.id}` : "";
    const testId = el.getAttribute("data-testid");
    const tid = testId ? `[data-testid=${testId}]` : "";
    const name = (el.getAttribute("aria-label") || el.textContent || "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 40);
    return `${el.tagName.toLowerCase()}${id}${tid} "${name}"`;
  };
  const hidden = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (n.inert || n.getAttribute("aria-hidden") === "true") return true;
      const s = getComputedStyle(n);
      if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) return true;
    }
    return false;
  };
  const scrollAncestor = (el) => {
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      if (n === document.documentElement) break;
      const ox = getComputedStyle(n).overflowX;
      if (ox === "auto" || ox === "scroll") return "scroll";
      if (ox === "hidden" || ox === "clip") return "clip";
    }
    return null;
  };

  const overflow = document.documentElement.scrollWidth - vw;
  if (overflow > 1) found.pageOverflow.push(`the page scrolls ${overflow}px sideways`);

  const INTERACTIVE =
    "a[href],button,input,select,textarea,[role=button],[role=tab],[role=link],[tabindex]:not([tabindex='-1'])";
  for (const el of document.body.querySelectorAll("*")) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.right <= vw + 1 && r.left >= -1) continue;
    if (hidden(el)) continue;
    const ancestor = scrollAncestor(el);
    if (ancestor === null && r.width > vw + 1 && !el.querySelector("*:not(:empty)"))
      found.wide.push(`${describe(el)} is ${Math.round(r.width)}px wide`);
    if (el.matches(INTERACTIVE) && ancestor !== "scroll") {
      const where = r.left >= vw || r.right <= 0 ? "offscreen" : "partly offscreen";
      found.offscreen.push(
        `${describe(el)} ${where} at x=${Math.round(r.left)}..${Math.round(r.right)}`,
      );
    }
  }

  for (const el of document.body.querySelectorAll("*")) {
    const ox = getComputedStyle(el).overflowX;
    if (ox !== "auto" && ox !== "scroll") continue;
    const r = el.getBoundingClientRect();
    if (
      el.scrollWidth > el.clientWidth + 1 &&
      r.width >= 0.9 * vw &&
      el.querySelector("h1,h2,[role=heading]")
    )
      found.sidewaysRegion.push(
        `${describe(el)} scrolls sideways (${el.scrollWidth}px of content in ${el.clientWidth}px)`,
      );
  }

  for (const el of document.body.querySelectorAll("p,span,h1,h2,h3,h4,div,a,li,td")) {
    const text = [...el.childNodes].some(
      (n) => n.nodeType === 3 && n.textContent.trim().length > 15,
    );
    if (!text) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1 || hidden(el)) continue;
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.textOverflow === "ellipsis" || Number(s.webkitLineClamp) > 0) break;
      if (s.overflowX === "hidden" || s.overflowX === "clip") {
        const over = Math.round(r.left + el.scrollWidth - n.getBoundingClientRect().right);
        if (over > 2)
          found.clippedText.push(
            `${describe(el)} is cut off ${over}px by ${n.tagName.toLowerCase()} with no ellipsis`,
          );
        break;
      }
    }
  }

  const named = (el) => {
    if (el.getAttribute("aria-label")?.trim()) return true;
    const labelledBy = el.getAttribute("aria-labelledby");
    if (
      labelledBy &&
      labelledBy.split(/\s+/).some((id) => document.getElementById(id)?.textContent.trim())
    )
      return true;
    if (el.getAttribute("title")?.trim()) return true;
    if (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent.trim())
      return true;
    if (el.closest("label")?.textContent.trim()) return true;
    if (["INPUT", "TEXTAREA"].includes(el.tagName) && el.getAttribute("placeholder")?.trim())
      return true;
    if (el.tagName === "INPUT" && ["submit", "button", "reset"].includes(el.type) && el.value)
      return true;
    if (el.textContent.trim()) return true;
    return [...el.querySelectorAll("img[alt],svg[aria-label],[aria-label]")].some((c) =>
      (c.getAttribute("alt") || c.getAttribute("aria-label") || "").trim(),
    );
  };
  for (const el of document.body.querySelectorAll(
    "a[href],button,input:not([type=hidden]),select,textarea,[role=button],[role=tab],[role=switch],[role=checkbox],[role=combobox],[role=menuitem]",
  )) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || hidden(el)) continue;
    if (!named(el)) found.unnamed.push(`${describe(el)} has no accessible name`);
  }

  for (const el of document.querySelectorAll('[data-slot="message-scroller-viewport"]')) {
    const height = el.getBoundingClientRect().height;
    if (height > window.innerHeight + 1)
      found.tallScroller.push(
        `the message list is ${Math.round(height)}px tall in a ${window.innerHeight}px window`,
      );
  }

  for (const key of Object.keys(found)) found[key] = [...new Set(found[key])];
  return found;
}

export const CHECKS = {
  pageOverflow: "page scrolls sideways",
  wide: "element wider than the viewport",
  offscreen: "control offscreen, not in a scroll container",
  sidewaysRegion: "region scrolls sideways",
  clippedText: "text clipped with no ellipsis or line clamp",
  unnamed: "control without an accessible name",
  tallScroller:
    "message list grows past the window, so the page scrolls instead and the composer leaves the screen",
};
