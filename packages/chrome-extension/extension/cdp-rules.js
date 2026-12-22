const OPEN_DOMAINS = new Set([
  "Accessibility",
  "Animation",
  "CSS",
  "Console",
  "DOM",
  "DOMDebugger",
  "DOMSnapshot",
  "Debugger",
  "Emulation",
  "IO",
  "Input",
  "Inspector",
  "Log",
  "Network",
  "Overlay",
  "Page",
  "Performance",
  "Runtime",
]);

const OPEN_METHODS = new Set([
  "Fetch.continueRequest",
  "Fetch.failRequest",
  "Target.detachFromTarget",
  "Target.getTargetInfo",
  "Target.setAutoAttach",
]);

const CLOSED_METHODS = new Set([
  "DOM.setFileInputFiles",
  "Network.clearBrowserCache",
  "Network.clearBrowserCookies",
  "Network.deleteCookies",
  "Network.getAllCookies",
  "Network.getCookies",
  "Network.loadNetworkResource",
  "Network.setCookie",
  "Network.setCookies",
  "Page.crash",
  "Page.deleteCookie",
  "Page.getCookies",
  "Page.setDownloadBehavior",
]);

export function siteOf(host) {
  return host.toLowerCase().replace(/^\*?\.+/, "");
}

export function isBlocked(url, blockedSites) {
  let host;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return blockedSites.some((site) => host === site || host.endsWith(`.${site}`));
}

export function refusal(method, params, blockedSites) {
  const domain = method.split(".")[0];
  const open = OPEN_METHODS.has(method) || OPEN_DOMAINS.has(domain);
  if (!open || CLOSED_METHODS.has(method)) {
    return `${method} is not allowed in the owner's own Chrome.`;
  }
  if (method !== "Page.navigate") return undefined;
  const url = String(params?.url ?? "");
  if (url !== "about:blank" && !/^https?:\/\//i.test(url)) {
    return "Only http and https pages open in the owner's own Chrome.";
  }
  if (isBlocked(url, blockedSites)) {
    return `The owner does not let bots open ${new URL(url).hostname} in this Chrome.`;
  }
  return undefined;
}
