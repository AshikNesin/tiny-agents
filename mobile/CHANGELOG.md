# Changelog

## 0.37.0

### Minor Changes

- 0566f7c: Tasks follows the server's new Home: four tabs (Needs you, Activity, To-dos, Scheduled), where Needs you shows only what waits on you and its count is the server's `needsYou`, also used for the drawer badge. Approvals and questions are answered on the card, a due to-do has Done and Tomorrow, and every ask can be snoozed with Later (kept on the server) and brought back. Activity holds unread updates, running work, and folded Ideas and Done. Opening a task marks it seen. A schedule that failed once says so quietly; one that failed twice or needs you says it is in Needs you. Reads the new `GET /tasks` shape (`tasks`, `asks`, `needsYou`; `phase`, `ask`, `unread`, `snoozedUntil` on a task) and a routine's `lastTrouble`.

## 0.36.10

### Patch Changes

- 85c5a7c: Wire fixtures: the calls plugin gained `PUT`/`DELETE /api/v1/calls/deepgram-key`, provider and transport fields on call settings and results, and start/redial offers became optional.

## 0.36.9

### Patch Changes

- A state the app does not know, sent by a newer server, is shown as "unknown, update the app". Before, a step showed as done, a scheduled run as failed, and a task left the open list.

## 0.36.8

### Patch Changes

- Wire fixtures list the new endpoint that undoes a plugin change; nothing changes in the app.

## 0.36.7

### Patch Changes

- Nothing changes in the app: the list of server routes its tests read has the one that deletes a plugin of your own

## 0.36.6

### Patch Changes

- Endpoint inventory lists the crash report routes; no change in the app.

## 0.36.5

### Patch Changes

- Endpoint inventory lists the owner plugin routes; no change in the app.

## 0.36.4

### Patch Changes

- "Always allow" on an approval card for a tool called from a script allows that tool, so the next script that uses it does not ask again.

## 0.36.3

### Patch Changes

- Stopping voice input while it starts no longer shows an error, and other cancelled loads stop quietly.

## 0.36.2

### Patch Changes

- A task's line now says what the web says: coding work is named T3 Code, work that was not sent says so, and a dismissed question no longer shows.

## 0.36.1

### Patch Changes

- Clearer approvals. When a bot asks to use a secret in a command, the card now shows the command, the names it sets and where it can reach. A saved secret's Tools hint names the right tool, and a sign-in request shows the site's port.

## 0.36.0

### Minor Changes

- Simpler screens. Setup screens show what you need first and fold the rest under More options, with a line saying what is set. Notifications are grouped, memory pages have plain names, and repeated or empty facts are gone.

## 0.35.0

### Minor Changes

- A smoother app. Text is crisper, buttons respond as you press them and keep their size while working, and screens and tasks slide instead of jumping. Times and dates are picked, not typed. Changing where notifications go keeps your other unsaved changes.

## 0.34.1

### Patch Changes

- Easier to read. Choices have an outline, so they look like buttons. A task's approval says what the bot wants in words instead of code. Amber text is darker in the light theme, settings groups show as cards, the vault lists your items first, and schedules say today or tomorrow.

## 0.34.0

### Minor Changes

- Buttons answer the first tap. Approvals, answers, sign-ins, saves and deletes show a spinner, and a second tap no longer sends twice or shows an error. Always allow works for tools a bot reaches through the catalog. Messages no longer cover the send button, forms keep what you typed when a save fails, rotating the phone keeps your place, and deleting or signing out asks first.

## 0.33.20

### Patch Changes

- A thought with no steps opens straight to its text, instead of a second Thought row inside the first.

## 0.33.19

### Patch Changes

- Keep up with the server, where a bot can now have its own browser place. Nothing changes on the phone.

## 0.33.18

### Patch Changes

- Keep the notification list in step with the server, which gained the self-heal events.

## 0.33.17

### Patch Changes

- Notification settings list the two new task alerts: a task went wrong, and a task is ready for review.

## 0.33.16

### Patch Changes

- The Tasks screen's suggestion buttons line up under the task title, and the release publishes again.

## 0.33.15

### Patch Changes

- Suggested tasks line up again: the dot and bot name sit on the title's first line, Start and Dismiss sit under the title, and the reasons open from a ▾ beside Dismiss instead of a Why… button. Also fixes the build error that stopped every app release since 0.33.12.

## 0.33.14

### Patch Changes

- The wire fixtures list the server's new hand-off dismiss endpoint; the app itself is unchanged.

## 0.33.12

### Patch Changes

