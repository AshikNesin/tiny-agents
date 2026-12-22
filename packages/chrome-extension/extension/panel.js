import { siteOf } from "./cdp-rules.js";

const el = (id) => document.getElementById(id);

async function ask(name, params = {}) {
  const { result, error } = await chrome.runtime.sendMessage({ ask: name, ...params });
  if (error) throw new Error(error);
  return result;
}

function show(problem) {
  el("problem").textContent = problem;
  el("problem").hidden = !problem;
}

const attempt = (work) => work.catch((error) => show(error.message));

function button(text, act, main = false) {
  const made = document.createElement("button");
  made.type = "button";
  made.textContent = text;
  if (main) made.className = "main";
  made.addEventListener("click", () => void attempt(act()));
  return made;
}

function botRow({ id, label, tabs, takeover }) {
  const row = document.createElement("li");
  const name = document.createElement("strong");
  name.textContent = label;
  row.append(name);
  if (tabs > 0) row.append(button("Show tab", () => ask("show", { driver: id })));
  if (takeover) {
    const reason = document.createElement("p");
    reason.textContent = `Asks you: ${takeover}`;
    row.append(
      reason,
      button("Hand back", () => ask("handBack", { driver: id }), true),
    );
  }
  return row;
}

function loginRow(site) {
  const row = document.createElement("li");
  const name = document.createElement("span");
  name.textContent = site;
  const remove = button("Remove", () => ask("forgetLogin", { site }));
  remove.setAttribute("aria-label", `Remove the copy of ${site}`);
  row.append(name, remove);
  return row;
}

let siteHere = "";

async function readSiteHere() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  siteHere = await ask("siteToCopy", { url: tab?.url ?? "" });
}

function statusOf({ paired, on, connected }) {
  if (!paired) return "Not connected";
  if (!on) return "Off";
  return connected ? "Connected" : "Connecting…";
}

function draw(state) {
  el("status").textContent = statusOf(state);
  el("pairing").hidden = state.paired;
  el("paired").hidden = !state.paired;
  el("server").textContent = state.server;
  el("on").checked = state.on;
  el("bots").replaceChildren(...state.drivers.map(botRow));
  el("logins").replaceChildren(...state.logins.map(loginRow));
  el("copy").hidden = !siteHere || state.logins.includes(siteHere);
  el("copy").textContent = `Copy my ${siteHere} login`;
  el("stop").hidden = state.drivers.length === 0;
  if (document.activeElement !== el("sites")) el("sites").value = state.blockedSites.join("\n");
  show(state.problem);
}

function readSites(text) {
  return text
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((site) => {
      const host = siteOf(site.replace(/^[a-z]+:\/\//i, "").replace(/[/:?#].*$/, ""));
      const { hostname } = new URL(`http://${host}`);
      return hostname;
    });
}

el("pairing").addEventListener("submit", (event) => {
  event.preventDefault();
  void attempt(ask("pair", { link: el("link").value }).then(() => el("pairing").reset()));
});
el("on").addEventListener("change", () => void attempt(ask("turn", { on: el("on").checked })));
el("stop").addEventListener("click", () => void attempt(ask("turn", { on: false })));
el("copy").addEventListener("click", () => void attempt(ask("copyLogin", { site: siteHere })));
el("unpair").addEventListener("click", () => void attempt(ask("unpair")));
el("blocking").addEventListener("submit", (event) => {
  event.preventDefault();
  let sites;
  try {
    sites = readSites(el("sites").value);
  } catch {
    show("Write each site as a name, like mybank.com.");
    return;
  }
  el("sites").value = sites.join("\n");
  void attempt(
    ask("block", { sites }).then(() => {
      el("saved").textContent = "Saved";
    }),
  );
});
chrome.runtime.onMessage.addListener(({ changed }) => {
  if (changed) draw(changed);
});
void attempt(
  readSiteHere()
    .then(() => ask("state"))
    .then(draw),
);
