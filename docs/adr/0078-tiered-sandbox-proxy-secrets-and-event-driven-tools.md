# ADR 0078: Tiered sandbox execution, proxy-custody secrets, and event-driven tools

- Status: **accepted** (amends [0013](0013-one-sandbox-connection.md), [0054](0054-a-sandbox-machine-below-the-connection.md), [0058](0058-secrets-reach-the-sandbox-through-trusted-paths-only.md), [0071](0071-where-the-sandbox-runs-is-a-plugin.md), [0072](0072-provider-machines-live-in-the-sandbox-sdk.md))
- Date: 2026-12-10
- Implementation status: Phase 1 (new sandbox tools, shared read/edit/truncation IO, background process registry), QuickJS `codemode`, and the local OS-isolated runtime (`bwrap`/`Seatbelt`) + `local` sandbox place plugin are implemented. Follow-ups still planned: `libkrun` microVM backend and runtime-pushed process wake-ups.
- Not in force: pillar 2 and Phase 3, the host-side egress and credential proxy. It was built in `packages/sandbox-sdk/src/proxy/` but never wired into the app (the sandbox plugin passed no proxy to `createSandboxToolkit`), so it was removed. `exec` still passes secrets over stdin into a confined `systemd-run` with an egress allowlist (`packages/agent/src/toolkits/sandbox-egress.ts`), and `systemd-run` confinement stays. The design question is open in issue #765.

## Context

`tiny-agents` currently models the sandbox as a single remote SSH VM behind
`SandboxConnection` (`packages/sandbox-sdk/src/ssh/sandbox-connection.ts`) and
`SandboxMachine` (`packages/sandbox-sdk/src/ssh/machine.ts`), exposed to
personal bots through `createSandboxToolkit`
(`packages/agent/src/toolkits/sandbox.ts`) with three tools (`run_command`,
`read_file`, `write_file`).

For a personal, always-on agent, that design creates four compounding sources of
user friction and token waste:

1. **Transport and setup tax:** Every backend — including a local sandbox —
   speaks SSH/SFTP over `ssh2`. Egress confinement in
   `packages/agent/src/toolkits/sandbox-egress.ts` shells out to `systemd-run`
   with passwordless `sudo`, which fails on standard local Docker containers and
   non-systemd images.
2. **Secret-injection friction and residual exposure:** `run_command` passes
   vault secrets into the sandbox process environment via a stdin prelude and
   requires owner approval on every call. Even with ADR 0058's fd-9 hardening
   for `git`, real credentials still enter the guest VM where prompt-injected
   code or same-user processes can race them.
3. **Token-heavy tool surface:** Personal bots lack an `edit` tool and
   line-ranged `read` (unlike `packages/agent/src/toolkits/coding.ts`), forcing
   full-file rewrites or brittle `sed`/Python one-liners. `read_file` uses a
   fixed 200 KB cap rather than a context-window-aware budget. Meanwhile,
   `@earendil-works/pi-codemode` is already installed for `browser-run.ts`, but
   general multi-step tool and MCP orchestration still pays full prompt-schema
   and intermediate-result token taxes.
4. **Polling loops and blind truncation:** `detached: true` in `run_command`
   returns a bare PID and writes to `/tmp/ta-detached-$$.log`, pushing models
   into `sleep && cat` loops that re-read the same log tail. `execCapped`
   (`packages/agent/src/toolkits/sandbox-io.ts`) truncates output at 30,000
   characters without preserving the full log path or offering cursor-based
   reads.

## Decision

Rebuild the sandbox primitive and its agent tools around four architectural
pillars:

### 1. Tiered execution behind a transport-neutral `SandboxRuntime`

Replace SSH as the universal protocol with a narrow, transport-neutral
`SandboxRuntime` interface (`exec`, `spawn`, `process`, `fs`, `forward`,
`terminal`, `snapshot`, `close`) in `@tiny-agents/sandbox-sdk`, backed by three
automatic tiers:

