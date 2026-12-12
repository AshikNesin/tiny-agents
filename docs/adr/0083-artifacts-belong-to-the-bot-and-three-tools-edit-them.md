# ADR 0083: Artifacts belong to the bot, and three tools edit them

- Status: **accepted** (amends [0053](0053-artifacts-are-tool-written-versions-in-a-sandboxed-frame.md))
- Date: 2026-12-12

## Context

ADR 0053 gave the model five artifact tools, scoped artifacts to one
conversation under a slug the model chose, and made every change carry the
`base_version` it was built on. Using it showed four costs:

- **Lost work.** A new chat, a routine run or an outside assistant could not
  find or continue an artifact made elsewhere, because the slug was unique
  only per conversation.
- **Tokens spent on recovery.** A failed edit returned one line, and the
  prescribed recovery was a whole read: thousands of input tokens to fix one
  mismatched line. One failing edit in a batch of twenty threw the other
  nineteen away.
- **Two vocabularies.** The artifact tools used `old_string`/`new_string`;
  the file tools use `old_text`/`new_text`. `create_artifact` and
  `rewrite_artifact` were one operation with two preconditions.
- **Bookkeeping in the model.** `base_version` made the model carry a number
  the server already knew.

The research behind this is in `docs/research-notes/artifact/` (start with its `README.md`).

## Decision

- **Artifacts belong to the bot.** `artifact_read` with no id lists the bot's
  artifacts, newest change first, marking those from this chat. Each version
  records the conversation that wrote it.
- **The server issues the id.** A new artifact gets `art_` and six base-36
  characters. Artifacts made before this keep their slug as their id; where a
  bot has two with the same old slug, the one from the asking conversation
  wins, then the newest.
- **The filename decides how it shows.** `artifact_write` takes a `name`; its
  extension maps to the existing kinds (`kindOfName` in
  `packages/agent/src/toolkits/artifacts.ts`). A rename that would change the
  kind is refused: a new kind is a new artifact until versions carry their
  own media type.
- **Three tools** (`packages/agent/src/toolkits/artifacts.ts`), still
  cataloged per ADR 0080:
  - `artifact_write({id?, title?, name?, content})`: create (no id), or
    replace whole (id).
  - `artifact_edit({id, edits:[{old_text, new_text, replace_all?}]})`: exact
    replacement on the latest version. If an exact match fails, one retry
    matches whole lines ignoring trailing whitespace and `\r`, and accepts
    only a unique hit. Edits that match are saved as one version; each that
    fails is reported with the closest text and its line numbers
    (`packages/agent/src/toolkits/artifacts-edit.ts`).
  - `artifact_read({id?, version?, offset?, limit?, search?})`: list with no
    id; otherwise the whole of a small artifact, the first 40 lines of one
    over 30,000 characters, a line window, or the lines matching a search
    with three lines around each.
- **Content that already exists is copied, never retyped.** `artifact_write`
  takes `from` instead of `content`: a sandbox path, `attachment:ID` or
  `artifact:ID@version`. The server reads the bytes (through the same
  `SandboxConnection` that `copy_attachment_to_sandbox` uses, passed to the
  artifacts plugin by `artifacts.plugin.ts`), so a report a script built
  costs the model a few dozen tokens instead of the whole file twice.
  `artifact_read({id, to})` is the reverse: it writes the artifact into the
  sandbox and returns one line.
- **Images and other files are artifacts too.** Two kinds, `image` (.png,
  .jpg, .gif, .webp) and `file` (.pdf, .zip, office files, audio, video, or
  any source that is not UTF-8 text), hold bytes. Migration 0050 adds
  `artifact_blobs`, keyed by SHA-256 so a restore or a copy stores nothing
  twice, and `artifact_versions.blob_sha256`. Bytes arrive only through
  `from`, up to 10 MB (`MAX_ARTIFACT_BYTES`). `artifact_read` returns one
  line of metadata for them, `to` copies the bytes out, and `artifact_edit`
  refuses them. An artifact stays text or binary for life.
