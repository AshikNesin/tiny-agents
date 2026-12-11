# ADR 0082: Hybrid computer-use primitive: persistent daemon, semantic AX, and cache-safe vision

- Status: **proposed** (amends [0006](0006-computer-is-a-desktop-on-the-sandbox-vm.md), [0073](0073-browser-and-computer-sdks.md); builds on [0058](0058-secrets-reach-the-sandbox-through-trusted-paths-only.md), [0080](0080-frozen-tool-surface-and-universal-codemode.md))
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
