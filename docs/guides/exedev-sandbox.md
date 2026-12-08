# The sandbox on exe.dev

Choose exe.dev under Settings → Features → Sandbox, "Where it runs", paste an
API token, and the app runs its sandbox on an [exe.dev](https://exe.dev) VM.
Bots get the same shell, files, browser, live view, desktop and terminal tabs,
because all of them go through the one `SandboxConnection` (ADR 0013), and
exe.dev VMs take SSH. exe.dev is a plugin, the folder
`apps/web/src/server/api/exedev-sandbox/`: it offers a place for the sandbox
(`exedev-sandbox.place.ts`) through the socket in
[ADR 0071](../adr/0071-where-the-sandbox-runs-is-a-plugin.md), and no core
file knows it. The machine it connects to is `@tiny-agents/sandbox-sdk/exedev`
([ADR 0072](../adr/0072-provider-machines-live-in-the-sandbox-sdk.md)), which
other projects can use without the app:

```ts
import { createSandbox } from "@tiny-agents/sandbox-sdk";
import { exedevHttpApi, exedevMachine } from "@tiny-agents/sandbox-sdk/exedev";

const api = exedevHttpApi({ token });
const box = createSandbox(exedevMachine({ api, token }));
// Pass hostKeys to keep pinned host keys between runs; the default forgets them on exit.
```

The design is issue #737.

## Install it

This build has it installed: `builtInPlugins()` in
`apps/web/src/server/plugins.ts` lists `exedevSandboxPlugin`. To remove it,
take that line out.

## How it connects

exe.dev's API is one endpoint, `POST https://exe.dev/exec`, whose body is the
command you would type after `ssh exe.dev` (`packages/sandbox-sdk/src/exedev/api.ts`).
Before each new SSH connection the machine
(`packages/sandbox-sdk/src/exedev/machine.ts`):

1. Runs `ls --json` and takes the VM named in Settings or, when none is named,
   the one VM tagged `tiny-agents`. VM names are global across all exe.dev
   users, so the app finds its VM by tag. With no tagged VM it runs
   `new --json --no-email --tag=tiny-agents`, and exe.dev picks the name.
   Two tagged VMs and no name in Settings is an error that asks you to name one.
2. Runs `resume <vm>` if the VM is `paused`, and waits for it to be
   `running` (the limit is `SETTLE_TIMEOUT_MS` in `machine.ts`).
3. Runs `ssh-key add --vm=<vm> '<public key>'` the first time each machine
   connects; the app makes a new machine when its settings change. exe.dev
   answers 422 "already associated" for a key it has; the app takes that as
   added.
4. Connects to the VM's `ssh_dest` (`<vm>.exe.xyz`) on port 22 as `exedev`.
   The host key is trusted on first use and pinned after, as for "Your VM".

### The SSH key comes from the token

exe.dev's SSH gateway takes only keys registered to your account, and a place
cannot store a key it makes. So `exedevSshKey(token, vm)`
(`packages/sandbox-sdk/src/exedev/key.ts`) derives an ed25519 key: HKDF-SHA256
over the token, with `tiny-agents exe.dev ssh key v1 <vm>` as its info, gives
the 32-byte seed. The same token and VM always give the same key, so nothing
is stored and no key piles up on restarts. The key can do no more than the
token already can, and exe.dev limits it to that one VM. A new token gives a
new key, which the app registers the first time it connects. The old key stays
in your account until you remove it (`ssh exe.dev ssh-key remove`).

## Set it up

1. Make a token that can do only what the app needs, on VMs tagged
   `tiny-agents`:

   ```
   ssh exe.dev ssh-key generate-api-key --label=tiny-agents --tag=tiny-agents \
     --cmds='ls,new,resume,ssh-key add' --exp=365d
   ```

   It cannot delete VMs (`rm`), so the app never can.

2. In Settings → Features, turn on Sandbox, choose exe.dev under "Where it
   runs", and paste the token. The app seals it with `SECRETS_KEY` and never
   shows it again. If the server sets `SANDBOX_PROVIDER`, unset it first.
3. Optionally name a VM you already have. Empty uses the VM tagged
   `tiny-agents`, and creates one if there is none. A token made with
   `--tag=tiny-agents` sees only VMs with that tag, so tag a VM you name
   (`ssh exe.dev tag <vm> tiny-agents`) or make the token without `--tag`.

exe.dev needs an active plan to create VMs. The server that runs tiny-agents
must be able to open outbound TCP connections to port 22.

## What to know

- Facts from exe.dev's API on 2026-12-08: `ls --json` gives each VM's
  `vm_name`, `ssh_dest`, `status` and `tags`; `ssh-key add` takes the key as an
  argument and `--vm` to limit it; the default image is `boldsoftware/exeuntu`
  with the user `exedev`.
- exe.dev documents no idle sleep. A VM only pauses when you pause it.
- What the default image has installed (Chrome, tmux) is not checked yet. If
  tmux is missing, the Terminal page shows the command to install it.
- exe.dev can see what runs on the VM.
- Opening VS Code on the sandbox is not offered yet: your computer would need
  the derived key.