- The app's wire checks list the server's new log export settings endpoint.

## 0.33.11

### Patch Changes

- A coding hand-off that is being stopped shows Stopping.

## 0.33.10

### Patch Changes

- The Android wire checks match the server again: routines' allowed tools are ignored, and App started is off by default

## 0.33.9

### Patch Changes

- Adding or removing a connection no longer asks for your password

## 0.33.8

### Patch Changes

- Wire fixtures list the new open-chat search endpoint; no app change.

## 0.33.7

### Patch Changes

- The App started notification is now off unless you turn it on.

## 0.33.6

### Patch Changes

- Approval cards and tool rows lead with what the bot means to do, and keep scripts and commands behind Read more instead of in the title.

## 0.33.5

### Patch Changes

- Update the vault wire fixture to the server's new encryption wording

## 0.33.4

### Patch Changes

- A hand-over that matched no bot now says it went to your default bot, or to the bot you hand the most work to; no "Home" bot is made

## 0.33.3

### Patch Changes

- Wire fixtures: a task's thread lists the messages held for after the reply

## 0.33.2

### Patch Changes

- Record POST /api/v1/bots/:id/reset-context in wire endpoints.

## 0.33.1

### Patch Changes

- Wire fixture: routine runs report fewer tokens after the prompt got smaller

## 0.33.0

### Minor Changes

- Code is written in T3 Code only: the code thread, pull request and review screens are gone, and a task lists the work it handed to T3 Code with its status and pull request links

## 0.32.4

### Patch Changes

- Wire fixtures follow the server: models no longer carry an engine, and code workers are Native and T3 Code

## 0.32.3

### Patch Changes

- A task's Code runs setting reads Default (T3 Code) instead of Bot picks: code runs in T3 Code when it can be reached.

## 0.32.2

### Patch Changes

- Wire fixture tests match what the server sends again

## 0.32.1

### Patch Changes

- Artifact list responses carry a preview field (ignored by the app)

## 0.32.0

### Minor Changes

- Minimal, work-first UI revamp matching the web workbench

## 0.31.4

### Patch Changes

- A watch's webhook sheet says whether it has a URL and makes a new one only when you ask, and a watch's own checks show as quiet lines in its thread.

## 0.31.3

### Patch Changes

- Android matches the web: schedules are called schedules, a watch's webhook URL has a Copy button and says it is shown once, a task's title stays readable on narrow phones, Tasks can show one bot (also from the bot menu) and keeps its tab and bot, submitting a review returns you to where you were, the drawer shows report previews without markdown marks, and the chat says when tools run without asking.

## 0.31.2

### Patch Changes

- Tasks update live, the menu and drawer show how many tasks need you, deletes ask first, and task, routine and review links open the right screen

## 0.31.1

### Patch Changes

- Leftover code from the removed screens is gone; nothing you can see changes.

## 0.31.0

### Minor Changes

- Routines now live under a Scheduled tab in Tasks, review links open the review, and the Code list, past chats, New chat and the bot's tool, model and YOLO settings are gone.

## 0.30.1

### Patch Changes

- A failed reply on a task's thread shows the model's error

## 0.30.0

### Minor Changes

- A watch's menu makes a webhook URL that makes its bot look at once, and the dial's levels say what each one lets a bot do.

## 0.29.0

### Minor Changes

- Choose where a task's code runs, and reply on a task that went wrong to start the bot on it.

## 0.28.0

### Minor Changes

- Close a finished task in one tap, dismiss with a reason, and move a task to the other bot that fits

## 0.27.0

### Minor Changes

- Tasks screen works like Home: hand over, answer in place, task threads, and the Works on its own setting

## 0.26.6

### Patch Changes

- Bots can be set to do it and tell you, and tasks can move between bots

## 0.26.5

### Patch Changes

- Wire test fixtures know a bot's new autonomy setting and the two new task endpoints

## 0.26.4

### Patch Changes

- Wire fixtures carry the new task fields (bot, state, waits) and task endpoints

## 0.26.3

### Patch Changes

- Wire fixtures match the server's draft-pull default

## 0.26.2

### Patch Changes

- Routine runs show the new statuses: sent you a message, nothing new, needs you, skipped

## 0.26.1

### Patch Changes

- Wire fixtures list the outside worker check and project choices endpoints; the app itself is unchanged.

## 0.26.0

### Minor Changes

- Artifacts: a drawer list, a viewer for text, images, pages and files, and a chat card that opens it

## 0.25.5

### Patch Changes

- Read the wire fixtures of the tools toolkit and the review file hash

## 0.25.4

