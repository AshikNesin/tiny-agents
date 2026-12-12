# ADR 0082: Hybrid computer-use primitive: persistent daemon, semantic AX, and cache-safe vision

- Status: **accepted**; phases 0 to 3 built as recorded under [As built](#as-built), phase 4 not started (amends [0006](0006-computer-is-a-desktop-on-the-sandbox-vm.md), [0073](0073-browser-and-computer-sdks.md); builds on [0058](0058-secrets-reach-the-sandbox-through-trusted-paths-only.md), [0080](0080-frozen-tool-surface-and-universal-codemode.md))
- Date: 2026-12-11

## Context

[ADR 0006](0006-computer-is-a-desktop-on-the-sandbox-vm.md) shipped v1 computer
use as an Xfce desktop on the sandbox VM driven by `scrot` and `xdotool` over
per-call SSH (`packages/computer-sdk/src/x11.ts`), and [ADR 0073](0073-browser-and-computer-sdks.md)
extracted it into `@tiny-agents/computer-sdk`. That architecture got a safe,
zero-network-surface desktop working quickly, but five structural limits now
dominate latency, token cost, and reliability:

1. **Pixel-only observation and mandatory post-action screenshots:**
   `computerDesktop` (`packages/agent/src/toolkits/computer-desktop.ts`) sleeps
   `settleMs` and takes a full JPEG screenshot after every action. The model
   burns ~1.5K–2.4K vision tokens per turn even for deterministic UI
   interactions (clicking a named button, filling a form, toggling a setting)
   that OS accessibility APIs describe in a few hundred text tokens.
2. **Per-call SSH + subprocess overhead and no stale-state guards:**
   Every tool call spawns `xdotool`, `wmctrl`, `xclip`, or `scrot` over SSH.
   Except for `WindowMismatchError` in `typeSecret`, nothing checks whether a
   target window moved, closed, or was covered between observation and click.
3. **Fragmented tool surface and separate browser/desktop displays:**
   `packages/agent/src/toolkits/computer.ts` exposes ~15 granular tools
   (`computer_click`, `computer_move`, `computer_drag`, `computer_scroll`,
   `computer_type`, `computer_key`, etc.), and Chrome runs on a separate X
   display from the desktop. Even though [ADR 0080](0080-frozen-tool-surface-and-universal-codemode.md)
   catalogs the toolkit under `callers: ["tools"]`, the model still has to
   stitch together multiple single-purpose calls instead of batching semantic
   steps with in-call settle waits.
4. **Stepped image eviction still rewrites cached prefixes mid-session:**
   `packages/agent/src/context-trim.ts` drops images in steps of `DROP_STEP`
   once history exceeds `KEEP_IMAGES`. While far better than per-turn eviction,
   dropping every ~10 screenshots still rewrites the cached message prefix
   multiple times during a long desktop run, even when every image is already
   under provider many-image dimension limits (2000 px on Anthropic).
5. **No path to optional local-machine co-working:**
   `ComputerTransport` assumes an X11 desktop over SSH on a sandbox VM, leaving
   no protocol seam for an optional paired local desktop node (macOS / Windows
   / Linux) that operates in the background without stealing the user's cursor
   or focus.

Recent open-source systems and research establish a clear pattern for personal
agents:

- **Hybrid Programmatic + Semantic AX + Visual GUI** (Microsoft Research HCU,
  Oct 2026; A11y-Compressor, ACL 2026): compressed accessibility trees with
  short window-scoped refs, batched actions with in-call settle waits, and
  post-action AX diffs cut end-to-end cost by 46–59% while raising task
  success by 3.6–9.0 percentage points over pixel-first drivers.
- **Dimension-gated batch image eviction** (Hermes Agent `#133999`, Anthropic
  computer-use guidance): downscaling screenshots below 2000 px and holding
  them append-only until approaching a hard provider count or byte ceiling
  preserves ~99% prompt-cache hit rates across long sessions.
- **Background-first delivery and strict lease/frame arbitration** (Cua Driver,
  OpenClaw v2, OpenBot): binding coordinate inputs to a `frameId` with
  unchanged-frame deduplication, checking live target/layout state before
  emitting input, enforcing a monotonic takeover lease epoch, and defaulting
  local-machine drivers to non-foreground delivery.

## Decision

Rebuild the computer-use primitive around five architectural invariants while
preserving `tiny-agents`'s package boundaries ([ADR 0073](0073-browser-and-computer-sdks.md)),
secret-custody guarantees ([ADR 0058](0058-secrets-reach-the-sandbox-through-trusted-paths-only.md)),
and frozen tool surface ([ADR 0080](0080-frozen-tool-surface-and-universal-codemode.md)):

1. **Three-channel escalation ladder (Programmatic → Semantic AX → Visual GUI):**
   - Keep programmatic work on existing sandbox (`exec`, `read_file`,
     `edit_file`, `write_file`), browser CDP, and `codemode` tools.
   - Make **semantic AX** the primary desktop channel: compressed accessibility
     trees (stripped decorative/off-screen nodes, hoisted active modals, short
     refs `wN:rN`), batched actions with in-call `wait: { settle: true }`, and
     post-action **AX diffs** instead of automatic screenshots.
   - Keep **visual GUI** as the explicit fallback for canvases, custom-drawn
     apps, and visual verification: `frameId`-bound coordinate actions,
     pixel-hash unchanged-frame deduplication, full-screen cap at `≤1456 px`
     on the long edge, and full-resolution `region` zoom.
   - Each action reports structured effect evidence (`confirmed`,
     `unverifiable`, `suspected_noop`, `refused`) and an optional escalation
     hint (`px`, `page`, `foreground`), so the agent only takes a screenshot or
     falls back to pixels when semantic readback cannot confirm the change.

2. **Persistent OS daemon over a single multiplexed stream:**
   - Replace per-call `scrot`/`xdotool`/`wmctrl` SSH execs with a single
     persistent desktop daemon speaking newline-delimited JSON-RPC over one
     long-lived stream (SSH channel / `docker exec -i` for sandbox VMs;
     private `0o700` Unix socket or random named pipe for optional local nodes).
   - Inside the daemon, enforce:
     - **Live target & layout guards:** re-verify AX refs and check window
       geometry/occlusion at `(x, y)` immediately before emitting input; abort
       with a fresh diff/frame on drift rather than clicking stale coordinates.
     - **Single input lock & monotonic lease epoch:** owner takeover increments
       the epoch, cancels any in-flight batch, and voids stale tool calls.
     - **Pre-baked desktop stack + unified Chrome display:** include AT-SPI2
       and the daemon in `docker/sandbox/Dockerfile` and `vm-setup.ts`, and
       allow the sandbox browser to run on the same desktop display so browser
       and desktop workflows share one live view.

3. **Compact, frozen, codemode-friendly tool surface:**
   - Collapse the granular pointer/keyboard/window tools in
     `packages/agent/src/toolkits/computer.ts` into four cataloged tools
     (callable via `call_tool` or inside durable `codemode` scripts):
     - `computer_ax` (`observe`, `act`, `windows`, `apps`, `clipboard`)
     - `computer_gui` (`capture`, `zoom`, `act`)
     - `computer_fill_secret` (blind vault injection with live window/ref guard)
     - `computer_request_takeover` (owner handoff for 2FA, payments, CAPTCHAs)
   - Keep `tools[]` byte-stable per session per [ADR 0080](0080-frozen-tool-surface-and-universal-codemode.md).

4. **Prompt-cache-first image lifecycle:**
   - Update `packages/agent/src/context-trim.ts` from a low fixed `KEEP_IMAGES`
     threshold to a **dimension-gated ceiling**: when all tool images in the
     request are `≤2000 px` per side (enforced on capture at `≤1456 px`), keep
     images append-only until approaching the provider's hard image count or
     payload byte budget (e.g. 80 images or 20 MB), then retire a batch in one
     shot. User-uploaded images are counted toward the budget and never
     evicted.

5. **Dual-mode transport behind `ComputerTransport`:**
   - **Sandbox VM (default):** dedicated Linux desktop with AT-SPI2 + X11/XTest
     (and optional Wayland later). Because the agent owns the desktop,
     foreground input is safe, fast, and isolated from the owner's machine.
   - **Optional paired local node (future phase):** native macOS (`AXUIElement`
     - `ScreenCaptureKit`), Windows (`UIA3` + Win32), and Linux (`AT-SPI2`)
       providers behind the same daemon protocol, defaulting to strict
       **no-foreground (background) delivery** with per-app opt-in and
       hard-blocked destructive shortcuts.

## Phased migration plan

The migration preserves backward compatibility across `@tiny-agents/computer-sdk`,
`@tiny-agents/sandbox`, and `@tiny-agents/agent` at every step, keeping each
phase independently shippable and testable.

### Phase 0 — Cache-safe image policy & frame deduplication (low risk, immediate win)

- **Scope:** `packages/agent/src/context-trim.ts`, `packages/computer-sdk/src/x11.ts`, `packages/agent/src/toolkits/computer-desktop.ts`.
- **Changes:**
  - Replace the fixed low-count image eviction trigger in `context-trim.ts`
    with dimension-gated batch eviction (header-only PNG/JPEG dimension check;
    high ceiling when all images are `≤2000 px`, strict 20-image fallback when
    any image exceeds 2000 px, plus a request byte cap).
  - Cap captured desktop screenshots at `≤1456 px` on the long edge and hash
    each frame in `computer-sdk` so unchanged frames return lightweight
    metadata instead of re-embedding duplicate pixels.
  - Add an opt-out flag (`screenshot: false` or `observe: "none" | "shot"`)
    on batched `computer_actions` so multi-step calls stop paying mandatory
    intermediate screenshots.
- **Exit criteria:** Unit tests in `tests/server/app/agent/context-trim.test.ts`
  verify zero prefix rewrites below the dimension-gated ceiling and intact
  fallback when a `>2000 px` image is present; unchanged consecutive frames
  emit no duplicate image block.

### Phase 1 — Persistent desktop daemon on the sandbox VM (replaces per-call SSH)

- **Scope:** `packages/computer-sdk/src/` (new daemon transport alongside `x11.ts`),
  `packages/computer-sdk/src/vm-setup.ts`, `docker/sandbox/Dockerfile`,
  `packages/sandbox/src/computer-sessions.ts`.
- **Changes:**
  - Introduce a single persistent Linux desktop daemon (`computer-daemon`)
    launched inside the sandbox display session and reached over one
    multiplexed SSH/exec stdio stream (no new ports).
  - Move `screenshot`, `actions` (with in-call `wait: { settle: true }`),
    window/app listing, clipboard, and `typeSecret` onto the daemon with a
    single input lock and monotonic lease epoch wired to `computer-sessions.ts`.
  - Add **GUI layout guards**: bind every coordinate action to `frameId` and
    abort before emitting input if the window under `(x, y)` moved, closed, or
    changed z-order.
  - Pre-bake the daemon and AT-SPI2 runtime packages (`at-spi2-core`,
    `python3-pyatspi` / native bindings) into `docker/sandbox/Dockerfile` and
    `COMPUTER_PACKAGES` in `vm-setup.ts`.
- **Exit criteria:** Existing `computer-sdk.test.ts`, `computer-x11.test.ts`,
  and `computer-toolkit.test.ts` pass against the daemon transport; median
  action-batch latency drops from multiple SSH round trips to one stream RPC;
  stale-layout clicks are rejected before input is emitted.

### Phase 2 — Semantic AX channel (`AX` observe, batched actions, and diffs)

- **Scope:** `packages/computer-sdk/src/desktop.ts`, daemon AT-SPI2 backend,
  `packages/agent/src/toolkits/computer.ts`.
- **Changes:**
  - Extend `ComputerDesktop` with `axObserve(options)` and `axAct(actions)`
    returning compressed AX working trees (`wN:rN` refs, modal hoisting,
    pruned decorative/off-screen nodes) and post-action `ax_diff` + `effect`
    status (`confirmed` | `unverifiable` | `suspected_noop` | `refused`).
  - Enable `GTK_MODULES=gail:atk-bridge`, `QT_ACCESSIBILITY=1`, and
    `ACCESSIBILITY_ENABLED=1` in the Xfce desktop session launcher so apps
    expose AT-SPI2 trees on startup.
  - Add live AX target guards inside the daemon before every semantic action.
  - Expose `computer_ax` and `computer_gui` in `packages/agent/src/toolkits/computer.ts`
    and make `computer_ax` the documented default in the toolkit stance,
    falling back to `computer_gui` only on `unverifiable`/`suspected_noop` or
    canvas apps.
- **Exit criteria:** Standard desktop flows (launcher, file manager, text
  editor, system settings, browser chrome) complete with zero or one
  verification screenshot; token usage on multi-step desktop traces drops by
  ≥40% vs. Phase 0 baseline.

### Phase 3 — Tool surface consolidation & unified sandbox display

- **Scope:** `packages/agent/src/toolkits/computer.ts`,
  `packages/browser-sdk/src/sandbox/`, `packages/sandbox/src/live-sessions.ts`,
  `apps/web/src/client/components/live/`.
- **Changes:**
  - Retire the ~15 legacy single-action `computer_*` tools (keeping only
    `computer_ax`, `computer_gui`, `computer_fill_secret`, and
    `computer_request_takeover`), per [ADR 0050](0050-retired-modules-stay-gone.md).
  - Optionally run the sandbox's Chrome on the same desktop X display so
    browser CDP tools and desktop AX/GUI tools operate on one shared live view
    and takeover surface.
  - Add codemode recipes / replayable skill recording for verified `computer_ax`
    batches.
- **Exit criteria:** Tool surface shrinks to 4 cataloged computer tools;
  `pnpm verify:static` and `pnpm test:all` pass; single live view supports
  seamless handoff between browser CDP and desktop control.

### Phase 4 — Optional paired local desktop node (macOS / Windows / Linux)

- **Scope:** New `ComputerTransport` implementation + local node helper
  (outside the sandbox VM).
- **Changes:**
  - Implement native daemon backends for macOS (`AXUIElement` +
    `ScreenCaptureKit` + `SLPSPostEventRecordTo`), Windows (`UIA3` + Win32),
    and Linux (`AT-SPI2` + X11/Wayland) speaking the exact Phase 1–2 JSON-RPC
    protocol.
  - Enforce the **no-foreground contract** by default on local nodes, with
    explicit per-action escalation to foreground only when requested and
    permitted by policy.
  - Direct-spawn the daemon from the host app so OS Accessibility and Screen
    Recording grants attribute to the app itself, with a pinned `0o700`
    control socket / named pipe.
- **Exit criteria:** Local desktop node plugs into `createComputerSessions`
  behind `ComputerTransport` without changing agent-facing tool schemas, and
  background actions do not steal focus or warp the owner's cursor.

## Consequences

- **Token and latency savings:** Most desktop turns exchange compact AX diffs
  instead of full-screen JPEGs, and append-only dimension-gated image history
  avoids mid-session prompt-cache invalidation.
- **Higher reliability:** Batched actions with in-call settle waits and
  daemon-side live target/layout guards eliminate race-condition misclicks and
  stale-coordinate bugs.
- **Clean security boundary preserved:** Sandbox VMs remain the default
  isolation boundary for untrusted screen content, `computer_fill_secret`
  keeps passwords out of model context, and local-node control is strictly
  opt-in with background-first delivery.
- **Implementation cost:** Maintaining a persistent daemon (and eventually
  native OS providers for Phase 4) is more engineering than shelling out to
  `xdotool` and `scrot`. Starting with a Linux-only daemon in Phases 1–2
  captures the majority of the token and reliability gains before taking on
  cross-platform native bindings in Phase 4.

## Alternatives considered

- **Keep pixel-only `xdotool`/`scrot` and rely on better vision models:**
  Even strong native GUI models (e.g., UI-TARS) pay the full vision-token and
  latency cost on every turn and cannot verify semantic state without another
  screenshot. Keeping pixels as the _fallback_ channel gets the best of both.
- **Adopt `cua-driver` directly as the only backend:**
  `cua-driver` solves cross-platform background delivery well, especially for
  shared local desktops (Phase 4), and remains a viable native provider behind
  the daemon/transport seam. However, `cua-driver` is single-action-per-call
  and optimized for shared desktops rather than dedicated sandbox VMs where
  HCU-style batched AX actions, in-call waits, and AX diffs deliver the
  largest token reduction.
- **Expose separate tools per OS or per channel capability:**
  Rejected to keep `tools[]` small, frozen, and cache-safe per
  [ADR 0080](0080-frozen-tool-surface-and-universal-codemode.md); platform
  capabilities are negotiated by the daemon and reported in observation
  metadata and structured refusals.

## As built

Phases 0 to 3 shipped together on 2026-12-11. Where the code differs from the
plan above, this section is the record.

- **A helper per call, not a daemon on a stream.** `SandboxConnection` has
  `exec`, `pty` and `forward`, and no exec that stays open; its SSH
  connection is pooled, so one `exec` costs one channel, not a new login. The
  thing a long-lived process was needed for is remembering which ref means
  which element between `observe` and `act`. A file in the profile directory
  does that. So the VM runs a Python script
  (`packages/computer-sdk/src/helper-script.ts`) once per call: it reads one
  JSON request per line on stdin and writes one JSON reply per line, which is
  the protocol decision 2 describes. Keeping the script open on a stream later
  changes the transport and nothing else. Measured on a real Xfce window
  manager and Mousepad, `observe` took 0.12 s and a three-action batch with
  its settle waits 1.9 s. The price is a Python start per call and settling by
  polling the tree instead of listening for its events.
- **The input lock and the lease epoch are two files.** The helper holds
  `flock` on a lock file for the length of a request. When the owner takes
  over, `ComputerDesktop.interrupt` writes a higher number to the epoch file;
  the helper compares each request's epoch with the file before every action
  of a batch and stops when it is behind.
- **A semantic click is a real pointer click.** The helper moves the pointer
  to the element's centre, raises its window if another is in front, checks
  that the window under the pointer belongs to the element's process, then
  clicks. AT-SPI's own `doAction` was not used: it can block the caller while
  the dialog it opened is on screen.
- **Actions can name their target.** Hidden menu items are left out of the
  tree, so a ref for "Save As" does not exist until the File menu is open. An
  action may give a name instead of a ref and is resolved when it runs, so a
  menu path is one call. A name that fits several elements is refused with
  the candidates listed.
- **A frame binds the whole window layout.** A coordinate action is refused
  when any managed window's position or size, or the active window, differs
  from the frame's. The per-point z-order check in decision 2 needs the
  stacking list, which xfwm4 did not publish in testing.
- **No second resizer.** The desktop defaults to 1280x800 and may be at most
  1920x1200 (`parseDesktopSize`), and pi-durable's `fit-images` extension
  already resizes any tool image over the model's limit and tells the model
  the scale. The 1456 px cap is therefore met by the default and not enforced
  by new code.
- **Unchanged frames are skipped only after `act`.** An explicit `capture`
  always returns the picture, because a compaction may have removed the one
  the model saw.
- **Reads never ask.** A tool has one permission, and `computer_ax` mixes
  reading with acting. Its gate plans per call (`gate.plan` in
  `packages/agent/src/toolkits/computer.ts`): observing never asks, acting
  follows the owner's setting, and closing a window, a closing shortcut and
  reading the clipboard always ask, as their own tools did.
- **The image ceiling trades tokens for cache hits.** The numbers are
  `ROOMY_KEEP_IMAGES` and `ROOMY_DROP_STEP` in
  `packages/agent/src/context-trim.ts`. A run that takes many screenshots now
  carries more of them in every request; cached input is billed at a fraction
  of fresh input, so this costs less than a rewrite only when rewrites were
  missing the cache. This was not measured against a provider.
- **What cannot be read says so.** Icon grids (the settings manager, the file
  manager's icon view, the desktop itself) publish an element with nothing
  inside it. Such an area is listed as `pixels only` with the region to pass
  to `computer_gui zoom`, and a window with no elements as `nothing readable
  here`, so the model does not take an empty list for an empty window.
- **Chrome on the desktop reads as text.** The desktop already opens the
  bot's browser profile in its own Chrome (`DESKTOP_CHROME` in
  `packages/computer-sdk/src/vm-setup.ts`). That launcher now passes
  `--force-renderer-accessibility`, without which Chromium publishes only an
  empty frame. With it the toolbar and the page's text are elements like any
  other. The browser toolkit's Chrome still runs on its own display.
- **A batch can come back aimed by name.** `computer_ax act` with
  `recipe: true` returns, for a confirmed batch, the same actions with every
  ref replaced by the element's name and role. Refs differ from one desktop
  to the next and names do not, so this is what can be run again or kept
  with `save_skill`. A step aimed at a nameless element or at a window ref
  has no such form, and the result says which step. Nothing is recorded
  unless asked.
- **Not built:** a helper that stays open on one stream, the browser
  toolkit's Chrome on the desktop's display, a Wayland backend, and phase 4.
  Phase 4 needs macOS and Windows machines to build and test on.
- **Run on a real VM.** On an Instabox VM (Debian 13, the full Xfce session)
  through `createX11ComputerTransport`: Mousepad (type, File, Save As, fill
  the name, Escape), Thunar, the settings manager, the terminal (a command's
  output read as text), Chromium (open, go to a page by filling the address
  bar, read the page), a screenshot and a click and typing at its
  coordinates, a refused stale frame, a takeover, and a recipe run again. The
  requests went through Instabox's HTTP exec, not SSH, because the machine
  the check ran from has no SSH route: each call took 0.9 to 2.5 s there,
  about 0.8 s of it the HTTP round trip. That run found two faults, both
  fixed: desktop commands gave apps a relative `XDG_CONFIG_HOME`, with which
  Chromium does not start (`desktopCommand` now makes the profile path
  absolute), and a panel that hides behind a dialog came back under a new
  ref (refs of the last `HIDDEN_WINDOWS` hidden windows are now kept).
- **Not verified:** the success and cost figures quoted in Context come from
  the research that produced this ADR and were not reproduced, and the image
  ceiling was not measured against a provider. What was measured: Mousepad's
  window reads as 9 lines of text, against one 1280x800 JPEG per look before.
