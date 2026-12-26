import { Type } from "typebox";
import type { Capability } from "../capabilities";
import { defineToolkit, tool } from "../toolkit";
import { fence } from "../tool-text";
import { fail, ok } from "./result";

interface OwnedPluginFile {
  path: string;
  text: string;
}

export interface OwnedPlugin {
  id: string;
  state: string;
  error: string | null;
  files: OwnedPluginFile[];
  builtIn: boolean;
}

type OwnedPluginWrite =
  | { status: "saved"; problems: string[]; error: string | null }
  | { status: "refused"; reason: string };

type OwnedPluginUndo =
  | { status: "undone"; back: "running" | "earlier" | "shipped"; error: string | null }
  | { status: "refused"; reason: string };

type OwnedPluginDelete = { status: "deleted" } | { status: "refused"; reason: string };

export interface PluginBuilderStore {
  offered(): readonly string[];
  list(): Promise<OwnedPlugin[]>;
  write(
    id: string,
    change: { files: OwnedPluginFile[]; remove: string[] },
  ): Promise<OwnedPluginWrite>;
  undo(id: string): Promise<OwnedPluginUndo>;
  delete(id: string): Promise<OwnedPluginDelete>;
}

const PLUGIN_GUIDE = [
  "A plugin is a folder of files that adds a feature to this app while it runs.",
  "",
  "plugin.ts is the server half. It default-exports an object with any of fetch, tools, on and every. fetch(request: Request): Response | Promise<Response> is served at /api/v1/p/<plugin name>/ for the signed-in owner only, and request.url holds the path after the plugin's name. It may import Node's own modules and other files in its folder by relative path with the .ts ending. It cannot import npm packages. Write TypeScript that needs no build step: no enums, namespaces or parameter properties.",
  "",
  'tools gives bots new tools: tools: [{ name: "add_bookmark", description: "what it does and when to use it", parameters: { type: "object", properties: { url: { type: "string" } }, required: ["url"] }, run(args) { return "text for the bot"; } }]. A name is lowercase letters, digits and underscores. parameters is a JSON Schema for an object. run may be async and returns a string or any JSON value; throw an Error to fail the call. A bot sees the tool as <plugin name>_<tool name>, and asks the owner before each call unless the owner allows it.',
  "",
  'on reacts to what the app does: on: { "message.received"({ conversationId, text }, { store }) {}, "turn.ended"({ conversationId, reply }, { store }) {}, "tool.finished"({ conversationId, name, isError }, { store }) {} }. message.received fires for every message that reaches a bot, turn.ended when a bot has finished answering, with its reply text. A listener cannot change or stop the message; its return value is ignored and its errors are only logged.',
  "",
  "every runs work on a timer while the plugin runs: every: { minutes: 15, run({ store }) {} }. minutes is 1 or more. A run that is still going when the next is due is skipped.",
  "",
  "To remember things, use the store passed as the last argument: fetch(request, { store }), run(args, { store }), a listener's second argument and every.run({ store }). It has await store.get(key), await store.set(key, value), await store.delete(key) and await store.list(prefix). Values are JSON. The store belongs to this plugin and survives restarts and approved changes; a variable in the file does not.",
  "",
  'web.tsx is the page half. It default-exports defineWebPlugin({ id: "<plugin name>", give: [...] }) and may import "react", "@tiny-agents/app" and the packages listed below as offered by the app. "@tiny-agents/app" exports defineWebPlugin, PageLayout and the slots Nav, Pages, ShellBars, SettingsSections, SettingsCards, ChatHeaderActions, ComposerActions, ComposerControls, MessageActions, BotSections and ToolCards. Nav.give({ group: "library", label, icon, to }) adds a sidebar link, where to is the page\'s path and icon is a component such as one from "lucide-react": import { Bookmark } from "lucide-react". Pass the component, icon: Bookmark, not <Bookmark />; without one the link gets a default icon. Build pages from the app\'s own controls, such as import { Button } from "@groot/ui/button", so they look like the rest of the app. Pages.give({ paths: ["/<path>"], page: Component }) adds a page; wrap its content in <PageLayout title="...">. ShellBars.give({ card: Component }) draws a persistent bar above every page in the app shell so it survives navigation. A page at an address the app already has, such as /tasks or /chats, takes that page\'s place, and a Nav link in the same group to an address that already has a link replaces that link; do this only when the owner asks to replace something. A path under /settings, /login, /setup or /connect is refused. The app refuses the whole page half if a label, path, page, card or run function is missing. SettingsCards.give({ section, card: Component }) adds a card to a Settings section the app already has, such as "server" or "account", above that section\'s own cards. ChatHeaderActions.give({ card: Component }) adds a button to the chat header; the component gets { bot, guest }. ComposerActions.give({ label, icon, run({ botId, text, setText }) {} }) adds an item to the plus menu of the chat composer. ComposerControls.give({ card: Component }) puts a control beside the Send button; the component gets { textarea, setText(text), disabled, hold(held) }, where textarea is a ref to the text box and hold(true) makes the box read-only and turns Send off until hold(false). MessageActions.give({ label, icon, run({ text }) {} }) adds a button beside Copy on every message. BotSections.give({ title, card: Component }) adds a section to the settings of a bot, where the component gets { botId }. ToolCards.give({ tool: "<plugin name with _ for ->_<tool name>", card: Component }) shows a card under a finished call of that tool, where the component gets { call } with call.args and call.output. Reach the server half with fetch("/api/v1/p/<plugin name>/...").',
  "",
  "",
  "The app's own features are plugins too, listed below as built in. To change one, read it with read_plugin, then write the changed files with write_plugin under the same name. Your files are laid over the shipped ones; removing a file with remove brings the shipped one back, and the owner switching the plugin off brings all of it back. Both halves can be changed: web.tsx and plugin.ts, and the files they import. A changed server file runs at once: its tools, routes and listeners replace the shipped ones, and a route the change drops keeps answering as shipped. Keep the names of what web.tsx and plugin.ts export. A built-in's files may also import the app's own modules by the relative paths its shipped files already use. Change a built-in only when the owner asks for it.",
  "A plugin needs at least one of the two files. What you write with write_plugin runs at once, inside the owner's server, so write only what the owner asked for. If it fails to load, the result says why: fix it and write again.",
  "The app keeps the last versions of each plugin that ran. undo_plugin goes back one: use it when the owner says a change made things worse, instead of writing the old files again.",
  "To get rid of one of the owner's own plugins, use delete_plugin; do not empty its files. A built-in plugin cannot be deleted.",
].join("\n");

