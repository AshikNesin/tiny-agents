export function truncated(text: string, max: number): string {
  return text.length > max
    ? `${text.slice(0, max)}\n… (${text.length - max} more characters)`
    : text;
}

const attribute = (value: string) => value.replace(/["<>&\r\n]/g, "_");

export function fence(
  tag: string,
  body: string,
  attributes: Readonly<Record<string, string | true>> = {},
): string {
  const head = Object.entries(attributes)
    .map(([name, value]) => (value === true ? ` ${name}` : ` ${name}="${attribute(value)}"`))
    .join("");
  const safe = body.replace(new RegExp(`<(/?)${tag}`, "gi"), `<$1${tag}\u200b`);
  return `<${tag}${head}>\n${safe}\n</${tag}>`;
}