- **Tier 0 — In-process Wasm/QuickJS (`codemode`):** Sub-millisecond execution
  via `@earendil-works/pi-codemode` with zero filesystem or network access
  except host-injected tool bindings. Used for multi-step tool orchestration,
  MCP filtering, and data transforms.
- **Tier 1 — Zero-config local sandbox (default for self-hosting):** Embedded
  `libkrun` microVM (Gondolin-style: real Linux kernel, snapshot/resume, no
  Docker daemon or SSH keys on macOS Apple Silicon and Linux KVM), with
  automatic fallback to native OS isolation (`Seatbelt` on macOS,
  `bubblewrap`/`Landlock`/`seccomp` on Linux) or the local container. Speaks a
  structured RPC protocol over `vsock`/Unix socket instead of SSH.
- **Tier 2 — Remote/cloud microVM:** Existing `SandboxPlace` plugins
  (`vm-sandbox`, `microvm-sandbox`, `instabox-sandbox`, `exedev-sandbox`)
  continue to work via an SSH adapter implementing `SandboxRuntime`, while new
  providers can speak the structured guest-agent RPC directly over HTTPS/WS.
  Idle remote runtimes are reaped automatically with persistent `/workspace`
  volumes or VM snapshots.

### 2. Host-side proxy-custody secrets and egress

Move egress enforcement and API credential injection out of `systemd-run` inside
the guest and into a **host-side egress proxy** attached to the sandbox network
boundary:

- **Placeholder tokens in the guest:** Vault items configured for HTTP/API use
  are injected into the sandbox environment as opaque, per-session placeholder
  tokens (e.g. `ta_ph_<id>`). Real secret values never enter the sandbox.
- **Boundary enforcement:** The host proxy enforces a default-deny or
  owner-configured egress allowlist, blocks loopback/RFC1918/cloud-metadata
  upstream IPs after DNS resolution (closing DNS-rebinding SSRF), swaps
  placeholder tokens for real credentials only on matching `(host, method,
  pathPrefix)` rules, and redacts any echoed secret in upstream responses.
- **Approval policy shift:** Because proxy-custody credentials cannot be
  exfiltrated to unauthorized hosts, routine read/API calls no longer require
  per-command owner approval. Approval gates focus on irreversible external side
  effects (destructive writes, publishing, messaging, money movement) and a
  narrow, explicitly approved **box-custody** escape hatch for non-HTTP
  protocols that require raw keys.

### 3. A 5-primitive, event-driven, token-effective tool surface

Unify the personal-bot sandbox toolkit (`packages/agent/src/toolkits/sandbox.ts`)
and share core primitives with `coding.ts` around five tools:

1. **`exec(command, { cwd?, yield_ms?, timeout_ms? })`**
   - **Session continuity without fragile PTYs:** Spawn-per-call execution with
     an atomic session snapshot (`mktemp` + `mv`) preserving `cwd`, exported
     environment variables, and shell functions across calls.
   - **Auto-backgrounding (`yield_ms`, default 15s):** Fast commands return
     inline; long-running commands seamlessly transition to background and
     return `{ task_id, status: "running", log_path, offset, output_tail }`
     instead of timing out and killing in-flight work.
   - **Middle-out truncation + full log on disk:** Return head + tail with exact
     omitted line/byte counts and the `log_path` on disk.
   - **Honest exits & untrusted fencing:** Report signal exits honestly (`137`,
     `143`), annotate benign non-zero exits (e.g. `grep` exit 1 = no matches),
     and wrap command output in untrusted-data delimiters.
2. **`process(action, { task_id, from_offset?, wait_for?, input? })`**
   - Actions: `wait`, `read`, `write`, `kill`, `list`.
   - **`from_offset` cursor reads** so the model never pays tokens for bytes it
     already read.
   - **Wait modes (`now` | `next_write` | `exit`)** plus runtime-pushed wake-ups
     for multi-minute jobs, eliminating `sleep` polling loops.
   - Safe teardown (`SIGTERM → grace → SIGKILL`) scoped strictly to the harness
     process group, by `task_id`, PID, or port.
