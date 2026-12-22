export const UNPAIRED = 401;

export function readPairingLink(text) {
  let link;
  try {
    link = new URL(text.trim());
  } catch {
    throw new Error("Paste the whole link from tiny-agents, Settings, My Chrome.");
  }
  const code = new URLSearchParams(link.hash.slice(1)).get("pair");
  if (!code) throw new Error("That is not a pairing link. Make one in Settings, My Chrome.");
  const local = ["localhost", "127.0.0.1"].includes(link.hostname);
  if (link.protocol !== "https:" && !(local && link.protocol === "http:")) {
    throw new Error("Your tiny-agents server must use https, so nobody can read your key.");
  }
  return { server: link.origin, code };
}

const notJson = () => ({});

export async function post(server, path, body) {
  const response = await fetch(`${server}/api/v1/own-chrome/${path}`, {
    method: "POST",
    credentials: "omit",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const answer = await response.json().catch(notJson);
  if (response.ok) return answer.data;
  const error = new Error(answer.error?.message ?? `The server answered ${response.status}.`);
  error.status = response.status;
  throw error;
}

export async function pair(text) {
  const { server, code } = readPairingLink(text);
  const name = `Chrome on ${navigator.userAgentData?.platform || "this computer"}`;
  const { key } = await post(server, "pair", { code, name });
  return { server, key };
}

export async function openSocket({ server, key }) {
  const { ticket } = await post(server, "ticket", { key });
  const origin = server.replace(/^http/, "ws");
  return new WebSocket(`${origin}/api/v1/own-chrome/socket?ticket=${encodeURIComponent(ticket)}`);
}
