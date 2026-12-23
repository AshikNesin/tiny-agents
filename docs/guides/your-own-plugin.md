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
4. Reload the page. A "Hello" link is in the sidebar, and its page shows a
   line the server half sent.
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

The `id` is the folder's name. It may import `react` and `@tiny-agents/app`;
`apps/web/src/client/lib/owner-web-plugins.ts` holds what the second one
offers. That is all: an icon library cannot be imported, so draw the icon as an
`<svg>` in a component that takes a `className`, as above, and pass the
component itself (`icon: Icon`, not `<Icon />`). A link without a usable icon
gets a default one.

## Have a bot write it

Ask a bot in your own chat, for example "write a plugin that lists my
bookmarks". It has two tools for this: `read_plugin`, which also tells it the
rules above, and `write_plugin`. Writing only saves files. The plugin shows up
in Settings, Plugins as waiting, exactly as if you had copied the folder
yourself. It also bundles the page half without running it, and tells the bot
about a syntax error or an import that does not exist.

When a bot changes a plugin you have approved, Settings shows the change as a
diff: removed lines in red, added lines in green. The version you approved
keeps running until you approve the change, also across a server restart.

A guest's chat and a routine cannot use these tools. To take them away from
one bot, switch them off in that bot's tool permissions.
[ADR 0126](../adr/0126-a-bot-can-write-a-plugin-and-the-owner-reads-the-diff.md)
has the reasons.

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
