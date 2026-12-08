# The sandbox SDK

`@tiny-agents/sandbox-sdk` (`packages/sandbox-sdk`) drives a sandbox machine from
any project in a few lines. It holds the SSH layer the app uses too (the
`@tiny-agents/sandbox-sdk/ssh` subpath) and each provider's machine
(`@tiny-agents/sandbox-sdk/instabox`, `@tiny-agents/sandbox-sdk/exedev`, `@tiny-agents/sandbox-sdk/microvm`), so every machine tiny-agents can reach
works with it, and it imports no other `@tiny-agents` package. The design, and
what comes next, is in issue #732.

## Open a box

```ts
import { createSandbox, sshMachine } from "@tiny-agents/sandbox-sdk";

const box = createSandbox(sshMachine({ host: "my-vm.example.com", privateKey }));
```

`createSandbox` takes any `SandboxMachine`. A provider's machine is a subpath
of its own, so a project loads only the providers it uses:

```ts
import { instaboxHttpApi, instaboxMachine } from "@tiny-agents/sandbox-sdk/instabox";

const api = instaboxHttpApi({ apiKey: process.env.INSTABOX_API_KEY! });
const box = createSandbox(instaboxMachine({ api, name: "my-box" }));
```

`@tiny-agents/sandbox-sdk/microvm` does the same for an AWS Lambda MicroVM:
`microvmMachine({ api: microvmAwsApi({ region, image }), records, openStream: openWebSocketStream })`,
where `records` is where you keep the VM's id and SSH key between runs. Its
AWS client needs `@aws-sdk/client-lambda-microvms` installed, which the SDK
lists as an optional peer dependency. Inside the app, wrap the pooled connection
instead of opening a second one: `sandbox(connection)`. `close()` on such a box
leaves the connection open, because the box does not own it.

Relative paths, and commands without a `cwd`, start in the login user's home
folder, as SSH does. Pass `workdir` (an absolute path) to start somewhere else:

```ts
const box = createSandbox(machine, { workdir: "/workspace" });
```

## Run commands

```ts
const test = await box.run("npm test", { cwd: "app", timeoutMs: 300_000 });
if (!test.ok) console.log(test.exitCode, test.output);

await box.$`wc -l ${file}`;
await box.$({ cwd: "app" })`git status --short`;
```

A non-zero exit, a timeout (`timedOut`) and an abort (`aborted`) come back as a
result with `ok: false`; `exitCode` is `null` for the last two. `output` is
stdout followed by stderr. `$` quotes every value, and each item of a list.
Commands run in the login shell, so it must understand POSIX `sh` syntax.

## Files

```ts
await box.files.write("app/.env.local", "PORT=3000\n");
await box.files.read("app/package.json");
await box.files.read("shot.png", { as: "bytes" });
await box.files.edit("app/src/server.ts", { find: "3000", replace: "4000" });
await box.files.list("app/src", { recursive: true });
```

`write` makes missing folders. `edit` changes text that is in the file exactly
once. `list` and `stat` use GNU `find`.

## Errors

Every failure the SDK cannot turn into a result is a `SandboxError` with a
`code` and a `retryable` flag; the codes are `SandboxErrorCode` in
`packages/sandbox-sdk/src/errors.ts`.