const fenced = (file: OwnedPluginFile) => fence("file", file.text, { path: file.path });

const MAX_READ_CHARS = 60_000;

const listed = (plugin: OwnedPlugin) =>
  `- ${plugin.id}: ${plugin.state}${plugin.error ? ` (${plugin.error})` : ""}; files: ${plugin.files.map((file) => file.path).join(", ") || "none"}`;

export function renderOwnedPlugins(
  plugins: readonly OwnedPlugin[],
  id: string | undefined,
  only: readonly string[] = [],
  offered: readonly string[] = [],
): string {
  if (id === undefined) {
    const own = plugins.filter((plugin) => !plugin.builtIn).map(listed);
    const builtIn = plugins
      .filter((plugin) => plugin.builtIn)
      .map((plugin) => `- ${plugin.id}: ${plugin.state}; ${plugin.files.length} files`);
    return [
      PLUGIN_GUIDE,
      "",
      `Offered by the app to a page half: ${offered.join(", ")}`,
      "",
      own.length ? "The owner's plugins:" : "The owner has no plugins yet.",
      ...own,
      ...(builtIn.length ? ["", "Built in:", ...builtIn] : []),
    ].join("\n");
  }
  const plugin = plugins.find((candidate) => candidate.id === id);
  if (!plugin)
    return `No plugin is called "${id}". Write its files with write_plugin to create it.`;
  const head = `${plugin.id}: ${plugin.state}${plugin.error ? ` (${plugin.error})` : ""}`;
  const wanted = only.length
    ? plugin.files.filter((file) => only.includes(file.path))
    : plugin.files;
  const size = wanted.reduce((sum, file) => sum + file.text.length, 0);
  if (only.length === 0 && size > MAX_READ_CHARS) {
    return [
      head,
      `It is too large to read at once. Pass files with the paths you need:`,
      ...plugin.files.map((file) => `- ${file.path} (${file.text.length} characters)`),
    ].join("\n");
  }
  return [head, ...wanted.map(fenced)].join("\n\n");
}

