# @tiny-agents/sandbox

## 0.6.1

### Patch Changes

- [#989](https://github.com/AshikNesin/tiny-agents/pull/989) [`b231350`](https://github.com/AshikNesin/tiny-agents/commit/b23135091d079acf7eae69562bbb1593d914e31e) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Tidying with nothing new on screen. One module now writes and reads the
  envelope around a bot-to-bot message (`peer-envelope.ts`), so a change to its
  wording cannot leave the reader behind. If you wrote your own plugin and it
  imports `asksOwner` from the T3 Code contract or `RoutineTrigger` from the
  routines contract, import them from `~/shared/machines/handoff` and
  `~/shared/machines/routine-run` instead.
- Updated dependencies [[`6ea5dee`](https://github.com/AshikNesin/tiny-agents/commit/6ea5dee567cf7893ca24c97c753744f82d4ab451), [`d5a192d`](https://github.com/AshikNesin/tiny-agents/commit/d5a192da49ef6060af54cffc1d6f4f823bd0b95d), [`e88a73f`](https://github.com/AshikNesin/tiny-agents/commit/e88a73fbec27ce6a5f65227bcaf8c7f6539a3fa4), [`175b358`](https://github.com/AshikNesin/tiny-agents/commit/175b358f7d161b7c1c25a86c8a71ecb95cce3a88), [`d8efcd1`](https://github.com/AshikNesin/tiny-agents/commit/d8efcd1852b3ff6f8745ed2fb04d2aa55db7715a)]:
  - @tiny-agents/sandbox-sdk@0.3.1
  - @tiny-agents/std@0.1.1
  - @tiny-agents/browser-sdk@0.3.1
  - @tiny-agents/computer-sdk@0.2.2

## 0.6.0

### Minor Changes

- [#918](https://github.com/AshikNesin/tiny-agents/pull/918) [`acbea65`](https://github.com/AshikNesin/tiny-agents/commit/acbea65db8c9c1994e39e000b06ff256004e96c6) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A bot can browse in your own Chrome, with your logins. Pair it in Settings → Browser, then choose it as a bot's browser (`docs/guides/own-chrome.md`). Plugins can offer a browser to one bot at a time through the new `botBrowserPlace` socket.

- [#918](https://github.com/AshikNesin/tiny-agents/pull/918) [`acbea65`](https://github.com/AshikNesin/tiny-agents/commit/acbea65db8c9c1994e39e000b06ff256004e96c6) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Copy a site's login from your Chrome to the bots' shared browser, so they stay signed in while your computer sleeps (`docs/guides/own-chrome.md`). Plugins can prepare a browser before a bot uses it through the new `prepareBrowser` socket. Reload the extension after updating it: it asks for one more permission.

### Patch Changes

- [#963](https://github.com/AshikNesin/tiny-agents/pull/963) [`8a9f8cc`](https://github.com/AshikNesin/tiny-agents/commit/8a9f8ccebba388b7c9e4280677e359eb34309a37) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Settings has a Sandbox section (`apps/web/src/client/components/SandboxSettings.tsx`) under Bots. It holds the Sandbox switch, where the sandbox runs, its SSH key and outbound allowlist, and the Computer switch and desktop options, which moved out of Features. In-app links and setup hints for Sandbox, Terminal and Computer now point to `Settings → Sandbox` (`/settings/sandbox`).
- Updated dependencies [[`acbea65`](https://github.com/AshikNesin/tiny-agents/commit/acbea65db8c9c1994e39e000b06ff256004e96c6), [`acbea65`](https://github.com/AshikNesin/tiny-agents/commit/acbea65db8c9c1994e39e000b06ff256004e96c6), [`acbea65`](https://github.com/AshikNesin/tiny-agents/commit/acbea65db8c9c1994e39e000b06ff256004e96c6)]:
  - @tiny-agents/browser-sdk@0.3.0

## 0.5.0

### Minor Changes

- [#836](https://github.com/AshikNesin/tiny-agents/pull/836) [`d46b200`](https://github.com/AshikNesin/tiny-agents/commit/d46b2002fdfe09ac61aa33ee4a98f1b0c5934a1c) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Coding work is now only handed to T3 Code; the Code page, projects, pull requests, reviews and the GitHub settings are removed. A bot's `code_start` sends one request to your T3 Code orchestrator thread, which chooses the project, the branch, the pull request and the merge, and the result comes back to the chat, task or routine that asked as "Reply from T3 Code". Set the server, the sign-in and the orchestrator thread in Settings, T3 Code. Bots that were tied to a project become ordinary bots. The request text lives in `packages/t3code/src/index.ts`. Existing code projects, their threads, pull request and review records are deleted by the upgrade; the vault keeps any GitHub credentials. The sign-in to T3 Code now renews itself when T3 Code gives a refresh token, and otherwise asks you to sign in again three days before it ends. The prompt's "Today is" line now uses the same default time zone as routines when no time zone is set, instead of the server's.

- [#888](https://github.com/AshikNesin/tiny-agents/pull/888) [`a6f5c22`](https://github.com/AshikNesin/tiny-agents/commit/a6f5c22857bcdad22efea88c6a27be93fa3daf4d) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Remove the vault egress and SSH-agent proxy, which the app never wired in. `@tiny-agents/sandbox-sdk` drops `./proxy`, `startEgressProxy`, `startSshAgentProxy`, `generateLocalCa` and their types, and the local runtime's `egressProxyUrl` option; `@tiny-agents/sandbox` drops the same re-exports. `@tiny-agents/agent` drops `bindVaultSecretsToProxy` and its types, the `proxy` option of `createVaultToolkit`, the `egressProxy` and `sshAgentProxy` options of `createSandboxToolkit`, and `vault(action: "bind")`, which always failed. `exec` still passes secrets over stdin into a confined `systemd-run` with an egress allowlist.

### Patch Changes

- Updated dependencies [[`a6f5c22`](https://github.com/AshikNesin/tiny-agents/commit/a6f5c22857bcdad22efea88c6a27be93fa3daf4d)]:
  - @tiny-agents/sandbox-sdk@0.3.0
  - @tiny-agents/browser-sdk@0.2.1
  - @tiny-agents/computer-sdk@0.2.1

## 0.4.0

### Minor Changes

- [#764](https://github.com/AshikNesin/tiny-agents/pull/764) [`353ef5c`](https://github.com/AshikNesin/tiny-agents/commit/353ef5c5339c944b4556a79ea2a4760ab723a543) Thanks [@usehoplite](https://github.com/apps/usehoplite)! - Collapse the browser toolkit to code-mode `browser_run`, human-in-the-loop `browser_handoff`, and origin-bound vault tools (`browser_fill_secret`, `browser_enter_code`, `browser_save_secret`, `request_credentials`), retiring the 11 single-action browser tools. Upgrade `browser_run` with `readText`, `scroll`, `waitFor`, tabs, inline screenshots, guarded raw `cdp()`, and a per-chat scratch `store`; add `interactive` and topmost-modal snapshot scoping, OS-wide local browser discovery, stale lock cleanup, and blind browser-to-vault secret capture.

- [#769](https://github.com/AshikNesin/tiny-agents/pull/769) [`ad5f8a7`](https://github.com/AshikNesin/tiny-agents/commit/ad5f8a7fd8e9db66b1df9d56a964343f20b2a721) Thanks [@usehoplite](https://github.com/apps/usehoplite)! - Rebuild the sandbox toolkit around `exec` (session snapshots, `yield_ms` auto-backgrounding, middle-out truncation, benign/signal exit notes, untrusted output fencing), `process` (`from_offset` cursor reads, wait/list/kill), `read_file` (line-ranged), `edit_file`, atomic `write_file`, and QuickJS `codemode`, sharing read/edit helpers with `coding.ts`. Add a transport-neutral `SandboxRuntime` (`localRuntime` / `sshRuntime`), a local OS-isolated runtime (`bwrap` on Linux / Seatbelt on macOS) wired as the `local` sandbox place plugin, and a fail-closed host-side HTTP/CONNECT egress and credential proxy.

- [#776](https://github.com/AshikNesin/tiny-agents/pull/776) [`abb77e4`](https://github.com/AshikNesin/tiny-agents/commit/abb77e46a9b6e7a1685f4f7d7097ab97c548aeec) Thanks [@usehoplite](https://github.com/apps/usehoplite)! - Complete Vault v2 proxy custody, tool consolidation, and master-key storage (ADR 0079):
  
  - Add pure-Node X.509 local CA (`generateLocalCa`) and `tlsIntercept: true` HTTPS `CONNECT` credential substitution to `startEgressProxy`, plus host-mediated read-only SSH signing via `startSshAgentProxy` (`SSH_AUTH_SOCK`).
  - Wire TLS CA trust and `SSH_AUTH_SOCK` into `sandbox` `exec`, and add `vault.ref(handle)` (`⟦vault:handle⟧`) exit substitution to `codemode` `sandbox.fetch`.
  - Add the consolidated deferred `vault` tool (`search`, `bind`, `fill`, `request`, `capture`) to `createVaultToolkit`.
  - Add the OS Keychain (macOS) / Secret Service (Linux) / DPAPI (Windows) master-key storage cascade for `SECRETS_KEY` with automatic fallback to `0600` `secrets.json` (`SECRETS_DISABLE_OS_KEYCHAIN=1` to opt out).

### Patch Changes

- [#780](https://github.com/AshikNesin/tiny-agents/pull/780) [`86f2814`](https://github.com/AshikNesin/tiny-agents/commit/86f2814e575763ae6dafb1c1048486beb3f8d4e8) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The computer is driven by what is on screen, not by pictures of it (ADR 0082). The fifteen single-action `computer_*` tools are replaced by two: `computer_ax` reads the desktop's accessibility tree as text, with a ref per element, and runs a batch of clicks, fills, keys and window actions in one call, answering with only the lines that changed; `computer_gui` is the screenshot fallback, and its clicks carry the id of the frame their coordinates came from, so nothing is clicked once a window has moved. `computer_fill_secret` and `computer_request_takeover` are unchanged. Reading never asks for approval; closing a window, a closing shortcut and reading the clipboard always ask (`packages/agent/src/toolkits/computer.ts`). An owner who takes over stops a batch that is still running.
  
  A small helper script on the VM does the work (`packages/computer-sdk/src/helper-script.ts`); the desktop stack is now `COMPUTER_STACK_VERSION` v2, so a VM installs the accessibility packages listed in `COMPUTER_PACKAGES` (`packages/computer-sdk/src/vm-setup.ts`) on its next start, and the prebuilt sandbox image must be rebuilt. `@tiny-agents/computer-sdk` gains `computer.ax.observe`, `computer.ax.act`, `computer.capture` and `computer.gui`.
  
  Screenshots small enough for a many-image request are no longer dropped three at a time: a request keeps them until the ceiling in `packages/agent/src/context-trim.ts`, then retires a batch at once, so a desktop run stops rewriting the cached prompt.
  
  The desktop's Chrome now publishes its toolbar and page text, so a page open on the desktop reads as text too. A part of the screen with nothing to read (an icon grid, a canvas) is listed as `pixels only` with the region to zoom into. `computer_ax act` with `recipe: true` returns a confirmed batch aimed by name, ready to run again or to keep with `save_skill`. Fixed: an app started from the desktop tools was given relative config folders, with which Chromium did not open.
- Updated dependencies [[`353ef5c`](https://github.com/AshikNesin/tiny-agents/commit/353ef5c5339c944b4556a79ea2a4760ab723a543), [`86f2814`](https://github.com/AshikNesin/tiny-agents/commit/86f2814e575763ae6dafb1c1048486beb3f8d4e8), [`0ee7278`](https://github.com/AshikNesin/tiny-agents/commit/0ee727872f229a280a04dfe8ecc67a2554010480), [`ad5f8a7`](https://github.com/AshikNesin/tiny-agents/commit/ad5f8a7fd8e9db66b1df9d56a964343f20b2a721), [`5acfd96`](https://github.com/AshikNesin/tiny-agents/commit/5acfd963a59cefb2e239a7fddb711a213ef8fafc), [`abb77e4`](https://github.com/AshikNesin/tiny-agents/commit/abb77e46a9b6e7a1685f4f7d7097ab97c548aeec)]:
  - @tiny-agents/browser-sdk@0.2.0
  - @tiny-agents/computer-sdk@0.2.0
  - @tiny-agents/sandbox-sdk@0.2.0

## 0.3.2

### Patch Changes

- [#702](https://github.com/AshikNesin/tiny-agents/pull/702) [`08571b9`](https://github.com/AshikNesin/tiny-agents/commit/08571b99e741580b39d5c167461311482d623df7) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The sandbox SSH key the app makes is always one it can read back. `generateSshKey` in `packages/sandbox/src/ssh/keys.ts` makes another when ssh2 writes a malformed ed25519 key, which it does for about one key in 256, so Settings no longer shows no key, or refuses to save one, after an unlucky first try.

- [#702](https://github.com/AshikNesin/tiny-agents/pull/702) [`08571b9`](https://github.com/AshikNesin/tiny-agents/commit/08571b99e741580b39d5c167461311482d623df7) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The MicroVM sandbox and `pnpm sandbox:up` now make their SSH keys with `generateSshKeyPair` (`packages/sandbox/src/ssh/keys.ts`), which makes another key when ssh2 writes one it cannot read back and takes the public half from the private key it read, so they no longer start with an unreadable key about one time in 256.

## 0.3.1

### Patch Changes

- [`5f7195d`](https://github.com/AshikNesin/tiny-agents/commit/5f7195d270677a7f6c2f4ac793520dd0a87f3009) Thanks [@ampagent](https://github.com/ampagent)! - Two sandbox secret paths no longer cross state the agent can rewrite.
  
  - A desktop tool exec no longer sources the agent-writable `$PROFILE/.desktop-env`. It takes the X display from the launch report, sets a root-owned `PATH`, and calls `xdotool`, `wmctrl`, `scrot`, `xclip`, `gtk-launch` and `gio` by their absolute `/usr/bin` paths, so a `run_command`-planted shim in the profile's `bin` or a rewritten `.desktop-env` can no longer capture what `computer_fill_secret` types (or fake the window binding it checks). The stack's ready check now verifies those absolute paths.
  - The vault token the app hands to `git push` no longer travels through the command's environment, and its credential helper answers `github.com` over `https` only. The token is read onto a file descriptor the helper opens after matching the host, so a project's own `url.<attacker>.insteadOf` or a rewritten `remote.origin.url` gets no credential at all, and `/proc/<pid>/environ` of the git process never contains it.

## 0.3.0

### Minor Changes

- [#635](https://github.com/AshikNesin/tiny-agents/pull/635) [`58dc879`](https://github.com/AshikNesin/tiny-agents/commit/58dc879ce89908e77cb4914155a436ebfff1332e) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The sandbox can now run on an AWS Lambda MicroVM. Set `SANDBOX_PROVIDER=microvm` with an image from `pnpm sandbox:microvm:image` and an IAM role, and bots get the same shell, browser, desktop and terminal there. You don't store any AWS keys or SSH keys: the app signs in to AWS with its own OIDC tokens (published at `/.well-known/openid-configuration`) and gives each VM a fresh SSH key when it starts it. A VM lasts at most 8 hours, after which new work moves to a fresh one; files, browser logins and terminal tabs don't carry over. Setup and local testing are in `docs/guides/microvm-sandbox.md`.

- [#633](https://github.com/AshikNesin/tiny-agents/pull/633) [`4ec4594`](https://github.com/AshikNesin/tiny-agents/commit/4ec45946efc623a875374f553223d9afb1826c67) Thanks [@AshikNesin](https://github.com/AshikNesin)! - `createSandboxConnection` now takes a `SandboxMachine` instead of an SSH endpoint (ADR 0054). Wrap an existing endpoint with `sshMachine(endpoint)` for the same behaviour as before. A machine can get its host ready before each dial, which is what a sandbox that starts on demand, such as an AWS Lambda MicroVM, needs. The deprecated `@tiny-agents/agent/sandbox` subpath keeps its old signature.

## 0.2.0

### Minor Changes

- [#509](https://github.com/AshikNesin/tiny-agents/pull/509) [`7c34436`](https://github.com/AshikNesin/tiny-agents/commit/7c3443651e369eb579b5aa32c30ff7d90a7e4b45) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Code has a third agent, Native, built on the same runtime the chat bots use. It needs a sandbox and a model that runs on pi, and no other setup. A Native thread reads, writes and edits files and runs commands in its working directory on the sandbox, asks before it changes anything unless its permission mode says otherwise, takes a steer or a queued message while it works, and can be stopped, forked, compacted and continued after an error. Settings → Models has a new default, New Code threads, for the model a Native thread starts on.
  
  For developers: `AgentRuntime` gains `cwd` on a conversation's config, `fork`, `compact` and `continueReply`; `@tiny-agents/agent` exports `createCodingToolkit` and `codingSelection`; `@tiny-agents/code/server` exports `createPiHarness` and its `PiPort`; the model catalog has a `code_default` role; and a sandbox `exec` takes an abort `signal`.

### Patch Changes

- [`aa491b1`](https://github.com/AshikNesin/tiny-agents/commit/aa491b10e52ac4c00abafe8a55b5f83548ff606a) Thanks [@ampagent](https://github.com/ampagent)! - Submitting a bot's credential request with **Save to the vault** on now needs the vault step-up token, because the save path can overwrite the login that is already stored for that site (the same re-confirmation every other vault write asks for). Filling the page without saving is unchanged, and both web and Android clients ask for the password confirmation in the dialog before the request goes out.
  
  The Claude Code engine now enforces the same 150-tool-calls-per-reply cap as the pi engine, so a looping session is refused and stopped instead of running host-side tools forever.
  
  The loopback CDP forwarder that exposes the sandbox browser's DevTools port requires a per-session token header (`x-cdp-token`) generated with Web Crypto at forwarder start: a client without the token gets `403` and its socket closed, so another local process can no longer take over the browser session. The token is known only to the transport that started the forwarder and is passed to its own Playwright connection.

- [`e511da5`](https://github.com/AshikNesin/tiny-agents/commit/e511da53df9f14db7849c0cdf861c34e2689baac) Thanks [@ampagent](https://github.com/ampagent)! - Memory capture no longer loses the oldest owner turns when a conversation backlog exceeds the 24,000-character window: the window now starts at the watermark and the watermark only advances past what was actually captured, so skipped messages are picked up by the next run.
  
  The weekly memory tidy aborts without changing anything if a memory was edited during its model call, instead of overwriting the owner's edit with text derived from the stale snapshot.
  
  Two concurrent `update_instructions` calls can no longer lose an append: the prompt revision and the new prompt are written in one transaction guarded by a conditional update, retried when another writer got there first.
  
  A resumed `update_instructions` call now reports it was interrupted instead of appending the same lines a second time (its replay policy is `unsafe`, like other side-effecting tools).
  
  `list_tasks` now returns only open tasks (`todo` and `in_progress`) when no status filter is passed, matching its description; pass `status: "done"` to see completed tasks.
  
  A detached `run_command` under the egress allowlist keeps running past the call: it is started as its own transient systemd unit (egress-restricted, no runtime cap) instead of being killed with the wrapper the moment the call returns. Detached commands never accept secrets, as before.
  
  tmux session geometry is validated as integers within the documented ranges before it is interpolated into the shell command, so no caller can smuggle a payload through cols or rows.
  
  `search_attachment` with `regex: true` refuses patterns whose alternation under a quantifier is ambiguous (for example `(a|a)*`, `(a|aa)+$`, `((a|a)*)*b`), the classic catastrophic-backtracking shapes the nested-quantifier check missed. Benign alternations like `^(a|b)c$` still work.

- [`e511da5`](https://github.com/AshikNesin/tiny-agents/commit/e511da53df9f14db7849c0cdf861c34e2689baac) Thanks [@ampagent](https://github.com/ampagent)! - Vault credentials stay off plaintext http. `http_request` with a vault handle refuses an `http://` URL up front, and a redirect from `https` to `http` on the same host fails before the credential is sent, instead of leaking it to anyone listening on the wire. Plain `http_request` calls without a vault item are unchanged.
  
  A vault approval card now shows the whole command `run_command` can run (up to 20,000 characters, matching the tool's limit) instead of a 2,000-character prefix, so the owner approves what actually runs.
  
  A guest who answers a bot's `ask_owner` questions is named in the answer the model reads ("Priya (guest) answered your questions"), instead of being presented as the owner's own decision.
  
  A vault value filled into a page is no longer handed to frames whose origin the item does not allow: the fill used to serialize the secret into every frame before checking the allowlist, so a cross-origin iframe could read it. It now reaches only the page's own origin and the origins the item names.

## 0.1.2

### Patch Changes

- [#489](https://github.com/AshikNesin/tiny-agents/pull/489) [`c341801`](https://github.com/AshikNesin/tiny-agents/commit/c341801dc6a04579e30cec364f8b608e6552c507) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The sandbox browser sends all of its traffic through a proxy that resolves each name once, refuses private and local answers, and connects to the address it checked, so DNS rebinding can't reach a private host. It runs in the server for the local browser and next to Chrome on the sandbox VM, and covers a page's own requests too. In the live view, a private or tailnet address now opens only when it is in `BROWSER_ALLOWED_PRIVATE_HOSTS`.

- [#480](https://github.com/AshikNesin/tiny-agents/pull/480) [`feab2c2`](https://github.com/AshikNesin/tiny-agents/commit/feab2c2102bcc0022e5ff24cbcb6bd09f43bc6c7) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The local browser's navigation guard refuses a name whose DNS lookup fails or times out, instead of leaving it to the browser, so a name that can't be checked can't reach a private address. An exempt name still goes through.

- [#478](https://github.com/AshikNesin/tiny-agents/pull/478) [`2870261`](https://github.com/AshikNesin/tiny-agents/commit/2870261fd61ba1910258bc72144a0aa24f8155c1) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The live browser and computer routes look the target up before reading the body, so a request bad on both counts is always 404. Upload extraction no longer reads `VITEST`: the runner is a port (`setExtractRunner`) the server test setup sets to in-process. `scripts/` is under the server typecheck and the typecheck coverage guard. The test SSH server types its SFTP stream with ssh2's `SFTPWrapper`, and now sends real SFTP attributes and REALPATH names. The agent's browser-safe `wire` subpath has a path alias like `peer-envelope`'s.

## 0.1.1

### Patch Changes

- [#460](https://github.com/AshikNesin/tiny-agents/pull/460) [`190dede`](https://github.com/AshikNesin/tiny-agents/commit/190dedebb005421039ab584d3dc44e630ae44990) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Remove code comments (ADR 0028)

## 0.1.0

### Minor Changes

- [#271](https://github.com/AshikNesin/tiny-agents/pull/271) [`9c8c673`](https://github.com/AshikNesin/tiny-agents/commit/9c8c6732f5b5434e1d8b7e7c471f09b9503f7bf1) Thanks [@AshikNesin](https://github.com/AshikNesin)! - New package `@tiny-agents/sandbox`: the sandbox VM layer without pi-durable (rewrite step 3.4, no behavior change).
  
  - **Moved:** the SSH connection (`ssh/`), terminal tabs (`terminal/`), the browser and computer session managers and their transports (local Chromium, remote CDP, X11), the browser and computer VM setup scripts, `createForwardingServer`, the in-process test SSH server, the public-URL guards and the vault's pi-durable-free pieces (`SecretValue`, `VaultTargetMovedError`) leave `@tiny-agents/agent` for `@tiny-agents/sandbox`. Subpaths: `./terminal`, `./browser`, `./computer`, `./testing`.
  - **Boundary:** the package imports neither pi-durable nor `@tiny-agents/agent`; lint R11 now covers it as well as `@tiny-agents/models`.
  - **`@tiny-agents/agent`:** depends on `@tiny-agents/sandbox`; the browser, computer and sandbox toolkits stay here and drive it. `./sandbox`, `./terminal`, `./browser` and `./computer` still export every name they exported before, and the root still exports `SecretFillField`, `checkPublicUrl` and `isPrivateAddress` and `./testing` `startFakeSandboxServer`, all re-exported from `@tiny-agents/sandbox` and marked `@deprecated`. Import them from `@tiny-agents/sandbox` instead. `SecretValue` and `VaultTargetMovedError` stay on the root as part of the vault port.

- [#273](https://github.com/AshikNesin/tiny-agents/pull/273) [`d93a971`](https://github.com/AshikNesin/tiny-agents/commit/d93a971495499fd3d927895f13eacdbb89a1deaf) Thanks [@AshikNesin](https://github.com/AshikNesin)! - One VM stack and one shell module (rewrite step 3.6, no behavior change).
  
  - **New root exports:** `bashScript`, `exitWith`, `exitSentinel` and `failureDetail` join `shQuote`, which now comes from the same module. Every command sent to the sandbox VM is quoted, wrapped and has its exit code read through them.
  - **Unchanged:** every script the browser, the computer, the Claude worker, confined commands and the terminal send over SSH is byte-for-byte what it was, so existing VMs keep their markers, locks and pid files.

### Patch Changes

- [#278](https://github.com/AshikNesin/tiny-agents/pull/278) [`2677cc6`](https://github.com/AshikNesin/tiny-agents/commit/2677cc6fddbc652e02bc17cd89ac64c9df690a78) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Navigation guard fixes (S7 follow-up).
  
  - **No hang on a busy tab:** the guard asks the browser process for a tab's id (`Target.getTargetInfo`) instead of the renderer, never waits on detaching, and gives up after 5 seconds with "The browser tab is not responding" instead of hanging the action. A switch to another tab (and so a hand-back) no longer waits on the guard at all.
  - **Only tabs an agent holds:** a tab is let through again, popups included, once no agent holds it (switched away, handed back, closed, or blanked by `closeTab`). `NavigationGuard.unwatch` and the new optional `BrowserSession.release()` do this; the next action guards the tab again.
  - **Exemptions:** a name that resolves to an exempt address passes, and an exempt name written with a trailing dot matches.
  - **DNS only where it means something:** the name check runs only on the local transport; the VM transport passes `resolveHost: null` (literals and local names only), since Chrome resolves on the VM. A lookup that takes more than 3 seconds leaves the name to Chrome.

- [#278](https://github.com/AshikNesin/tiny-agents/pull/278) [`2677cc6`](https://github.com/AshikNesin/tiny-agents/commit/2677cc6fddbc652e02bc17cd89ac64c9df690a78) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Close the rest of the SSRF gaps (security fix, S7 follow-up).
  
  - **Browser:** a new navigation guard (`navigationGuard`, one browser-level DevTools session per browser) checks every main-frame request of an agent's tab before it is sent, for the tab's whole life, and of every popup such a tab opens. A meta refresh, a script setting `location`, a click and `window.open` to a private address are now refused, as redirect hops already were, and a name that resolves to a private address (`127.0.0.1.nip.io`) is refused too. Both transports pass the guard to `pageSession` (new `guard` option); `navigate` refuses to run without one. Tabs no agent holds are not guarded, nor are subframes and subresources.
  - **Addresses:** `isPrivateAddress` (and so `checkPublicUrl` and `http_request`'s DNS check) also refuses 192.0.0.0/24, 192.0.2.0/24 and 198.18.0.0/15, IPv6 site-local and multicast, local-use NAT64, and IPv6 forms that embed a private IPv4: compatible (`::127.0.0.1`), SIIT, NAT64 and 6to4. Zone ids are ignored.
  - **`http_request`:** a redirect's body is released before the too-many-redirects error, closing a pinned agent never leaves an unhandled rejection, and `createWebToolkit`'s `fetch` option is now TinyFish's only: every `http_request` goes through `sendPinned` (default `pinnedFetch`).
  - **Auto-review:** when the owner's id can't be looked up, the call shows its approval card instead of failing.

- [#278](https://github.com/AshikNesin/tiny-agents/pull/278) [`2677cc6`](https://github.com/AshikNesin/tiny-agents/commit/2677cc6fddbc652e02bc17cd89ac64c9df690a78) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Close three SSRF gaps (security fix, S7).
  
  - **`checkPublicUrl`** (`@tiny-agents/sandbox`) classifies a host by what it is: an IP literal goes through `isPrivateAddress`, so CGNAT (`100.64.0.0/10`), IPv4-mapped IPv6 (`[::ffff:127.0.0.1]`, also in its hex form `[::ffff:7f00:1]`), multicast and `[::]` are now refused, and a name is only refused when it is local (`localhost`, `localhost.`, `.localhost`, `.local`, `.internal`), so `10.example.com` is allowed again. `isPrivateAddress` also recognizes the hex form of a mapped address.
  - **Browser navigation** checks each redirect hop of the main frame before its request is sent (DevTools `Fetch` interception during `navigate`), instead of after the page loaded, so a refused hop never reaches the private address. The error is the same: `Blocked: the page redirected to a private address (host).`
  - **`http_request`** (`@tiny-agents/agent`) resolves each hop's host once, checks every address, and connects only to those addresses (a pinned lookup on an `undici` agent), so a second DNS answer can't swap in a private one. `createWebToolkit` takes a `sendPinned` option for tests, and `pinnedFetch` is exported.