### Patch Changes

- Update Android wire fixtures for frozen tools capability (ADR 0080)

## 0.25.3

### Patch Changes

- Saving a skill sends the revision it was opened at, so a newer edit is never overwritten.

## 0.25.2

### Patch Changes

- Include takeover reason on browser live status

## 0.25.1

### Patch Changes

- Wire fixture for a code review file includes its content hash

## 0.25.0

### Minor Changes

- Support Markdown memory pages with shared USER.md and per-bot topics

## 0.24.2

### Patch Changes

- Update memory wire fixtures for Markdown memory pages

## 0.24.1

### Patch Changes

- The app builds again: the live view's hide delay constant was missing.

## 0.24.0

### Minor Changes

- Tool calls and thinking show as one quiet line with a live timer, and steps show small screenshot thumbnails

## 0.23.6

### Patch Changes

- The chat's live browser card keeps one connection while the bot browses, instead of reconnecting on each message and each browser step.

## 0.23.5

### Patch Changes

- The request bodies the app sends are recorded by ApiPathsTest and checked against the routes on the server.

## 0.23.4

### Patch Changes

- The vault, PR reviews, a thread's pull request, live views and their tickets, terminal tabs, uploads, connections, the Code list stream and the events feed are now parsed against recorded server responses. Fields the server leaves out are read as optional: a browser's `configured`, a changed file's `binary`, an upload's `rows` and `entries`.

## 0.23.3

### Patch Changes

- The Android parsers are checked against the whole shape of each recorded server response, and fields the server leaves out are read as optional.

## 0.23.2

### Patch Changes

- Tests check every API call's path against the server's routes and parse the Code thread event stream

## 0.23.1

### Patch Changes

- Wire test fixtures follow the server's new tool group order

## 0.23.0

### Minor Changes

- Voice input shows only when it is on in Settings, Features. Sandbox hints point there.

## 0.22.2

### Patch Changes

- Wire fixtures now include the app's notification events, as the server sends them.

## 0.22.1

### Patch Changes

- The Code list's setup hint names SANDBOX_HOST now that Shelley is gone.

## 0.22.0

### Minor Changes

- Chat replies show a live browser card while the bot browses: the site, a live preview, and **Open browser** and **Take control**.

## 0.21.1

### Patch Changes

- Unit tests parse the server's real responses for 21 endpoints

## 0.21.0

### Minor Changes

- The drawer has one list for everything in motion: bots and Code threads that need you sit together under **Needs
  you**, and the ones still working under **Working**. Your other bots follow under **Bots**. The separate Threads
  section is gone; **Code** in Workspace still opens every thread.

## 0.20.0

### Minor Changes

- **Voice input** in the chat and Code composers: tap the mic, talk, and your words appear in the message as you speak.
  Tap again to stop. It's English only, and your Tiny Agents server transcribes it, so no audio goes anywhere else.

## 0.19.0

### Minor Changes

- **Confirm it's you** can use your fingerprint instead of your password. Enter the password once with **Use
  fingerprint next time** ticked; after that the app asks for your fingerprint. The passkey prompt from 0.18.0 is
  gone.

## 0.18.1

### Patch Changes

- **Fill it in** on a bot's sign-in request turns into **Filling…** and can't be tapped again until the page is filled, so a
  second tap no longer fails with "This request is being filled already."

## 0.18.0

### Minor Changes

- **Confirm it's you** uses your fingerprint or face (a passkey) before revealing, copying or deleting a vault
  item, on Android 14 or newer. The password stays as the fallback. Adding an item, changing a value, and saving a sign-in a bot asked
  for no longer ask at all.

## 0.17.2

### Patch Changes

- **New chat** starts a fresh chat straight away, without asking first. The chat you leave is still in past
  chats, where you can read or continue it.

## 0.17.1

### Patch Changes

- The Vault screen reads the server's new 1Password backend name (`onepassword`, for 1Password service
  accounts), so the 1Password card keeps its label and its **Move N local items here** button. The
  **Starting** badge is gone with the bundled Connect server it described.

## 0.17.0

### Minor Changes

- Typing `/` at the start of a chat message lists the bot's skills. Pick one and the message goes as
  `/skill-name ...`, which tells the bot to use that skill.

## 0.16.0

### Minor Changes

- An approval card has **Allow for every bot** next to **Always allow**, so you can let every bot use that
  tool without asking. A skill's and a connection's screens have an **Every bot** switch, and new skills
  reach every bot by default, bots you make later included.

## 0.15.0

### Minor Changes

