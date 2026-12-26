import type { ComponentType } from "react";
import type { LucideProps } from "lucide-react";
import type { Gift, WebPlugin } from "@tiny-agents/plugin/web";
import { containedCard, containedIcon, containedPage } from "../components/PluginBoundary";
import {
  BotSections,
  ChatHeaderActions,
  ComposerActions,
  ComposerControls,
  MessageActions,
  Nav,
  Pages,
  SettingsCards,
  SettingsSections,
  ShellBars,
  ToolCards,
} from "./web-slots";

type Fields = Readonly<Record<string, unknown>>;

const COMPONENT_OBJECTS: ReadonlySet<unknown> = new Set([
  Symbol.for("react.memo"),
  Symbol.for("react.forward_ref"),
  Symbol.for("react.lazy"),
]);

const PAGE_PATH = /^\/([^/:*?#%\s]+)(\/|$)/;
const LINK = /^(\/|https?:\/\/)/;
const SECTION_ID = /^[a-z][a-z0-9-]*$/;
const KEPT_BY_THE_APP: ReadonlySet<string> = new Set(["settings", "login", "setup", "connect"]);

function isComponent<Props>(value: unknown): value is ComponentType<Props> {
  if (typeof value === "function") return true;
  return (
    typeof value === "object" &&
    value !== null &&
    COMPONENT_OBJECTS.has((value as { $$typeof?: unknown }).$$typeof)
  );
}

function fieldsOf(value: unknown, what: string): Fields {
  if (typeof value !== "object" || value === null) throw new Error(`${what} must be an object.`);
  return value as Fields;
}

function textOf(value: unknown, what: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${what} must be text.`);
  return value;
}

function pagePath(value: unknown): string {
  const first = typeof value === "string" ? PAGE_PATH.exec(value)?.[1] : undefined;
  if (first === undefined || KEPT_BY_THE_APP.has(first.toLowerCase())) {
    throw new Error(
      `Pages.give: the path "${String(value)}" must start with a name of the plugin's own, such as "/bookmarks".`,
    );
  }
  return value as string;
}

function checkedNav(plugin: string, value: unknown): Fields {
  const item = fieldsOf(value, "What Nav.give gets");
  const to = textOf(item.to, 'Nav.give: "to"');
  if (!LINK.test(to)) throw new Error(`Nav.give: "to" must start with "/", not "${to}".`);
  return {
    ...item,
    ...shared(plugin, item),
    label: textOf(item.label, "Nav.give: label"),
    to,
  };
}

function checkedPage(plugin: string, value: unknown): Fields {
  const { paths, page } = fieldsOf(value, "What Pages.give gets");
  if (!Array.isArray(paths)) throw new Error("Pages.give: paths must be a list.");
  if (!isComponent(page)) throw new Error("Pages.give: page must be a component.");
  return { paths: paths.map(pagePath), page: containedPage(plugin, page) };
}

function checkedSection(plugin: string, value: unknown): Fields {
  const section = fieldsOf(value, "What SettingsSections.give gets");
  const id = textOf(section.id, "SettingsSections.give: id");
  if (!SECTION_ID.test(id)) {
    throw new Error(`SettingsSections.give: the id "${id}" must be lowercase letters and dashes.`);
  }
  if (!isComponent(section.card)) {
    throw new Error("SettingsSections.give: card must be a component.");
  }
  return {
    ...section,
    ...shared(plugin, section),
    id,
    label: textOf(section.label, "SettingsSections.give: label"),
    card: containedCard(plugin, section.card),
  };
}

function checkedSettingsCard(plugin: string, value: unknown): Fields {
  const { section, card } = fieldsOf(value, "What SettingsCards.give gets");
  if (!isComponent(card)) throw new Error("SettingsCards.give: card must be a component.");
  return {
    section: textOf(section, "SettingsCards.give: section"),
    card: containedCard(plugin, card),
  };
}

function checkedCard(slot: string) {
  return (plugin: string, value: unknown): Fields => {
    const { card } = fieldsOf(value, `What ${slot}.give gets`);
    if (!isComponent<object>(card)) {
      throw new Error(`${slot}.give: card must be a component.`);
    }
    return { card: containedCard(plugin, card) };
  };
}

function checkedToolCard(plugin: string, value: unknown): Fields {
  const { tool, card } = fieldsOf(value, "What ToolCards.give gets");
  if (!isComponent<object>(card)) throw new Error("ToolCards.give: card must be a component.");
  return { tool: textOf(tool, "ToolCards.give: tool"), card: containedCard(plugin, card) };
}

function checkedBotSection(plugin: string, value: unknown): Fields {
  const { title, card } = fieldsOf(value, "What BotSections.give gets");
  if (!isComponent<object>(card)) throw new Error("BotSections.give: card must be a component.");
  return { title: textOf(title, "BotSections.give: title"), card: containedCard(plugin, card) };
}

const checkedAction =
  (slot: string) =>
  (plugin: string, value: unknown): Fields => {
    const action = fieldsOf(value, `What ${slot}.give gets`);
    if (typeof action.run !== "function") throw new Error(`${slot}.give: run must be a function.`);
    return {
      ...action,
      label: textOf(action.label, `${slot}.give: label`),
      icon: shared(plugin, action).icon,
    };
  };

function shared(plugin: string, given: Fields): Fields {
  const { icon, keywords } = given;
  return {
    icon: containedIcon(plugin, isComponent<LucideProps>(icon) ? icon : undefined),
    keywords: Array.isArray(keywords)
      ? keywords.filter((word) => typeof word === "string")
      : undefined,
  };
}

const CHECKS: Readonly<Record<string, (plugin: string, value: unknown) => Fields>> = {
  [Nav.id]: checkedNav,
  [Pages.id]: checkedPage,
  [ShellBars.id]: checkedCard("ShellBars"),
  [SettingsSections.id]: checkedSection,
  [SettingsCards.id]: checkedSettingsCard,
  [ChatHeaderActions.id]: checkedCard("ChatHeaderActions"),
  [ToolCards.id]: checkedToolCard,
  [BotSections.id]: checkedBotSection,
  [ComposerControls.id]: checkedCard("ComposerControls"),
  [ComposerActions.id]: checkedAction("ComposerActions"),
  [MessageActions.id]: checkedAction("MessageActions"),
};

export function checkOwnerWebPlugin(id: string, given: unknown): WebPlugin {
  const plugin = typeof given === "object" && given !== null ? (given as Fields) : {};
  if (plugin.id !== id) {
    throw new Error(`web.tsx must default-export defineWebPlugin({ id: "${id}" }).`);
  }
  const give = plugin.give ?? [];
  if (!Array.isArray(give)) throw new Error("give must be a list.");
  return {
    id,
    give: give.map((entry: unknown): Gift => {
      const gift = fieldsOf(entry, "Each entry in give");
      const slot = textOf(gift.slot, "The slot of each entry in give");
      const check = Object.hasOwn(CHECKS, slot) ? CHECKS[slot] : undefined;
      return { slot, value: check ? check(id, gift.value) : gift.value };
    }),
  };
}