3. **`read(path, { offset_line?, limit_lines? })`**
   - Line-numbered slices with a **context-window-aware output budget** scaled
     to the active model, native multimodal pass-through for images, and concise
     metadata for binaries.
4. **`edit(path, ...)` and `write(path, content)`**
   - Exact search-and-replace `edit` (sharing diff machinery with `coding.ts`,
     optionally exposing unified `apply_patch` only for model families suited to
     it) plus atomic temp+rename `write`.
5. **`codemode(code)`**
   - Promotes `@earendil-works/pi-codemode` to a first-class toolkit with
     deferred tool discovery (`searchTools`, `describeTool`) for MCP servers and
     multi-step personal integrations, keeping schemas and intermediate payloads
     out of conversation history.

### 4. Session-aware isolation, two-zone storage, and diagnostics

- **Trust-tier isolation:** Owner main sessions get persistent `/workspace`
  access; untrusted surfaces (guest chats, webhooks, external-content routines)
  automatically run in ephemeral sandboxes with `workspaceAccess: "ro"` or
  `"none"`.
- **Two-zone filesystem:** Persistent `/workspace` (with double-resolved symlink
  checks on any host bind mounts) plus ephemeral `/scratch` for builds and logs.
- **Resource governance:** Enforce VM or cgroup v2 memory/CPU/PID budgets so a
  runaway command cannot OOM the `tiny-agents` server.
- **Diagnostics:** Expose a single `sandbox explain` / status inspector showing
  active tier, mount access, egress rules, and credential bindings.

## Phased Implementation Plan

### Phase 1: Token-effective tool surface (no backend break)

- **Goal:** Capture the largest token and UX wins immediately on top of the
  existing `SandboxConnection`.
- **Changes:**
  - Extract shared `read` (line-ranged, context-window-aware cap) and `edit`
    (search-and-replace + unified diff) from
    `packages/agent/src/toolkits/coding.ts` into `packages/agent/src/toolkits/sandbox-io.ts`
    and expose them in `packages/agent/src/toolkits/sandbox.ts`.
  - Upgrade `run_command` → `exec` with atomic session env/cwd snapshotting,
    `yield_ms` auto-backgrounding, middle-out truncation with on-disk log paths,
    honest signal/benign exit reporting, and untrusted output fencing.
  - Add `process` (`wait`, `read` with `from_offset`, `write`, `kill`, `list`)
    backed by a per-session process registry and runtime wake-ups.
  - Keep `run_command`/`read_file`/`write_file` aliases temporarily if needed
    for in-flight transcripts, then retire them per ADR 0050.
- **Verification:** Unit and integration tests in
  `tests/server/app/agent/sandbox-toolkit.test.ts` proving cursor reads never
  duplicate bytes, `yield_ms` transitions without killing the command, `edit`
  applies minimal diffs, and session `cwd`/env survives across `exec` calls.

### Phase 2: First-class `codemode` and deferred MCP discovery

- **Goal:** Cut prompt-schema bloat and multi-turn ping-pong across MCP servers
  and personal integrations.
- **Changes:**
  - Generalize the `@earendil-works/pi-codemode` harness used in
    `packages/agent/src/toolkits/browser-run.ts` into a dedicated `codemode`
    toolkit with deferred MCP/integration summaries and in-script
    `searchTools()` / `describeTool()`.
  - Route high-fanout MCP servers to deferred mode by default while keeping
    direct tool calling available for small, always-used toolkits.
  - Enforce the same tool-gate checks (ADR 0014, ADR 0067) on every host-bound
    call invoked from inside QuickJS.
- **Verification:** Prompt-token budget tests comparing eager vs. deferred MCP
  registration, plus gate-enforcement tests ensuring `codemode` scripts cannot
  bypass owner-only or approval-gated tools.

### Phase 3: Host-side egress and credential proxy

- **Goal:** Eliminate `systemd-run`/`sudo` confinement failures and per-command
  secret approvals while strengthening ADR 0058's threat model.