- The drawer lists the threads that need you or are still working above your bots, each with who
  started it, and **All threads** opens the full list. The thread list names the bot or project
  chat that started each thread.

## 0.14.3

### Patch Changes

- Filling a bot's sign-in form with **Save to the vault** on now asks for your password first (the
  same confirmation the Vault page uses), because saving can update a stored login. Filling without
  saving is unchanged.

## 0.14.1

### Patch Changes

- Code: the spacing above each section of the thread list comes from the design tokens.

## 0.14.0

### Minor Changes

- Code works with the new workspace. The list groups threads the way the web does: Needs you, Working, In review and
  Done, each with why it is there (finished, asks you, Fix CI, checks pass) and its branch. Review assistant threads no
  longer show as ordinary threads.
- Code push notifications open their thread again (they now link to `/code/t/<id>`).
- A new thread is always in a project, on its own branch; the working directory field is gone. With no project yet,
  the screen says where to add one.
- A thread's agent is read from the thread, so Native and Claude Code threads get their own Stop, model and permission
  controls (before, the app guessed Shelley from the thread id).
- Edit the last turn, or run it again, from a thread's menu, for an agent that can go back. The files go back to how
  they were before that turn.
- The pull request screen offers the workflow the PR needs (Fix CI, Address comments, Resolve conflicts) instead of
  Fix now. Auto-merge and the spend line are gone, as on the web.
- Changes shows what the thread's branch changed.
- The next-prompt suggestion is gone, as on the web.
- Reviews, Agent tab: Review with the agent writes a brief and findings for the pull request. Add a finding to your
  review as a comment, or dismiss it; nothing is posted until you submit.

## 0.13.0

### Minor Changes

- Type @ in a chat's composer to mention another bot: the app lists the bots whose names start with what you type,
  and picking one writes its name. Mentioned bots now get the message, as on the web (before, a typed @name reached
  no one). If two bots share a name, the app asks you to pick from the list.
- A Code thread suggests what to say next after the agent finishes a reply. Tap it to put it in the composer, or
  dismiss it.

## 0.12.0

### Minor Changes

- Code, Reviews (the eye at the top of Code): the pull requests waiting on you from GitHub (needs your review,
  updated since your review, waiting on author, yours), your open reviews, and a field to open any PR by link. A
  review shows the PR's files and diffs (all of it, or only what changed since your review), Viewed marks, line
  comments kept until you submit, the PR's comment threads with Reply and Resolve, and Submit review with Comment,
  Approve or Request changes. `/code/reviews` links open in the app. The review assistant stays in the web app.

## 0.11.0

### Minor Changes

- Settings, Notifications, Where and what to send: pick where notifications go (this phone app, Pushover or off),
  which events send one, quiet hours, and the timing (long reply, reminder, grouping window), the same as the web's
  Settings, Notifications. Pushover shows its state, a test and a re-check.

## 0.10.1

### Patch Changes

- Owner-only controls (New bot, New chat, Turn off YOLO, notification settings) wait until the app knows you are the
  owner, so a guest no longer sees them while the app starts. The live view stays watch only until then, and it now
  hands control to the owner as soon as that loads instead of only when the screen is reopened.

## 0.10.0

### Minor Changes

- The Vault can now create, edit and delete items, not just view them. Add a login, card, contact or API key from the + button, edit or
  add any value, change who may use an item (handle, sites, hosts, header, approval, routines, bots, tools, hint),
  link an item that is in 1Password but not linked yet, move local items to 1Password, and choose between
  unlinking an item and deleting it everywhere. Each item opens on its own screen, and a `/vault/items/…` link
  opens it in the app.
- Turning an item off or on no longer resets its sites, bots and approval.

## 0.9.0

### Minor Changes

- Type /new in a chat's composer and send it to start a new chat, the same as the New chat button. The current
  chat moves to Chat history. Anything more than /new on its own is sent as a normal message.

## 0.8.1

### Patch Changes

- The sign-in token is never written to disk unsealed. On a phone whose Keystore can't seal it, the app keeps you
  signed in until it closes, and asks you to sign in again next time.
  A token an older version stored unsealed is removed, so you sign in once more.

## 0.8.0

### Minor Changes

- Picture in picture for a bot's Browser and Computer: the new button in the live view shrinks it to a small
  window over the chat that you drag to any corner. It only watches (the remote window keeps its size), a tap
  expands it, and the app remembers the choice and the corner, so Watch opens it the same way next time.

## 0.7.1

### Patch Changes

- Removed code comments; no behaviour change (ADR 0028).

## 0.7.0

### Minor Changes

