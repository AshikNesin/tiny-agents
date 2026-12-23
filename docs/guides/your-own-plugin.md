# Your own plugin

You can add a small feature to a running server without rebuilding it. A
plugin is a folder. The reasons behind the design are in
[ADR 0125](../adr/0125-the-owner-can-add-plugins-at-run-time.md).

## Try it

1. Open Settings, Plugins. It names the folder plugins go in, which is
   `plugins` inside the server's data directory.
2. Copy `docs/examples/plugins/hello/` into that folder.
3. Settings now lists `hello` as waiting. Open "Read its 2 files", read them,
   and choose "Approve and run".
4. Within a few seconds a "Hello" link is in the sidebar, without a reload,
   and its page shows a line the server half sent.
5. Ask a bot to greet someone. It finds the plugin's `hello_greet` tool and
   asks you before it calls it.

Now change the message in `plugin.ts`. Settings shows the plugin as changed,
with the changed line as a diff. The old version keeps answering until you
approve the new one.

## The server half: `plugin.ts`

```ts
export default {
  fetch(request: Request): Response {
    return Response.json({ message: "hello" });
  },
};
```

It is served at `/api/v1/p/<folder name>/` for you, signed in, and nobody
else. The request's path is what comes after the folder name. It may import
other files in its folder by relative path with the `.ts` ending, and Node's
own modules. It cannot import npm packages.

## Tools for your bots

The same file can give your bots new tools. Add a `tools` list beside
`fetch`, or instead of it:

```ts
export default {
  tools: [
    {
      name: "greet",
      description: "Greet someone by name.",
      parameters: {
        type: "object",
        properties: { name: { type: "string" } },
        required: ["name"],
      },
      run({ name }: { name: string }) {
        return `Hello, ${name}.`;
      },
    },
  ],
};
```

`parameters` is a JSON Schema for the arguments. `run` may be async and
returns a string or any JSON value; throw an `Error` to fail the call. Write a
description that says when to use the tool, because that is all a bot knows
about it.

Once you approve the plugin, Settings lists the tools it gives, named
`<folder name>_<tool name>`, here `hello_greet`. Every bot can find them. A
bot asks you in chat before each call until you allow that tool for that bot,
and a guest's chat or a routine cannot call them.
[ADR 0127](../adr/0127-an-owner-plugin-can-give-bots-tools.md) has the
reasons.

## Reacting to the app, and running on a timer

`on` lets the server half react to what the app does:

```ts
export default {
  on: {
    "message.received"({ conversationId, text }, { store }) {},
    "turn.ended"({ conversationId, reply }, { store }) {},
    "tool.finished"({ conversationId, name, isError }, { store }) {},
  },
  every: {
    minutes: 15,
    async run({ store }) {},
  },
};
```

`message.received` fires for every message that reaches a bot, `turn.ended`
when a bot has finished answering (with the text of its reply), and
`tool.finished` after each tool call. A listener watches; it cannot change or
stop the message. `OWNER_PLUGIN_EVENTS` in
`apps/web/src/server/api/owner-plugins/owner-plugins.load.ts` is the list.

`every` runs work while the plugin runs, at most once a minute. A run that is
still going when the next is due is skipped, and the timer stops when the
plugin changes or is switched off. A failure in a listener or a timer is
written to the server's log and does not stop the app.
[ADR 0132](../adr/0132-an-owner-plugin-listens-and-runs-on-a-timer.md) has the
reasons.

## Remembering things

A variable in `plugin.ts` is lost when the server restarts and when you
approve a change. For anything that must last, use the store. It arrives as
the second argument of `fetch` and of a tool's `run`:

```ts
async run({ url }: { url: string }, { store }) {
  const saved = ((await store.get("bookmarks")) as string[] | undefined) ?? [];
  await store.set("bookmarks", [...saved, url]);
  return `Saved. You have ${saved.length + 1} bookmarks.`;
}
```

It has `get(key)`, `set(key, value)`, `delete(key)` and `list(prefix)`. Values
are JSON. Each plugin has its own store, kept in the app's database, so a
plugin's tools and its routes see the same data and it is part of your backup.
It is meant for small things; `owner-plugins.data.ts` in
`apps/web/src/server/api/owner-plugins/` holds the limits.
[ADR 0128](../adr/0128-an-owner-plugin-has-a-small-store.md) has the reasons.

## The page half: `web.tsx`

```tsx
import { defineWebPlugin, Nav, PageLayout, Pages } from "@tiny-agents/app";

function Icon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className={className}
    >
      <path d="M5 4h14v16l-7-4-7 4z" />
    </svg>
  );
}

function Page() {
  return <PageLayout title="Hello">Hi.</PageLayout>;
}

export default defineWebPlugin({
  id: "hello",
  give: [
    Nav.give({ group: "library", label: "Hello", icon: Icon, to: "/hello" }),
    Pages.give({ paths: ["/hello"], page: Page }),
  ],
});
```

The `id` is the folder's name. It may import `react`, `@tiny-agents/app` and
the packages the app offers to plugins, such as `lucide-react` for icons and
`@groot/ui/button` for the app's own controls.
`apps/web/src/client/plugin-host.gen.ts` holds the list. Pass an icon as the
component itself (`icon: Bookmark`, not `<Bookmark />`). A link without a
usable icon gets a default one.

## More places to plug in

Besides `Nav`, `Pages` and `SettingsSections`, the page half can give to four
slots in the chat and in a bot's settings:

