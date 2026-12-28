# Web UI design

The web app is a quiet workbench: you hand work over, see what needs you, and
read results. It is not a chatbot skin. Every screen follows the rules below.
The clickable reference is the prototype the owner approved on 2026-12-14
(`https://claude.ai/artifact/5HqziFdsZ8Ppmk1xUZHjAd`).

## Principles

1. **Work first.** Status is the main noun. An ask (approve, answer, fix,
   sign in, due) is the only thing marked as needing the person. Every other
   task reads as its phase: running, waiting, an update, stopped, failed or
   done (`taskPhaseLabels` and `askLabels` in
   `apps/web/src/shared/task-state.ts`). Lead with what the person must do
   next.
2. **Leave things out.** No page subtitle that restates the title, no hero
   icons, no avatars or author names in a transcript, no card around a list,
   no decorative colour, no gradients, no glow.
3. **One column.** Reading and forms sit in a centred column (`max-w-3xl`).
   Only tables, diffs, terminals and live views go wide.
4. **Hairlines, not boxes.** Structure comes from `border-border` lines and
   spacing. A bordered, filled surface is for the one thing that floats or
   asks for a decision (composer, approval card, dialog, menu).
5. **Colour means state.** `text-warning`/`bg-warning/15` needs you,
   `bg-primary` a new update, `bg-info` running, `text-success` done or connected, `text-destructive`
   failed or destructive. Everything else is foreground at different
   strengths (`text-foreground`, `text-muted-foreground`,
   `text-muted-foreground/70`).
6. **Small, even type.** 14px (`text-sm`) for content and controls, 13px
   (`text-[13px]`) for navigation and dense rows, 12px (`text-xs`) for meta,
   15px for transcript prose. Weight 500 (`font-medium`) for titles and the
   active item, 600 only inside rendered markdown headings. Nothing larger
   than `text-base` outside markdown, the login screen and empty new-chat
   state.

## Tokens

Colours, radius and status tokens are set in
`apps/web/src/client/app.css`; it overrides the kit's defaults. Use the
semantic classes only (`bg-background`, `bg-card`, `bg-muted`, `bg-sidebar`,
`border-border`, `text-muted-foreground`, …). Never a raw palette class or a
hex value in a component.

Radius comes from `--radius` (6px): `rounded-md` 5px for menu items and
chips, `rounded-lg` 6px for rows and small buttons, `rounded-xl` 8px for
controls, `rounded-2xl` 11px for cards and dialogs. The composer and user
message bubble use `rounded-[18px]`. `rounded-full` is for the send button,
status dots and count pills only.

Shadows: only floating layers (menus, dialogs, popovers) and the composer
(`shadow-xs`).

## Frame

- **Sidebar** (`components/shell/`): 256px, `bg-sidebar`, one right hairline.
  It has two modes: the app (`AppSidebar`) and settings (`SettingsSidebar`,
  shown on `/settings/*` and the Skills, Memory, Connections and Vault
  pages). Rows use `SIDEBAR_ROW`: 32px tall, 13px, `rounded-lg`, 16px muted
  icon. `mod+b` hides it; `NavButton` brings it back.
- **Title bar**: every page has one 48px bar (`h-12 border-b px-3 sm:px-4`)
  holding, in order: `NavButton` or a back arrow, the title
  (`text-sm font-medium`, an `h1`), small status or context, then actions
  pushed right. Bar actions are `Button size="sm"` (`variant="ghost"` or
  `"outline"`) or `size="icon-sm"` ghost icon buttons. At most one primary
  button. Pages built on `PageLayout` get the bar for free; a full-height
  page (chat, task, live view) renders its own bar with the
  same classes.
- **Body**: `PageLayout` centres content at `max-w-3xl` with `px-4 sm:px-6
  pt-6 pb-16` and `space-y-8` between sections. Pass `maxWidth="5xl"` or
  wider only for tables and grids.

## Patterns

- **Section**: a 12px muted label (`Section` from the shell kit, or
  `text-xs font-medium text-muted-foreground`), then its rows. No card
  around the rows.
- **List row**: `flex items-center gap-3 px-2 py-2.5 min-h-11 rounded-lg
  hover:bg-muted/60`, rows separated by `divide-y divide-border` or a
  hairline, title in `text-sm`, one line of `text-xs text-muted-foreground`
  under it, meta and actions on the right. A row that opens something is a
  link or button over its whole width.
- **Settings row**: label (`text-sm font-medium`) and description
  (`text-sm text-muted-foreground`) on the left, one control on the right,
  rows divided by hairlines (`divide-y`), `py-3`. Stack below 32rem.
- **Status**: a 6px dot (`size-1.5 rounded-full`) plus words, or a small
  pill (`h-5 rounded-full px-2 text-xs font-medium`, tinted
  `bg-warning/15 text-warning` and so on). Never an icon in a tinted circle.
- **Empty state**: `EmptyState` from `@groot/ui` (a small muted icon, one
  line, one sentence, at most one button).
- **Tabs**: `PaneTabs`. Selected is `bg-muted text-foreground font-medium`;
  no underline, no bottom border under the strip.
- **Forms**: label above control, `space-y-1.5` inside a field, `space-y-5`
  between fields, help text in `text-xs text-muted-foreground`. Primary
  action bottom right; destructive actions are ghost buttons in
  `text-destructive`.
- **Dialogs** are for short confirmations and small forms. Anything with
  more than about six fields is a page.

## Transcript and composer

- Column is `max-w-[46rem]`, centred, `px-4`.
- **User message**: right aligned bubble, `max-w-[80%] rounded-[18px]
  bg-bubble-user px-3.5 py-2`. **Assistant message**: plain prose, no
  bubble, no avatar, no name. Actions and time appear on hover.
- **Tool work** collapses to one muted line in plain language
  ("Searched the web, read 3 pages · 12s") with a chevron that opens the
  steps. A step is one 24px line: muted 16px icon, label, optional time. No
  cards or borders around tool calls. Failures tint the icon
  `text-destructive`.
- **Running**: the `shimmer-text` line with what is happening and the
  elapsed time. No spinner, no bouncing dots.
- **A decision** (approval, question, credential request) is the one
  bordered card in a transcript: `rounded-2xl border bg-card p-4`, a
  `text-sm font-medium` question, the thing being approved, then buttons
  whose labels say what happens ("Send it", "Don't send").
- **Composer**: `rounded-[18px] border border-input bg-composer shadow-xs`,
  textarea at 15px with no border of its own, then one row of quiet
  controls: ghost `h-7` text/icon buttons on the left (attach, model,
  mode), dictation and a 28px round send button on the right. The
  placeholder names the destination ("Message Chief of Staff", "Reply to
  this task"). A new, empty conversation centres the composer vertically
  under a single `text-2xl font-normal` line.

## Words

Sentence case. Buttons say what happens. No em dash in UI copy. Do not
explain the feature in a subtitle on its own page; put one sentence in the
empty state instead.
