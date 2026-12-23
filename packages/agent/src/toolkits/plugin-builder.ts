import { Type } from "typebox";
import type { Capability } from "../capabilities";
import { defineToolkit, tool } from "../toolkit";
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
}

type OwnedPluginWrite =
  | { status: "saved"; problems: string[] }
  | { status: "refused"; reason: string };

export interface PluginBuilderStore {
  list(): Promise<OwnedPlugin[]>;
  write(
    id: string,
    change: { files: OwnedPluginFile[]; remove: string[] },
  ): Promise<OwnedPluginWrite>;
}

const PLUGIN_GUIDE = [
  "A plugin is a folder of files that adds a feature to this app while it runs.",
  "",
  "plugin.ts is the server half. It default-exports an object with fetch, tools or both. fetch(request: Request): Response | Promise<Response> is served at /api/v1/p/<plugin name>/ for the signed-in owner only, and request.url holds the path after the plugin's name. It may import Node's own modules and other files in its folder by relative path with the .ts ending. It cannot import npm packages. Write TypeScript that needs no build step: no enums, namespaces or parameter properties.",
  "",
  'tools gives bots new tools: tools: [{ name: "add_bookmark", description: "what it does and when to use it", parameters: { type: "object", properties: { url: { type: "string" } }, required: ["url"] }, run(args) { return "text for the bot"; } }]. A name is lowercase letters, digits and underscores. parameters is a JSON Schema for an object. run may be async and returns a string or any JSON value; throw an Error to fail the call. A bot sees the tool as <plugin name>_<tool name>, and asks the owner before each call unless the owner allows it.',
  "",
  "To remember things, use the store passed as the second argument: fetch(request, { store }) and run(args, { store }). It has await store.get(key), await store.set(key, value), await store.delete(key) and await store.list(prefix). Values are JSON. The store belongs to this plugin and survives restarts and approved changes; a variable in the file does not.",
  "",
  'web.tsx is the page half. It default-exports defineWebPlugin({ id: "<plugin name>", give: [...] }) and may import only "react" and "@tiny-agents/app", which exports defineWebPlugin, Nav, Pages, SettingsSections and PageLayout. Nav.give({ group: "library", label, icon, to }) adds a sidebar link, where to is the page\'s path and icon is a component you write yourself, because no icon library can be imported: const Icon = ({ className }: { className?: string }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className}><path d="M5 4h14v16l-7-4-7 4z" /></svg>. Pass the component, icon: Icon, not <Icon />; without one the link gets a default icon. Pages.give({ paths: ["/<path>"], page: Component }) adds a page; wrap its content in <PageLayout title="...">. SettingsSections.give({ id, label, group: "System", icon, description, card: Component }) adds a section to Settings. The app refuses the page half if a label, path, page or card is missing. Reach the server half with fetch("/api/v1/p/<plugin name>/...").',
  "",
  "A plugin needs at least one of the two files. Nothing you write runs until the owner has read the change and approved it in Settings, Plugins.",
].join("\n");

const fenced = (file: OwnedPluginFile) =>
  `<file path="${file.path}">\n${file.text.replace(/<(\/?)file/gi, "<$1file\u200b")}\n</file>`;

export function renderOwnedPlugins(
  plugins: readonly OwnedPlugin[],
  id: string | undefined,
): string {
  if (id === undefined) {
    const lines = plugins.map(
      (plugin) =>
        `- ${plugin.id}: ${plugin.state}${plugin.error ? ` (${plugin.error})` : ""}; files: ${plugin.files.map((file) => file.path).join(", ") || "none"}`,
    );
    return [
      PLUGIN_GUIDE,
      "",
      lines.length ? "The owner's plugins:" : "The owner has no plugins yet.",
      ...lines,
    ].join("\n");
  }
  const plugin = plugins.find((candidate) => candidate.id === id);
  if (!plugin)
    return `No plugin is called "${id}". Write its files with write_plugin to create it.`;
  return [
    `${plugin.id}: ${plugin.state}${plugin.error ? ` (${plugin.error})` : ""}`,
    ...plugin.files.map(fenced),
  ].join("\n\n");
}

const WAITING =
  "Nothing in it runs yet. Tell the owner to open Settings, Plugins (/settings/plugins), read the change and approve it; a page half shows after they reload.";

export function createPluginBuilderToolkit(store: PluginBuilderStore): Capability {
  const read = tool({
    name: "read_plugin",
    ownerOnly: true,
    label: "Read plugins",
    askLabel: "read the owner's plugins",
    summary: "Read the owner's own plugins and how to write one",
    description:
      "Read the plugins the owner has added to this app. Call it with no name before you write a plugin: it returns the rules a plugin follows and lists each plugin with its state and any load error. Pass a name to read that plugin's files.",
    policy: { readOnly: true },
    parameters: Type.Object({
      name: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
    }),
    replay: "safe",
    execute: async (args) => ok(renderOwnedPlugins(await store.list(), args.name)),
  });

  const write = tool({
    name: "write_plugin",
    ownerOnly: true,
    label: "Wrote a plugin",
    askLabel: "write a plugin's files",
    summary: "Write or change files of one of the owner's plugins",
    description:
      "Create or change a plugin of the owner's by writing whole files into its folder. Call read_plugin first for the rules, and to read a plugin before you change it. Each file you pass replaces that file; files you do not name stay as they are. This only saves files: nothing runs until the owner approves the change in Settings, Plugins, where they see it as a diff. The result names any syntax error or bad import so you can fix it before the owner looks.",
    policy: { allowByDefault: true },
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
          `Saved, but it will not load as written:\n${result.problems.join("\n")}\nFix it with write_plugin before you send the owner to approve it.`,
        );
      }
      return ok(`Saved the plugin "${args.name}". ${WAITING}`);
    },
  });

  return defineToolkit({
    id: "plugin-builder",
    cataloged: true,
    name: "Plugin builder",
    description: "Write plugins for this app; the owner approves every change before it runs",
    tools: [read, write],
  });
}
