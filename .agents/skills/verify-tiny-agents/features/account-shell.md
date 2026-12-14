# Account and app shell

The frame around every signed-in page: a sidebar with the account button (initial + name) whose menu holds the theme choice, Send feedback, Keyboard shortcuts and Log out, and beside it a `Settings` link; a ⌘K palette; light/dark/system themes from Settings, the account menu or the palette; a sidebar that hides and stays hidden; and on phones a drawer opened from each page's menu button, with Back buttons on detail pages. Settings is a full page (`/settings/<section>`) with its own sidebar (`Back`, then the sections) in place of the app sidebar; that sidebar also lists the set-up pages (Skills, Memory, Connections, Vault) and People (guests); the Claude plan lives in its account card under Models.

## Sub-features

- `shell-account-menu` lists Light, Dark, System (radio items), Send feedback, Keyboard shortcuts, Log out. The set-up pages are links in the Settings sidebar; the open page is `aria-current="page"` there; the tab title follows the page (`Memory · tiny-agents`).
- `shell-feedback` opens the FeedbackBee panel `Tell us more` (or toasts `Feedback isn't available right now` when the embed did not load).
- `shell-palette` opens with Ctrl/⌘+K or `Search`, filters, navigates and closes.
- `shell-theme` switches Light/Dark/System from Settings → Appearance (`/settings/appearance`, `aria-pressed`) or the palette's Theme group (`Dark ✓`); persists across reload (`localStorage["groot.theme"]`, `dark` class on `<html>`).
- `shell-collapse` hides the sidebar (button `Hide sidebar`, palette `Toggle sidebar` or Ctrl+B), persisted across reload; `Open menu` or Ctrl+B shows it again.
- `shell-settings-sections` lists the Settings sections (navigation `Settings sections`); there is no Claude plan section.
- `shell-people` adds a guest (Settings → People) and removes it after confirming.
- `shell-phone` at 390x844: sidebar off-canvas, `Open menu` opens the drawer (the same primary pages and bots as the desktop sidebar; the set-up pages are in Settings), a drawer link navigates and closes it, detail pages show `Back`, and Settings pages open their own sections drawer from `Open menu`.

## How to get to it (user POV)

- Account menu: the `Account` button at the bottom of the sidebar. Settings: the `Settings` link beside it.
- Palette: `Search` (top of the app sidebar; Settings pages have none) or Ctrl+K / ⌘K.
- Settings sections, grouped You, Bots, System, Code: `Account`, `Appearance`, `Security`, `Notifications`; `Models`, `People`, `Skills`, `Memory`, `Connections`, `Vault`; `MCP`, `Features`, `Configuration`, `Backup`, `Updates`; `Projects` and `GitHub` follow when any Code harness exists; the outside workers (Amp, T3 Code) count, so a plain run lists them too. The bare `/settings` opens Account.
- Phone: `Open menu` at the top of each page; detail pages (vault item, new vault item, skill, connection, credential request) show `Back` instead.

## Driving it with ta-verify

Preconditions:

- Baseline run, doctor OK, signed in as demo (account name `Demo User`). Theme and collapse live in the drive's browser storage, so nothing needs restoring.

- **Account menu.** Account button contains `Demo User`; menu has radio items `Light`, `Dark`, `System` and items `Send feedback`, `Keyboard shortcuts`, `Log out`, and none of the set-up pages.
- **Set-up pages.** Sidebar link `Settings` → `/settings/account`; navigation `Settings sections` has links `Skills`, `Memory`, `Connections`, `Vault`. `Memory` → `/memory`, title `Memory · tiny-agents`; its link is the one `aria-current="page"`. Link `Back` → `/tasks` with the app sidebar.
- **Feedback.** Menu → `Send feedback` → dialog `Tell us more` with textbox `Your feedback`; `Close` (never send). Without the embed: the toast.
- **Palette.** Ctrl+K → dialog `Command menu`; type `Home`; option `Home` → `/tasks`, palette closed. Expected exactly one `Home` option.
- **Theme.** `/settings/appearance`, group `Theme` → `Light`: `aria-pressed=true`, no `dark` class, stored `light`; reload keeps it. Ctrl+K → option `Dark` → `dark` class, stored `dark`, Settings shows `Dark` pressed; reopen palette: option `Dark ✓`.
- **Collapse.** Back on `/tasks` (Settings has no app sidebar): palette `Toggle sidebar` → complementary `Sidebar` hidden, `Open menu` shown; reload: still hidden; Ctrl+B restores it (link `Home`, button `Hide sidebar`).
- **Settings sections.** `/settings` → `/settings/account`; navigation `Settings sections` links are exactly the ones above, in that order.
- **People.** Link `People` → `/settings/people`: `Name`, `Email`, `Password` (exact; the feedback embed has its own `Email (optional)`) → `Add guest`; toast `Guest added`; `guest-row` with the email and `No bots shared`. `Remove <name>` → alertdialog `Remove` → row gone; `GET /api/v1/people` no longer has it.
- **Phone.** Viewport 390x844, `/tasks`: complementary `Sidebar` out of viewport; `Open menu` → in viewport with links Home and Artifacts and no `Terminal` or `Skills` (Skills is in Settings). Link `Artifacts` → `/artifacts`, drawer closed. `Open menu` → link `Settings` → `/settings/account`, drawer closed; `Open menu` → complementary `Settings` in viewport → link `Skills` → `/skills`, drawer closed. `/vault/new/login`: no `Open menu`; `Back` (exact) → `/vault`, `Open menu` back. `/settings`: `Open menu` → section link `People`, then the same for `Account`; each opens its page (level-1 heading) and closes the drawer.
- **Proof.** `ta-verify drive $S/journeys/account-shell.mjs` → `account-shell/account-menu`, `settings-pages`, `feedback-panel`, `theme-light`, `theme-dark`, `sidebar-hidden`, `settings-sections`, `guest-added`, `phone-drawer`, `phone-back`, `phone-settings`.
- **Phone pages and Settings links.** `ta-verify drive $S/journeys/app-phone.mjs` (iPhone 13): `/vault`, `/memory` and `/skills` each show exactly one `Open menu`; `/settings/notifications` opened directly stays on Notifications instead of falling to Appearance while the role loads; a watch's page (`/tasks/<id>`, with its status, the webhook button, Delete task and Mark done) keeps its title at least 180px wide → `app-phone/one-menu`, `settings-link`, `watch-header`.

## Gotchas

- Regression check for #166 (fixed 2026-11): the palette used to list every destination twice (the shell's Navigation group plus the app's own). The step `⌘K palette lists each destination once` asserts one.
- There is no profile page or profile editing: the account button shows the name (or email) and initial; identity is set at setup or by the admin API.
- The FeedbackBee embed runs headless (`data-headless`): no floating `Feedback` launcher, only the account menu opens it. The embed is third-party (feedbackbee.nesin.io): a slow fetch can delay the page `load` event of any journey.
- Claude Code sign-in (`Sign in to Claude`, `Check again`) is unreachable: it needs a sandbox (`up --sandbox`) with Claude Code installed and a real Claude subscription login.
- Logging in as a guest (the guest shell) is not covered here.