| Slot               | What it adds                                                                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `ComposerActions`  | An item in the plus menu of the composer. `run` gets the bot, the text typed so far and `setText`.                                 |
| `MessageActions`   | A button beside Copy on every message. `run` gets the message's text.                                                              |
| `BotSections`      | A section in a bot's settings. The component gets the bot's id.                                                                    |
| `SettingsCards`    | A card inside a Settings section the app already has, above that section's own cards.                                              |
| `ComposerControls` | A control beside the Send button. The component gets the text box, `setText`, and `hold` to keep the box read-only while it works. |
| `ToolCards`        | A card in the chat under a finished call of one tool. The component gets the call.                                                 |

```tsx
ComposerActions.give({
  label: "Write a greeting",
  icon: Wave,
  run: ({ text, setText }) => setText(`${text}Hello from your own plugin.`),
});
```

`apps/web/src/client/lib/web-slots.ts` holds every slot and what it takes.
[ADR 0133](../adr/0133-plugins-plug-into-the-chat-and-a-bots-settings.md) has
the reasons.

## Replacing something built in

A page you give at an address the app already has takes that page's place.
Give a page for `/tasks` and your page is the home screen; give one for
`/chats` and it is the chat list. A link you give to an address that already
has a link in the same group replaces that link, so the sidebar shows yours.

```tsx
Pages.give({ paths: ["/tasks"], page: MyHome });
Nav.give({ group: "primary", label: "My home", icon: Wave, to: "/tasks" });
```

Switch the plugin off and the built-in page is back. Addresses under
`/settings` cannot be replaced, so you can always reach Settings, Plugins to
do that. [ADR 0134](../adr/0134-an-owner-page-takes-the-place-of-a-built-in-one.md)
has the reasons.

## Changing a built-in plugin

The app's own features are plugins too, in `apps/web/src/core-plugins/`. A
folder in your plugins folder with a built-in's name holds your changes to it.
Put only the files you change there, at the same paths:

```text
plugins/memory/web.tsx      your version of this one file
```

The app lays your files over the shipped ones, rebuilds the plugin's pages and
puts them in place of the shipped ones. Remove a file and the shipped one is
back; switch the plugin off and all of it is back. A built-in's files may
import the app's own modules by the relative paths the shipped files already
use.

Server files work the same way. Change `plugin.ts` or a file it imports and
the plugin's tools, routes and listeners are replaced while the app runs. If
the change does not load, the shipped plugin keeps running and Settings says
why. Two limits: a route your change drops keeps answering as shipped, and a
background job keeps the shipped code until the app restarts. A bot does all
of this with `read_plugin` and `write_plugin`.
[ADR 0135](../adr/0135-a-built-in-plugin-is-rebuilt-at-run-time.md) and
[ADR 0136](../adr/0136-a-built-ins-server-half-is-swapped-while-the-app-runs.md)
have the reasons.

## Have a bot write it

Ask a bot in your own chat, for example "write a plugin that lists my
bookmarks". It has two tools for this: `read_plugin`, which also tells it the
rules above, and `write_plugin`.

The first time a bot wants to write, the chat asks you, and shows what it
wants to write. Choose "Always allow" and it will not ask again. From then on
what the bot writes runs at once: its routes and tools switch over
immediately, and a page shows in your open app within a few seconds. If the
bot writes something that does not load, it is told why and fixes it, and the
version before keeps running in the meantime.

Under the step the chat shows the plugin itself: its status, its files, and
Switch off. The same row is in Settings, Plugins.

If a change made things worse, press "Undo last change" on that row, or ask
the bot to undo it. The plugin goes back to the version that ran before, and
that version runs at once. Press it again to go back further; the app keeps
the last few versions that ran. For one of the app's own plugins, undoing the
first change brings back the shipped one. Undo does not bring back what a
plugin saved, and a deleted plugin cannot be brought back.

This is powerful, so know what it means: the plugin runs inside your server,
and after "Always allow" nobody reads it first. A bot that reads web pages or
mail can be talked into writing something you did not ask for. For such a
bot, leave `write_plugin` on "ask" in its tool permissions.

A guest's chat and a routine cannot use these tools.
[ADR 0131](../adr/0131-a-plugin-a-bot-writes-runs-at-once.md) has the reasons.

A folder you copy in or edit by hand still waits for you in Settings, where a
change shows as a diff against what you approved.

## Deleting a plugin

Delete beside a plugin of yours in Settings, Plugins removes it after you
confirm. A bot does the same with `delete_plugin`, and asks you every
time: that tool has no lasting "Always allow".

The plugin is stopped, then its folder, its approval, its store and the
"Always allow" choices for its tools are removed. This cannot be undone, so a
new plugin with the same name starts from nothing. A built-in plugin cannot
be deleted; switch your changes to it off instead. A plugin folder that is a
symbolic link is refused: remove the link by hand.
[ADR 0138](../adr/0138-an-owner-plugin-can-be-deleted.md) has the reasons.

## Tools that ask in the chat

A tool your plugin gives a bot asks you before each call, in the chat, with
Approve and Deny. The same card offers to always allow that tool, for this bot
or for every bot, so you decide once. You can take that back in the bot's tool
permissions.

## When it does not load

Settings shows "Failed to load" with the reason. A broken plugin never stops
the server or the app: it is skipped.

The browser checks a page half again when it loads it. If a label, path, page
or card is missing or wrong, that page half is left out and the browser's
console says why. If a page or a settings card crashes while it is open, a
message naming the plugin takes its place, and you can still switch the plugin
off in Settings, Plugins.
[ADR 0129](../adr/0129-an-owner-plugin-cannot-take-the-app-down.md) has the
reasons.
