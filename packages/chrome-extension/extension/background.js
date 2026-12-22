import { createDrivers } from "./drivers.js";

const PING_MS = 20_000;
const RETRY_MS = [1_000, 2_000, 5_000, 15_000, 30_000];

let socket;
let settings = { url: "", blockedSites: [] };
let failures = 0;

const send = (message) => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
};

const drivers = createDrivers({
  send,
  blockedSites: () => settings.blockedSites,
  onChange: () => {},
});

async function answer({ id, op, ...params }) {
  try {
    const run = drivers.ops[op];
    if (!run) throw new Error(`This version of the extension has no ${op}. Update it.`);
    send({ id, result: await run(params) });
  } catch (error) {
    send({ id, error: error instanceof Error ? error.message : String(error) });
  }
}

function connect() {
  if (!settings.url || socket) return;
  const opened = new WebSocket(settings.url);
  socket = opened;
  opened.onopen = () => {
    failures = 0;
  };
  opened.onmessage = ({ data }) => void answer(JSON.parse(data));
  opened.onclose = () => {
    if (socket !== opened) return;
    socket = undefined;
    void drivers.stopAll();
    setTimeout(connect, RETRY_MS[Math.min(failures, RETRY_MS.length - 1)]);
    failures += 1;
  };
}

async function load() {
  settings = { ...settings, ...(await chrome.storage.local.get(["url", "blockedSites"])) };
  await drivers.applyBlockedSites();
  connect();
}

setInterval(() => send({ event: "ping" }), PING_MS);
chrome.storage.local.onChanged.addListener(() => void load());
void drivers.closeLeftovers().then(load);
