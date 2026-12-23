import { isBlocked, refusal } from "./cdp-rules.js";

const PROTOCOL = "1.3";
const COLORS = ["blue", "green", "purple", "orange", "cyan", "pink", "yellow", "red"];
const BLOCK_RULE = 1;

export function createDrivers({ send, blockedSites, onChange, onCanceled }) {
  const drivers = new Map();
  const ownerOf = (tabId) => [...drivers.values()].find((driver) => driver.tabs.has(tabId));

  async function remember() {
    const tabIds = [...drivers.values()].flatMap((driver) => [...driver.tabs]);
    await chrome.storage.session.set({ botTabs: tabIds });
    await applyBlockedSites();
    onChange();
  }

  async function applyBlockedSites() {
    const tabIds = [...drivers.values()].flatMap((driver) => [...driver.tabs]);
    const sites = blockedSites();
    const addRules =
      tabIds.length > 0 && sites.length > 0
        ? [
            {
              id: BLOCK_RULE,
              action: { type: "block" },
              condition: { requestDomains: sites, tabIds, excludedResourceTypes: [] },
            },
          ]
        : [];
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [BLOCK_RULE],
      addRules,
    });
  }

  function driverOf(id) {
    const driver = drivers.get(id);
    if (!driver) throw new Error("The owner stopped bots in this Chrome.");
    return driver;
  }

  async function intoGroup(driver, tabId) {
    try {
      const groupId = await chrome.tabs.group(
        driver.groupId === undefined
          ? { tabIds: tabId }
          : { tabIds: tabId, groupId: driver.groupId },
      );
      if (groupId === driver.groupId) return;
      driver.groupId = groupId;
      await chrome.tabGroups.update(groupId, { title: driver.label, color: driver.color });
    } catch (error) {
      console.warn("Could not group the bot's tab", error);
    }
  }

  async function attach(driver, tabId) {
    await chrome.debugger.attach({ tabId }, PROTOCOL);
    driver.tabs.add(tabId);
    await remember();
    if (driver.guard) {
      await chrome.debugger.sendCommand({ tabId }, "Fetch.enable", driver.guard);
    }
    const { targetInfo } = await chrome.debugger.sendCommand({ tabId }, "Target.getTargetInfo");
    await intoGroup(driver, tabId);
    return { tabId, targetInfo };
  }

  async function newTab() {
    const windows = await chrome.windows.getAll({ windowTypes: ["normal"] });
    const usable = windows.filter((window) => !window.incognito);
    const window = usable.find((candidate) => candidate.focused) ?? usable[0];
    if (window) {
      return chrome.tabs.create({ windowId: window.id, url: "about:blank", active: false });
    }
    const created = await chrome.windows.create({ url: "about:blank", focused: false });
    return created.tabs[0];
  }

  async function closeTabs(tabIds) {
    await Promise.all(
      tabIds.map((tabId) =>
        chrome.tabs.remove(tabId).catch((error) => console.warn("Could not close a tab", error)),
      ),
    );
  }

  async function end(id) {
    const driver = drivers.get(id);
    if (!driver) return;
    drivers.delete(id);
    await closeTabs([...driver.tabs]);
    await remember();
  }

  chrome.debugger.onEvent.addListener((source, method, params) => {
    const driver = ownerOf(source.tabId);
    if (!driver) return;
    send({
      event: "cdp",
      driver: driver.id,
      tabId: source.tabId,
      sessionId: source.sessionId,
      method,
      params,
    });
  });

  chrome.debugger.onDetach.addListener(({ tabId }, reason) => {
    const driver = ownerOf(tabId);
    if (!driver) return;
    driver.tabs.delete(tabId);
    send({ event: "detached", driver: driver.id, tabId });
    if (reason === "canceled_by_user") void api.stopAll().then(onCanceled);
    else void remember();
  });

  async function refuseTab(driver, opener, tabId) {
    await closeTabs([tabId]);
    send({ event: "popupRefused", driver: driver.id, tabId, opener });
  }

  async function follow(driver, opener, tabId, url) {
    if (isBlocked(url, blockedSites())) return refuseTab(driver, opener, tabId);
    const { targetInfo } = await attach(driver, tabId);
    const tab = await chrome.tabs.get(tabId);
    if (isBlocked(tab.url, blockedSites())) return refuseTab(driver, opener, tabId);
    send({ event: "popup", driver: driver.id, tabId, opener, targetInfo });
  }

  chrome.webNavigation.onCreatedNavigationTarget.addListener(({ sourceTabId, tabId, url }) => {
    const driver = ownerOf(sourceTabId);
    if (!driver) return;
    follow(driver, sourceTabId, tabId, url).catch((error) =>
      console.warn("Could not follow a new tab", error),
    );
  });

  const ops = {
    version: async () => browserVersion(),
    async startDriver({ driver: id, label }) {
      await end(id);
      drivers.set(id, {
        id,
        label,
        color: COLORS[drivers.size % COLORS.length],
        tabs: new Set(),
        since: Date.now(),
      });
      onChange();
      return {};
    },
    async endDriver({ driver }) {
      await end(driver);
      return {};
    },
    async guard({ driver: id, params }) {
      const driver = driverOf(id);
      driver.guard = params;
      for (const tabId of driver.tabs) {
        await chrome.debugger.sendCommand({ tabId }, "Fetch.enable", params);
      }
      return {};
    },
    async takeover({ driver: id, reason }) {
      driverOf(id).takeover = reason;
      onChange();
      return {};
    },
    async openTab({ driver: id }) {
      const driver = driverOf(id);
      const tab = await newTab();
      return attach(driver, tab.id);
    },
    async closeTab({ driver: id, tabId }) {
      if (driverOf(id).tabs.has(tabId)) await closeTabs([tabId]);
      return {};
    },
    async cdp({ driver: id, tabId, sessionId, method, params }) {
      if (!driverOf(id).tabs.has(tabId)) throw new Error("That tab is closed.");
      const refused = refusal(method, params, blockedSites());
      if (refused) throw new Error(refused);
      const target = sessionId ? { tabId, sessionId } : { tabId };
      return (await chrome.debugger.sendCommand(target, method, params ?? {})) ?? {};
    },
  };

  const api = {
    ops,
    applyBlockedSites,
    list: () =>
      [...drivers.values()].map(({ id, label, tabs, takeover }) => ({
        id,
        label,
        tabs: tabs.size,
        takeover: takeover ?? null,
      })),
    async show(id) {
      const tabId = [...driverOf(id).tabs].at(-1);
      if (tabId === undefined) return;
      const tab = await chrome.tabs.update(tabId, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
    },
    async stopAll() {
      const ids = [...drivers.keys()];
      for (const id of ids) send({ event: "stopped", driver: id });
      await Promise.all(ids.map(end));
    },
    async closeLeftovers() {
      const { botTabs = [] } = await chrome.storage.session.get("botTabs");
      await closeTabs(botTabs);
      await remember();
    },
  };
  return api;
}

function browserVersion() {
  const brands = navigator.userAgentData?.brands ?? [];
  const chromium = brands.find((brand) => brand.brand === "Chromium");
  return {
    protocolVersion: PROTOCOL,
    product: `Chrome/${chromium?.version ?? "0"}.0.0.0`,
    userAgent: navigator.userAgent,
    jsVersion: "",
    revision: "",
  };
}
