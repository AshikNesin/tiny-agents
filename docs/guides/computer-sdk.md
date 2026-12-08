# The computer SDK

`@tiny-agents/computer-sdk` (`packages/computer-sdk`) drives a Linux desktop
on a `@tiny-agents/sandbox-sdk` box from any project. It imports no other
`@tiny-agents` package. The design is in issue #734 and ADR 0073.

```ts
import { createSandbox, sshMachine } from "@tiny-agents/sandbox-sdk";
import { openComputer } from "@tiny-agents/computer-sdk";

const box = createSandbox(sshMachine({ host: "my-vm.example.com", privateKey }));
const computer = await openComputer(box, { profile: "work", width: 1280, height: 800 });

const shot = await computer.screenshot();
await computer.click(640, 400);
await computer.type("hello");
await computer.key("ctrl+s");
await computer.actions([
  { action: "click", x: 100, y: 200 },
  { action: "type", text: "tiny agents" },
  { action: "key", keys: ["Return"] },
]);
await computer.windows.list();
const [app] = await computer.apps.list();
await computer.apps.open(app.id);
await computer.clipboard.read();
await computer.close({ wipe: false });
```

The first `openComputer` on a box installs the Xfce desktop and its tools,
then starts it; `onPhase` reports `installing` and `starting`. `actions` runs
the whole list in one SSH round trip, and a failure names the step that failed.
The kinds of action and their limits are `ComputerAction`
(`packages/computer-sdk/src/desktop.ts`) and `MAX_ACTIONS`
(`packages/computer-sdk/src/x11.ts`). `computer.live` is a VNC view for
`@tiny-agents/live-view`.

The app keeps its pool of desktops, idle close and owner takeover in
`createComputerSessions` (`packages/sandbox/src/computer-sessions.ts`).
