const REF = /^(?:f\d+)?e\d+$/;
const CLICKABLE = ["button", "link", "menuitem", "tab", "checkbox", "radio", "option"];

const quoted = (text: string) => JSON.stringify(text);

export function openScript(address: string): string {
  const url = address.includes("://") ? address : `https://${address}`;
  return `await page.goto(${quoted(url)}); return page.snapshot({ interactive: true });`;
}

export function snapshotScript(query: string | undefined): string {
  return `return page.snapshot(${query ? `{ query: ${quoted(query)} }` : ""});`;
}

export function clickScript(target: string): string {
  if (REF.test(target)) return `await page.ref(${quoted(target)}).click();`;
  return `const name = ${quoted(target)};
for (const role of ${JSON.stringify(CLICKABLE)}) {
  const found = page.getByRole(role, { name });
  if ((await found.count()) > 0) { await found.first().click(); return; }
}
await page.getByText(name).first().click();`;
}

export function typeScript(target: string, text: string, enter: boolean): string {
  const press = enter ? `\nawait page.keyboard.press("Enter");` : "";
  if (REF.test(target)) return `await page.ref(${quoted(target)}).fill(${quoted(text)});${press}`;
  return `const name = ${quoted(target)};
let field = page.getByLabel(name);
if ((await field.count()) === 0) field = page.getByPlaceholder(name);
await field.first().fill(${quoted(text)});${press}`;
}

export const SHOT_SCRIPT = "await page.screenshot();";
