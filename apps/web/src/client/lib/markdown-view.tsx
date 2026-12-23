import { Children, isValidElement, useContext, type ComponentProps, type ReactNode } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Streamdown, defaultRehypePlugins } from "streamdown";
import { useT3CodeStatus } from "../../core-plugins/t3code/web/public";
import {
  isWebHref,
  parseT3ThreadUri,
  resolveT3ThreadHref,
} from "../../core-plugins/t3code/web/public";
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

function T3ThreadAnchorWithQuery({
  href,
  children,
  ...props
}: Omit<AnchorProps, "node" | "href"> & { href: string }) {
  const baseUrl = useT3CodeStatus().latest?.baseUrl ?? null;
  const resolved = resolveT3ThreadHref(href, baseUrl);
  if (!resolved) return <span {...props}>{children}</span>;
  const external = isWebHref(resolved.href);
  return (
    <a
      {...props}
      href={resolved.href}
      target={external ? "_blank" : undefined}
      rel={external ? "noreferrer" : undefined}
    >
      {children}
    </a>
  );
}

function T3ThreadAnchor({
  href,
  children,
  ...props
}: Omit<AnchorProps, "node" | "href"> & { href: string }) {
  const queryClient = useContext(QueryClientContext);
  if (queryClient) {
    return (
      <T3ThreadAnchorWithQuery {...props} href={href}>
        {children}
      </T3ThreadAnchorWithQuery>
    );
  }
  const resolved = resolveT3ThreadHref(href, null);
  if (!resolved) return <span {...props}>{children}</span>;
  return (
    <a {...props} href={resolved.href}>
      {children}
    </a>
  );
}

function MarkdownAnchor({ node: _node, href, children, ...props }: AnchorProps) {
  if (typeof href !== "string") {
    return (
      <a {...props} href={href}>
        {children}
      </a>
    );
  }
  if (parseT3ThreadUri(href)) {
    return (
      <T3ThreadAnchor {...props} href={href}>
        {children}
      </T3ThreadAnchor>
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

type RehypePlugins = NonNullable<ComponentProps<typeof Streamdown>["rehypePlugins"]>;

function buildRehypePlugins(): RehypePlugins {
  const sanitize = defaultRehypePlugins.sanitize;
  if (!Array.isArray(sanitize)) return Object.values(defaultRehypePlugins);
  const [plugin, schema] = sanitize as [unknown, { protocols?: { href?: string[] } }?];
  const hrefProtocols = schema?.protocols?.href ?? [];
  const extendedSanitize = [
    plugin,
    {
      ...schema,
      protocols: {
        ...schema?.protocols,
        href: [...hrefProtocols, "t3-thread"],
      },
    },
  ] as unknown as RehypePlugins[number];
  return [defaultRehypePlugins.raw, extendedSanitize, defaultRehypePlugins.harden].filter(
    (entry): entry is RehypePlugins[number] => Boolean(entry),
  );
}

const markdownRehypePlugins = buildRehypePlugins();
const markdownPlugins = { renderers: [{ language: "mermaid", component: MermaidBlock }] };

function MarkdownView({ children, streaming }: { children: string; streaming?: boolean }) {
  return (
    <Streamdown
      components={markdownComponents}
      plugins={markdownPlugins}
      rehypePlugins={markdownRehypePlugins}
      isAnimating={streaming}
    >
      {children}
    </Streamdown>
  );
}

export function renderMarkdown(children: string, streaming?: boolean) {
  return <MarkdownView streaming={streaming}>{children}</MarkdownView>;
}