- Quiet bots: after a Code hand-off's result or another bot's reply lands in a chat, you see only what the bot
  chose to send you. Its own words fold away with its thinking, the same as on the web.

## 0.6.2

### Patch Changes

- Notifications now always come through Google Play services, so they work without setting anything up. The app
  no longer registers through a UnifiedPush app such as ntfy; a phone registered through one moves to Google the
  next time the app opens. A phone without Play services says so in Settings, Notifications.

## 0.6.1

### Patch Changes

- Notifications: when your server is too old to send phone notifications, Settings now says to update it, instead
  of hiding the Notifications section without a word. The app registers again each time you come back to it, so
  updating the server or allowing notifications in Android settings turns them on without a restart, and Settings
  has "Try again" and "Allow notifications" for the states that need them.

## 0.6.0

### Minor Changes

- Notifications on your phone. After you sign in, the app asks to show notifications and registers with your
  server, through a UnifiedPush app such as ntfy when you have one, else through Google Play services; neither
  needs a Firebase project, so it works for any server. An approval comes with the chat card's buttons (Deny,
  Approve, and Always allow or For this chat), which work once the phone is unlocked, and it goes away when you
  answer it anywhere. Settings shows whether notifications are on and sends a test.

## 0.5.1

### Patch Changes

- Code: a binary file, or one over 2 MB, in a thread's changes now says so ("Binary file. Its contents are not
  shown." or "This file is too large to show here") instead of an empty diff, and a binary file's row is marked
  binary before you open it. The server already holds every harness's diffs to these rules.

## 0.5.0

### Minor Changes

- Code: your coding agents' threads, live. Watch a turn stream, steer it or queue a message for when it ends, stop
  it, allow or deny tool calls and answer questions, and change the model, reasoning and permissions. Start a thread
  in a directory or a project, review its changes (and comment on a project branch's lines), and run its pull
  request: publish, Auto-fix, auto-merge and merge. Code pushes and a bot's hand-off card open the thread in the app.

## 0.4.0

### Minor Changes

- Share to a bot from any app. Tiny Agents shows in Android's share sheet for files, photos, links and text, and
  opens a sheet over the app you shared from: search and pick the bot, see what goes, add a note, attach more and
  send. Your top four bots also show by face in the share sheet as Direct Share targets, and on a long press of the
  app icon, where they open that bot's chat.

## 0.3.1

### Patch Changes

- Republish 0.3.0, whose release build never started: the release now builds on the `instabox-medium` runner. The app is
  unchanged from 0.3.0 (push notification links open the app on the waiting card).

## 0.3.0

### Minor Changes

- Tapping a push notification opens the app instead of the browser: the app claims the server's links
  (`/chats/<bot>?focus=approval:<task>`, sign-in requests, Vault, Routines, Tasks), opens that bot's chat and scrolls
  to the waiting card. Android opens them without asking once the server serves `/.well-known/assetlinks.json`
  (`ANDROID_APP_CERT_SHA256`).

## 0.2.0

### Minor Changes

- 72226c0: Show each bot's avatar, the same DiceBear face the web app draws, in the drawer, the Home top bar, the bot menu,
  an empty chat, messages from other bots and the bot editor (where it previews as you type the name). Tidy the
  navigation: the Home top bar keeps only the menu, the bot and New chat (the duplicate menu button is gone, and the
  model name moved into the bot menu), the drawer's nine workspace places become a compact grid of tiles, and the
  bot menu opens with the bot's face and its places as tiles.

### Patch Changes

- 5755f4b: Clear the app's lint warnings: drop the boilerplate demo strings and icons this app never uses, add
  backup and data-extraction rules that exclude everything (the sealed auth token is useless off this
  device), and silence the obsolete AndroidX lifecycle lint check in `:vnc` and `:terminal`. The sync
  scripts pick up the boilerplate's React Doctor fixes.
- 6d3d4d3: Fixes found testing against a real server. A message sent with a file no longer shows the server's notes for the
  model (`[file attached: …]`, the fenced file text and the tool hint) in its bubble, as the web app already hid
  them. Switching bots no longer leaves the previous bot's face in the top bar. Home refreshes the bot list when the
  app comes back to the foreground, so bots created or pinned in the web app show up.
- b3fdbe7: Fold a chat's routine runs into one quiet line, as the web app does: back-to-back runs on the same day read
  "Process emails from key senders · ran 24× · last 16:20", with failures and runs that need attention called out on
  a second line, instead of one "Routine … ran" line per run. Tapping it lists the latest runs, and every run that
  had a problem, with their output and errors.