- **A raw route serves any version's bytes**:
  `/api/v1/bots/:id/artifacts/:artifactId/versions/:seq/raw`
  (`artifacts.routes.ts`). Every response carries
  `Content-Security-Policy: default-src 'none'; sandbox`, `nosniff`,
  `no-referrer` and `noindex`. `.html` and `.svg` are served as pages under
  the frame shell's own policy (`sandbox allow-scripts` and the
  `ARTIFACT_FRAME_CSP` deny-list), wrapped the same way the shell wraps them
  (`artifactPage` in `artifacts.frame.ts`), so the document gets an opaque
  origin: no cookies, no storage, no network. This is how the web panel's
  "Open in new tab" and the Android app show pages. An image whose bytes
  sniff as PNG, JPEG, GIF or WebP is inline with that type; other text is
  inline as `text/plain`; everything else is an `application/octet-stream`
  attachment. Guests of the bot may read it.
- **Android renders the same contract.** Tool rows with `artifact` show a
  card that opens the artifact screen; the drawer has an Artifacts library
  (`mobile/android/app/src/main/kotlin/groot/mobile/feature/artifacts/`).
  Markdown and code render natively. Images load through the app's
  authenticated client. Pages load the raw route in a WebView with file and
  content access off, no JavaScript interface, no DOM storage and no
  navigation: a link asks before it opens in the browser. The bearer token
  goes only on the WebView's first request. Files download through
  `DownloadManager` with the same header.
- **The server tracks what each chat has seen.** `artifact_seen` holds the
  last version each conversation wrote or read. A whole write onto an
  existing id is refused when the head is newer than that, or when the chat
  never read it. The safety check stays on and required; the model no longer
  carries its input. An edit needs no such check: it applies to the head, and
  an exact match against text the owner changed fails loudly.
- **HTML fragments get a page.** The frame shell
  (`artifacts.frame.ts`) wraps HTML that does not start with `<!doctype` or
  `<html>` (after comments) in a plain light page with a small default
  stylesheet. The stored version stays as the model wrote it. A model can
  write `<h1>…</h1><table>…` and skip the boilerplate.
- **One library on a shelf.** `/api/v1/artifact-lib/chart.js` serves Chart.js
  4 from the root dependency, and the frame's `script-src` adds `'self'`
  (`ARTIFACT_FRAME_CSP`). `'self'` rather than a path, because behind a
  reverse proxy the server does not know its public origin, and the client's
  `csp` attribute must match the response exactly. What `'self'` adds is
  bounded: the frame is still an opaque origin, its requests carry no
  session cookie, and `connect-src 'none'` blocks every call; at most a page
  can run the app's own scripts inside its sandbox. Checked in Chromium
  against the running app: the chart renders, `document.cookie` throws, a
  `fetch` to the API is refused. Firefox and Safari are unchecked.
- **The owner can edit the source.** `POST
  /api/v1/bots/:id/artifacts/:artifactId/versions` with `{baseSeq, content}`
  saves an `edit` version by the owner, refused with 409 when the head moved
  and with 400 for images and files; guests get 403. The panel's Source tab
  shows Edit on the latest version of a text artifact.
- **The bot hears about it.** The artifacts plugin's `context` hook
  (`artifactNotices` in `artifacts.service.ts`) adds one line per artifact
  this chat has seen whose head is newer and was written by the owner:
  "The owner changed art_x "Title" to v5 after you saw v3. Read it before you
  change it." The line goes away when the chat reads it. The hook lands in a
  system prompt section, so the notice costs one prompt-cache rebuild when it
  appears and one when it goes; owner edits are rare enough to pay that.
- **Stored permissions move with the names.** Migration 0049 maps
  `create_artifact`/`rewrite_artifact` to `artifact_write`,
  `edit_artifact` to `artifact_edit`, and `read_artifact`/`list_artifacts`
  to `artifact_read`, taking the stricter setting where two merge.

## Consequences

- A partly applied edit batch can show the owner a half-finished version for
  one turn. Every version stays restorable.
- The model must list before it can continue an old artifact from a new
  chat, and read before it can replace one whole: one small call each.
- A model that copied a stale `old_text` gets the nearby lines back instead
  of reading the whole artifact.
- Rendering, the frame, guest access, append-only versions and replay by
  source key are unchanged from ADR 0053.
- Blobs are not collected when their artifact goes; they are shared by hash,
  so dropping one needs a reference count. Collect them when the space
  matters.
- The shelf is a list someone keeps; it holds one library until a real need
  shows for a second.
- PDFs download rather than preview: browsers' PDF viewers do not run inside
  a sandboxed response.
