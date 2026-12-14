const MARKDOWN_LINK = /^\[([^\]]+)\]\((\S+)\)$/;

export interface HandoffLink {
  text: string;
  href: string | null;
}

function webUrl(value: string): string | null {
  if (!URL.canParse(value)) return null;
  const { protocol } = new URL(value);
  return protocol === "http:" || protocol === "https:" ? value : null;
}

export function handoffLink(link: string): HandoffLink {
  const text = link.trim();
  const markdown = MARKDOWN_LINK.exec(text);
  if (markdown) {
    const href = webUrl(markdown[2]!);
    return href ? { text: markdown[1]!, href } : { text, href: null };
  }
  return { text, href: webUrl(text) };
}
