import type { Locator, Page } from "playwright-core";
import { describeActionFailure, metInTime, notOnPage } from "./failures";
import { assertRefShape } from "./guard";
import { tidyText } from "./snapshot";

type Match = { exact?: boolean };

export type LocatorTarget = (
  | { ref: string }
  | ({ role: string; name?: string } & Match)
  | ({ text: string } & Match)
  | ({ label: string } & Match)
  | ({ placeholder: string } & Match)
  | { css: string }
) & { within?: LocatorTarget; nth?: number };

export type LocatorAction =
  | { do: "fill"; value: string }
  | { do: "select"; value: string }
  | { do: "check"; checked: boolean }
  | { do: "text" }
  | { do: "count" }
  | { do: "wait"; state: "visible" | "hidden"; timeoutMs: number };

const ACTION_TIMEOUT_MS = 15_000;
const TEXT_LIMIT = 20_000;

type Root = Pick<Page, "getByRole" | "getByText" | "getByLabel" | "getByPlaceholder" | "locator">;

function within(root: Root, target: LocatorTarget): Locator {
  const exact = "exact" in target && target.exact ? { exact: true } : {};
  if ("role" in target) {
    const role = target.role as Parameters<Page["getByRole"]>[0];
    return root.getByRole(role, target.name === undefined ? {} : { name: target.name, ...exact });
  }
  if ("text" in target) return root.getByText(target.text, exact);
  if ("label" in target) return root.getByLabel(target.label, exact);
  if ("placeholder" in target) return root.getByPlaceholder(target.placeholder, exact);
  if ("css" in target) return root.locator(target.css);
  throw new Error("A locator needs a ref, role, text, label, placeholder or css.");
}

export function locatorOf(page: Page, target: LocatorTarget): Locator {
  let found: Locator;
  if ("ref" in target) {
    assertRefShape(target.ref);
    found = page.getByRef(target.ref);
  } else {
    found = within(target.within ? locatorOf(page, target.within) : page, target);
  }
  if (target.nth === undefined) return found;
  return target.nth < 0 ? found.last() : found.nth(target.nth);
}

export function describeTarget(target: LocatorTarget): string {
  const quoted = (text: string) => `"${text.length > 60 ? `${text.slice(0, 60)}…` : text}"`;
  let label: string;
  if ("ref" in target) label = target.ref;
  else if ("role" in target)
    label = target.name === undefined ? target.role : `${target.role} ${quoted(target.name)}`;
  else if ("text" in target) label = `text ${quoted(target.text)}`;
  else if ("label" in target) label = `label ${quoted(target.label)}`;
  else if ("placeholder" in target) label = `placeholder ${quoted(target.placeholder)}`;
  else label = `css ${quoted(target.css)}`;
  if (target.nth !== undefined) label += target.nth < 0 ? " (last)" : ` (#${target.nth})`;
  return target.within ? `${label} in ${describeTarget(target.within)}` : label;
}

export async function present(page: Page, target: LocatorTarget): Promise<Locator> {
  const locator = locatorOf(page, target);
  if ((await locator.count()) === 0) throw notOnPage(describeTarget(target), "ref" in target);
  return locator;
}

export async function explained<T>(label: string, action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    throw describeActionFailure(label, error);
  }
}

export async function actOn(page: Page, target: LocatorTarget, action: LocatorAction) {
  const label = describeTarget(target);
  if (action.do === "count") return locatorOf(page, target).count();
  if (action.do === "wait") {
    const locator = locatorOf(page, target);
    return metInTime(
      (target.nth === undefined ? locator.first() : locator).waitFor({
        state: action.state,
        timeout: action.timeoutMs,
      }),
    );
  }
  const locator = await present(page, target);
  const timeout = { timeout: ACTION_TIMEOUT_MS };
  return explained(label, async () => {
    if (action.do === "text") {
      const text = tidyText(await locator.innerText(timeout));
      return text.length > TEXT_LIMIT ? `${text.slice(0, TEXT_LIMIT)}…` : text;
    }
    if (action.do === "fill") return void (await locator.fill(action.value, timeout));
    if (action.do === "select") return void (await locator.selectOption(action.value, timeout));
    return void (await locator.setChecked(action.checked, timeout));
  });
}
