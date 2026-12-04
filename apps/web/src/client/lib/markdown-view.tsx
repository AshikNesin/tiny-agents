import { Children, isValidElement, type ComponentProps, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Streamdown } from "streamdown";
import { linkTarget } from "./link-target";
import { MermaidBlock } from "./mermaid-block";

type ParagraphProps = ComponentProps<"p"> & { node?: unknown };

function tagOf(child: ReactNode): string | undefined {
  if (!isValidElement(child)) return undefined;
  const node = (child.props as { node?: { tagName?: string } }).node;
  return node?.tagName;
}

function MarkdownParagraph({ node: _node, children, ...props }: ParagraphProps) {
  const items = Children.toArray(children);
  const tags = items.map(tagOf);
  if (items.length === 1 && tags[0] === "img") return <>{children}</>;
  if (
    items.length === 1 &&
    tags[0] === "code" &&
    isValidElement(items[0]) &&
    "data-block" in (items[0].props as object)
  ) {
    return <>{children}</>;
  }
  if (tags.includes("img")) return <div {...props}>{children}</div>;
  return <p {...props}>{children}</p>;
}

type AnchorProps = ComponentProps<"a"> & { node?: unknown };

function MarkdownAnchor({ node: _node, href, children, ...props }: AnchorProps) {
  if (typeof href !== "string") {
    return (
      <a {...props} href={href}>
        {children}
      </a>
    );
  }
  const target = linkTarget(href, window.location.origin);
  if (target.kind === "internal") {
    return (
      <Link to={target.href} {...props}>
        {children}
      </Link>
    );
  }
  if (target.kind === "external") {
    return (
      <a {...props} href={target.href}>
        {children}
      </a>
    );
  }
  return <span {...props}>{children}</span>;
}

export const markdownComponents = { p: MarkdownParagraph, a: MarkdownAnchor };

const markdownPlugins = { renderers: [{ language: "mermaid", component: MermaidBlock }] };

function MarkdownView({ children, streaming }: { children: string; streaming?: boolean }) {
  return (
    <Streamdown components={markdownComponents} plugins={markdownPlugins} isAnimating={streaming}>
      {children}
    </Streamdown>
  );
}

export function renderMarkdown(children: string, streaming?: boolean) {
  return <MarkdownView streaming={streaming}>{children}</MarkdownView>;
}
