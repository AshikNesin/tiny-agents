import type { Locator, Page } from "playwright-core";
import { survived, waitTimedOut } from "./failures";

const CUE_ID = "__tiny_agents_agent_cue";
const IDLE_MS = 15_000;
const BOX_MS = 1_000;

interface Point {
  x: number;
  y: number;
}

export async function centerOf(locator: Locator): Promise<Point | undefined> {
  await locator.scrollIntoViewIfNeeded({ timeout: BOX_MS }).catch(waitTimedOut);
  const box = await locator.boundingBox({ timeout: BOX_MS }).catch(waitTimedOut);
  return box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : undefined;
}

export async function showAgentCue(page: Page, point?: Point): Promise<void> {
  await page
    .evaluate(drawCue, { id: CUE_ID, point: point ?? null, idleMs: IDLE_MS })
    .catch(survived("drawing the agent cue"));
}

export async function hideAgentCue(page: Page): Promise<void> {
  await page
    .evaluate((id) => document.getElementById(id)?.remove(), CUE_ID)
    .catch(survived("removing the agent cue"));
}

export async function withAgentCueHidden<T>(page: Page, work: () => Promise<T>): Promise<T> {
  await page
    .evaluate(setCueDisplay, { id: CUE_ID, display: "none" })
    .catch(survived("hiding the agent cue"));
  try {
    return await work();
  } finally {
    await page
      .evaluate(setCueDisplay, { id: CUE_ID, display: "" })
      .catch(survived("showing the agent cue again"));
  }
}

function setCueDisplay({ id, display }: { id: string; display: string }) {
  const host = document.getElementById(id);
  if (host) host.style.display = display;
}

function drawCue({ id, point, idleMs }: { id: string; point: Point | null; idleMs: number }) {
  const color = "217,119,87";
  let host = document.getElementById(id);
  if (!host?.shadowRoot) {
    host?.remove();
    host = document.createElement("div");
    host.id = id;
    host.setAttribute("aria-hidden", "true");
    host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647";
    const root = host.attachShadow({ mode: "open" });
    const glow = document.createElement("div");
    glow.style.cssText = `position:absolute;inset:0;box-shadow:inset 0 0 0 3px rgba(${color},0.95),inset 0 0 36px 8px rgba(${color},0.5)`;
    const svg = "http://www.w3.org/2000/svg";
    const cursor = document.createElementNS(svg, "svg");
    cursor.setAttribute("viewBox", "0 0 24 24");
    cursor.style.cssText =
      "position:absolute;left:-4px;top:-2px;width:30px;height:30px;display:none;transition:transform 0.35s ease-out;filter:drop-shadow(0 1px 2px rgba(0,0,0,0.35))";
    const arrow = document.createElementNS(svg, "path");
    arrow.setAttribute("d", "M3 2v17l4.6-4.4 3.2 7 2.8-1.3-3.2-6.8H17z");
    arrow.setAttribute("fill", `rgb(${color})`);
    arrow.setAttribute("stroke", "#fff");
    arrow.setAttribute("stroke-width", "1.5");
    arrow.setAttribute("stroke-linejoin", "round");
    cursor.append(arrow);
    root.append(glow, cursor);
    document.documentElement.append(host);
  }
  const cursor = host.shadowRoot!.lastElementChild as SVGElement;
  if (point) {
    cursor.style.transform = `translate(${point.x}px,${point.y}px)`;
    cursor.style.display = "block";
  }
  const timers = window as unknown as Record<string, number | undefined>;
  clearTimeout(timers[id]);
  const shown = host;
  timers[id] = window.setTimeout(() => shown.remove(), idleMs);
}