- **Changes:**
  - Build a host-side HTTP/HTTPS egress & credential proxy module in
    `packages/sandbox-sdk/src/proxy/` with domain/CIDR allowlists, post-DNS
    private/metadata IP blocking, `(host, method, pathPrefix)` placeholder
    substitution, and response secret redaction.
  - Wire the vault broker (`packages/agent/src/toolkits/vault.ts`) to issue
    per-session placeholder leases for proxy-custody items; restrict raw
    env/fd injection to an explicit box-custody opt-in.
  - Retire `systemd-run` wrapping in
    `packages/agent/src/toolkits/sandbox-egress.ts` once proxy routing is active
    on all supported backends.
- **Verification:** Security tests in
  `tests/server/app/agent/sandbox-secrets.test.ts` verifying placeholder tokens
  are swapped only for allowed host/method/path tuples, blocked for stray hosts
  or DNS-rebound loopback/IMDS IPs, and redacted if echoed in responses.

### Phase 4: Transport-neutral `SandboxRuntime` and zero-config local Tier 1

- **Goal:** Make self-hosted personal sandboxes work out of the box with no
  SSH keys, no Docker requirement on supported hosts, and sub-second startup.
- **Changes:**
  - Introduce `SandboxRuntime` in `packages/sandbox-sdk/src/runtime.ts` and wrap
    the existing `SandboxConnection` as an SSH adapter so all current
    `SandboxPlace` plugins (`vm-sandbox`, `microvm-sandbox`, `instabox-sandbox`,
    `exedev-sandbox`) keep working unchanged.
  - Add a local Tier-1 `SandboxPlace` plugin backed by an embedded `libkrun`
    microVM (with OS-sandbox fallback: `Seatbelt` / `bubblewrap` + `Landlock`)
    communicating over `vsock`/Unix socket with a minimal guest agent, plus
    automatic idle snapshots and cgroup/VM memory caps.
  - Add session-scoped `workspaceAccess` (`rw` / `ro` / `none`) and a
    `sandbox explain` diagnostic endpoint/UI card in Settings.
- **Verification:** Cross-backend contract tests in
  `tests/server/app/agent/sandbox-sdk.test.ts` running the same `exec`,
  `process`, `fs`, proxy-egress, and isolation assertions against both the SSH
  adapter and the local Tier-1 runtime.

## Consequences

- **Lower token spend:** Line-ranged `read`, surgical `edit`, `from_offset`
  cursor reads, middle-out truncation, and `codemode` deferred MCP loading cut
  both baseline prompt tokens and multi-turn shell/tool chatter.
- **Less user friction:** Self-hosted setups work without SSH key provisioning
  or `systemd-run`/`sudo` host prerequisites, and proxy-custody credentials
  remove approval fatigue on routine API calls.
- **Stronger security boundary:** Real HTTP/API credentials never enter the
  sandbox memory, environment, or filesystem; SSRF/IMDS is blocked at the host
  proxy; untrusted sessions are isolated from the owner's `/workspace`.
- **Incremental migration:** Every phase ships behind existing seams
  (`SandboxPlace`, `VaultBroker`, tool gate) with no flag-day rewrite and full
  compatibility for existing SSH/cloud VM providers.

## Alternatives considered

- **Keep SSH as the only transport and patch `sandbox-egress.ts`:** Avoids a
  new runtime interface, but preserves SSH key setup friction, `systemd-run`
  incompatibility on local containers, and raw secrets inside the guest.
- **Require Docker for all local sandboxes:** Familiar, but adds a heavy daemon
  prerequisite on macOS and Linux laptops compared to embedded `libkrun` or
  native `Seatbelt`/`bubblewrap`.
- **Replace all tools with a single `bash` tool (no `edit`/`read`/`codemode`):**
  Minimal schema count, but forces fragile shell-quoting for edits, loses
  context-window-aware reading and diff rendering, and still leaves MCP servers
  either bloated in context or wrapped in ad-hoc CLI shims.
