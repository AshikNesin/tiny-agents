import type { IconComponent } from "../vendor/fluid/lib/icon-context";

export interface CommandMenuItemData {
  value: string;
  label: string;
  action?: string;
  description?: string;
  icon?: IconComponent;
  shortcut?: string;
  keywords?: readonly string[];
  group?: string;
  disabled?: boolean;
  onSelect?: () => void;
}

export interface CommandMenuSection {
  id: string;
  heading: string | null;
  items: CommandMenuItemData[];
  start: number;
}

export function defaultCommandMenuFilter(item: CommandMenuItemData, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = [item.label, item.description ?? "", ...(item.keywords ?? [])]
    .join(" ")
    .toLowerCase();
  return words.every((word) => haystack.includes(word));
}

const BEST_MATCHES_LABEL = "Best matches";

export function sectionRows(
  visible: readonly CommandMenuItemData[],
  suggestions: readonly string[] | undefined,
  suggestionsLabel: string,
  query: string,
): CommandMenuSection[] {
  const sections: CommandMenuSection[] = [];
  const byHeading = new Map<string | null, CommandMenuSection>();
  const suggested = new Set(query === "" ? (suggestions ?? []) : []);
  let index = 0;
  const push = (heading: string | null, id: string, item: CommandMenuItemData) => {
    let section = byHeading.get(heading);
    if (!section) {
      section = { id, heading, items: [], start: 0 };
      byHeading.set(heading, section);
      sections.push(section);
    }
    section.items.push(item);
  };
  if (suggested.size > 0) {
    const pool = new Map(visible.map((item) => [item.value, item]));
    for (const value of suggestions ?? []) {
      const item = pool.get(value);
      if (item) push(suggestionsLabel, "suggestions", item);
    }
  }
  const typed = query.trim().toLowerCase();
  const leads = new Set(
    typed === ""
      ? []
      : visible
          .filter((item) => item.label.toLowerCase().startsWith(typed))
          .map((item) => item.value),
  );
  if (leads.size > 0 && leads.size < visible.length) {
    for (const item of visible) {
      if (leads.has(item.value)) push(BEST_MATCHES_LABEL, "best-matches", item);
    }
  } else {
    leads.clear();
  }
  for (const item of visible) {
    if (suggested.has(item.value) || leads.has(item.value)) continue;
    push(item.group ?? null, item.group ? `group:${item.group}` : "ungrouped", item);
  }
  for (const section of sections) {
    section.start = index;
    index += section.items.length;
  }
  return sections;
}
