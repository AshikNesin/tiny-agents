import type { CSSProperties } from "react";

export const TREE_STYLE = {
  "--trees-bg": "transparent",
  "--trees-fg": "var(--foreground)",
  "--trees-fg-muted": "var(--muted-foreground)",
  "--trees-bg-muted": "var(--muted)",
  "--trees-selected-bg": "var(--muted)",
  "--trees-selected-fg": "var(--foreground)",
  "--trees-accent": "var(--ring)",
  "--trees-focus-ring-color": "var(--ring)",
  "--trees-search-bg": "var(--muted)",
  "--trees-search-fg": "var(--foreground)",
  "--trees-font-size": "12.5px",
  "--trees-font-family": "var(--font-mono)",
  "--trees-border-radius": "6px",
  "--trees-git-added-color-override": "var(--success)",
  "--trees-git-deleted-color-override": "var(--destructive)",
  "--trees-git-modified-color-override": "var(--muted-foreground)",
} as CSSProperties;