export function createPluginBuilderToolkit(store: PluginBuilderStore): Capability {
  const read = tool({
    name: "read_plugin",
    ownerOnly: true,
    label: "Read plugins",
    askLabel: "read the owner's plugins",
    summary: "Read the owner's own plugins and how to write one",
    description:
      "Read the plugins of this app: the ones the owner added and the built-in ones the app ships with. Call it with no name before you write a plugin: it returns the rules a plugin follows and lists each plugin with its state and any load error. Pass a name to read that plugin's files, and files to read only some of them.",
    policy: { readOnly: true },
    parameters: Type.Object({
      name: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
      files: Type.Optional(
        Type.Array(Type.String({ minLength: 1, maxLength: 200 }), {
          maxItems: 20,
          description: "Read only these files of the named plugin",
        }),
      ),
    }),
    replay: "safe",
    execute: async (args) =>
      ok(renderOwnedPlugins(await store.list(), args.name, args.files, store.offered())),
  });

  const write = tool({
    name: "write_plugin",
    ownerOnly: true,
    label: "Wrote a plugin",
    askLabel: "write a plugin's files",
    summary: "Write or change files of one of the owner's plugins",
    description:
      "Create or change a plugin of the owner's by writing whole files into its folder. Call read_plugin first for the rules, and to read a plugin before you change it. Each file you pass replaces that file; files you do not name stay as they are. The plugin runs as soon as it is saved; the owner can read it and switch it off in the chat or in Settings, Plugins. The result names any error that stops it from loading so you can fix it.",
    parameters: Type.Object({
      name: Type.String({
        minLength: 1,
        maxLength: 64,
        description: "The plugin's name: lowercase letters, digits and dashes",
      }),
      files: Type.Optional(
        Type.Array(
          Type.Object({
            path: Type.String({ minLength: 1, maxLength: 200 }),
            text: Type.String({ maxLength: 200_000 }),
          }),
          { maxItems: 20 },
        ),
      ),
      remove: Type.Optional(
        Type.Array(Type.String({ minLength: 1, maxLength: 200 }), { maxItems: 20 }),
      ),
    }),
    replay: "unsafe",
    execute: async (args) => {
      const result = await store.write(args.name, {
        files: args.files ?? [],
        remove: args.remove ?? [],
      });
      if (result.status === "refused") return fail(result.reason);
      if (result.problems.length > 0) {
        return fail(
          `Saved, but it does not run as written:\n${result.problems.join("\n")}\nThe version before it keeps running. Fix it with write_plugin.`,
        );
      }
      if (result.error !== null) {
        return fail(
          `Saved the plugin "${args.name}", but it failed to load: ${result.error}\nThe version before it keeps running. Fix it with write_plugin.`,
        );
      }
      return ok(
        `The plugin "${args.name}" is saved and running. The owner sees it under this step in the chat, where they can read it and switch it off. A page it adds shows in their app within a few seconds, without a reload.`,
      );
    },
  });

  const UNDONE = {
    running: "The change that never ran is discarded; the files are again the version that runs.",
    earlier: "It is back at the version before the last change, and that version is running.",
    shipped: "The owner's changes are gone and it runs as shipped again.",
  } as const;

  const undo = tool({
    name: "undo_plugin",
    ownerOnly: true,
    label: "Undid a plugin change",
    askLabel: "undo the last change to a plugin",
    summary: "Go back one version of one of the owner's plugins",
    description:
      "Undo the last change to a plugin: its files go back to the version that ran before, and that version runs at once. A change that failed to load is discarded first. Call it again to go back further; the app keeps the last few versions. Use it when the owner says a change made things worse.",
    parameters: Type.Object({
      name: Type.String({
        minLength: 1,
        maxLength: 64,
        description: "The plugin's name, as read_plugin lists it",
      }),
    }),
    replay: "unsafe",
    execute: async (args) => {
      const result = await store.undo(args.name);
      if (result.status === "refused") return fail(result.reason);
      if (result.error !== null) {
        return fail(
          `The files of "${args.name}" are back at the earlier version, but it failed to load: ${result.error}`,
        );
      }
      return ok(`${UNDONE[result.back]} Read it with read_plugin before you change it again.`);
    },
  });

  const remove = tool({
    name: "delete_plugin",
    ownerOnly: true,
    label: "Deleted a plugin",
    askLabel: "delete a plugin, with its files and everything it saved",
    summary: "Delete one of the owner's plugins",
    description:
      "Delete one of the owner's own plugins for good: it is stopped, its folder is removed, and what it saved in its store is erased. This cannot be undone, so do it only when the owner asks for it. The owner is asked every time. A built-in plugin cannot be deleted.",
    policy: { askOnly: true },
    parameters: Type.Object({
      name: Type.String({
        minLength: 1,
        maxLength: 64,
        description: "The plugin's name, as read_plugin lists it",
      }),
    }),
    replay: "unsafe",
    execute: async (args) => {
      const result = await store.delete(args.name);
      if (result.status === "refused") return fail(result.reason);
      return ok(`The plugin "${args.name}" is deleted, with its files and everything it saved.`);
    },
  });

  return defineToolkit({
    id: "plugin-builder",
    cataloged: true,
    name: "Plugin builder",
    description:
      "Write plugins for this app; they run as soon as they are written. Undo a change, or delete a plugin",
    tools: [read, write, undo, remove],
  });
}
