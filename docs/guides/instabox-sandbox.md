# The sandbox on Instabox

Choose Instabox under Settings → Features → Sandbox, "Where it runs", and the
app runs its sandbox on an [Instabox](https://instabox.sh) machine instead of
a VM you connect. Bots get the same shell, files, browser, live view, desktop
and terminal tabs, because all of them go through the one `SandboxConnection`
(ADR 0013), and Instabox takes SSH. Instabox is a plugin, the folder
`apps/web/src/server/api/instabox-sandbox/`: it offers a place for the sandbox
(`instabox-sandbox.place.ts`) through the socket in
[ADR 0071](../adr/0071-where-the-sandbox-runs-is-a-plugin.md), and no core
file knows it. The machine it connects to is
`@tiny-agents/sandbox-sdk/instabox`
([ADR 0072](../adr/0072-provider-machines-live-in-the-sandbox-sdk.md)), which
other projects can use without the app:

```ts
import { createSandbox } from "@tiny-agents/sandbox-sdk";
import { instaboxHttpApi, instaboxMachine } from "@tiny-agents/sandbox-sdk/instabox";

const api = instaboxHttpApi({ apiKey });
const box = createSandbox(instaboxMachine({ api, name: "tiny-agents" }));
```

## Install it

This build has it installed: `builtInPlugins()` in
`apps/web/src/server/plugins.ts` lists `instaboxSandboxPlugin`. To remove it,
take that line out. Saved Instabox settings stay in the database; if Instabox
was the chosen place, the sandbox says no plugin offers it.

## How it connects

1. Before each new SSH connection, the machine
   (`packages/sandbox-sdk/src/instabox/machine.ts`) calls `POST /v1/machines/{id}/wake`.
   That records activity on a running machine, or waits for one that paused
   itself for being idle to resume. While the machine is busy (creating,
   starting, resuming, suspending or stopping), the app waits for up to 3 minutes. A machine the owner
   stopped or paused by hand is started with `/start`. The first time, or once
   the machine is gone, the app finds the machine by name, or creates it. A
   machine in `error` or `deleting` needs you: fix or delete it in the Instabox
   dashboard.
2. It mints an SSH token (`POST /v1/machines/{id}/ssh-tokens`). The token is
   the SSH user name and logs in with the `none` method, so the app keeps no
   SSH key.
3. It connects to the gateway the token names (ssh.instabox.sh, port 2222) and
   pins the host key to the fingerprint Instabox returned with the token.

The API key stays in the app. The machine sees only the SSH token.

## Set it up

1. Make a personal API key in the Instabox dashboard with `machines:read` and
   `machines:write`. It doesn't need `machines:delete`.
2. In Settings → Features, turn on Sandbox, choose Instabox under "Where it
   runs", and paste the key. The app seals it with `SECRETS_KEY`, as it does
   other keys, and never shows it again. If the server sets
   `SANDBOX_PROVIDER`, unset it first: the env var wins over Settings, and the
   choice is greyed out.
3. Optionally name the machine (default `tiny-agents`, created if no machine
   has the name) and the template for a new one (default `agent-browser`, the
   only one the free plan allows).

Changing any of these closes the sandbox connection, and the next command
uses the new settings. The first command creates the machine (about 4
seconds), and the first browser start installs Chrome on it. The template has
no tmux, so the Terminal page shows the command to install it
(`sudo apt-get install -y tmux`).

The server that runs tiny-agents must be able to open outbound TCP connections
to port 2222. Some hosts allow only 80 and 443.

## What to know

- The machine pauses after 30 minutes without activity and wakes on the next
  connection. On the free plan, a run stops after 120 minutes. The next
  connection starts it again, with its files kept under `/data`.
- The login user is `user`, with its home at `/data/home`, and it has
  passwordless `sudo`.
- Each new SSH connection mints a token that lasts 7 days. Revoke them all
  with `DELETE /v1/machines/{id}/ssh-tokens` or in the dashboard.
- Instabox can see what runs on the machine, as exe.dev can see its VM.
- Opening VS Code on the sandbox is not offered yet: it needs a fixed SSH host
  and key.
