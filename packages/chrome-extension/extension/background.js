import { createDrivers } from "./drivers.js";
import { createLogins, siteToCopy } from "./logins.js";
import { UNPAIRED, openSocket, pair, post } from "./server.js";

const PING_MS = 20_000;
const RETRY_MS = [1_000, 2_000, 5_000, 15_000, 30_000];
const WAKE = "wake";
const NOTHING_SAVED = { server: "", key: "", on: false, blockedSites: [], logins: [] };

let settings = NOTHING_SAVED;
let socket;
let connecting = false;
let failures = 0;
let retryTimer;
let problem = "";
let copyProblem = "";

const ignoreClosedPanel = () => {};
const connected = () => socket?.readyState === WebSocket.OPEN;
const wanted = () => Boolean(settings.on && settings.key);

const send = (message) => {
  if (connected()) socket.send(JSON.stringify(message));
};

const drivers = createDrivers({
  send,
  blockedSites: () => settings.blockedSites,
  onChange: changed,
  onCanceled: () => chrome.storage.local.set({ on: false }),
});

const logins = createLogins({
  post: async (path, body) => {
    await loaded;
    return post(settings.server, path, { key: settings.key, ...body });
  },
  sites: () => settings.logins,
  save: async (sites) => {
    settings = { ...settings, logins: sites };
    await chrome.storage.local.set({ logins: sites });
  },
  onProblem: (text) => {
    if (copyProblem === text) return;
    copyProblem = text;
    changed();
  },
});

const state = () => ({
  server: settings.server,
  paired: Boolean(settings.key),
  on: settings.on,
  blockedSites: settings.blockedSites,
  connected: connected(),
  problem: problem || copyProblem,
  logins: settings.logins,
  drivers: drivers.list(),
});

function changed() {
  const waiting = drivers.list().some((driver) => driver.takeover);
  void chrome.action.setBadgeBackgroundColor({ color: "#b45309" });
  void chrome.action.setBadgeText({ text: waiting ? "!" : "" });
  chrome.runtime.sendMessage({ changed: state() }).catch(ignoreClosedPanel);
}

async function answer({ id, op, ...params }) {
  try {
    const run = drivers.ops[op];
    if (!run) throw new Error(`This version of the extension has no ${op}. Update it.`);
    send({ id, result: await run(params) });
  } catch (error) {
    send({ id, error: error instanceof Error ? error.message : String(error) });
  }
}

function retry() {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => void connect(), RETRY_MS[Math.min(failures, RETRY_MS.length - 1)]);
  failures += 1;
}

function serve(opened) {
  socket = opened;
  opened.onopen = () => {
    failures = 0;
    problem = "";
    changed();
  };
  opened.onmessage = ({ data }) => void answer(JSON.parse(data));
  opened.onclose = () => {
    if (socket !== opened) return;
    socket = undefined;
    void drivers.stopAll().then(changed);
    if (wanted()) retry();
  };
}

async function connect() {
  if (!wanted() || socket || connecting) return;
  connecting = true;
  const { key } = settings;
  try {
    const opened = await openSocket(settings);
    if (wanted() && settings.key === key) serve(opened);
    else opened.close();
  } catch (error) {
    problem = error.message;
    if (error.status === UNPAIRED) await chrome.storage.local.remove(["key", "server", "logins"]);
    else retry();
    changed();
  } finally {
    connecting = false;
  }
}

async function disconnect() {
  await drivers.stopAll();
  const closing = socket;
  socket = undefined;
  closing?.close();
}

async function load() {
  const before = settings;
  settings = await chrome.storage.local.get(NOTHING_SAVED);
  await drivers.applyBlockedSites();
  if (!wanted() || settings.key !== before.key) await disconnect();
  changed();
  void connect();
}

const asks = {
  state,
  async pair({ link }) {
    const { server, key } = await pair(link);
    problem = "";
    await chrome.storage.local.set({ server, key, on: true });
  },
  unpair: () => chrome.storage.local.remove(["server", "key", "on", "logins"]),
  turn: ({ on }) => chrome.storage.local.set({ on }),
  block: ({ sites }) => chrome.storage.local.set({ blockedSites: sites }),
  siteToCopy: ({ url }) => siteToCopy(url),
  copyLogin: ({ site }) => logins.add(site),
  forgetLogin: ({ site }) => logins.remove(site),
  handBack: ({ driver }) => send({ event: "handBack", driver }),
  show: ({ driver }) => drivers.show(driver),
};

chrome.runtime.onMessage.addListener(({ ask, ...params }, _sender, reply) => {
  Promise.resolve()
    .then(() => asks[ask](params))
    .then(
      (result) => reply({ result: result ?? null }),
      (error) => reply({ error: error.message }),
    );
  return true;
});

setInterval(() => send({ event: "ping" }), PING_MS);
chrome.alarms.create(WAKE, { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(() => {
  void connect();
  logins.retry();
});
chrome.runtime.onStartup.addListener(() => void loaded.then(logins.sendAll));
chrome.cookies.onChanged.addListener(
  (change) => void loaded.then(() => logins.cookieChanged(change)),
);
chrome.tabs.onUpdated.addListener((...tab) => void loaded.then(() => logins.tabLoaded(...tab)));
chrome.storage.local.onChanged.addListener(() => void load());
const loaded = drivers.closeLeftovers().then(load);
void loaded.then(logins.resume);
