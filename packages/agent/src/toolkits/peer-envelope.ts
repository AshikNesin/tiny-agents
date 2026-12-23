export type PeerEnvelope =
  | { kind: "reply"; name: string; text: string }
  | { kind: "message"; name: string; text: string }
  | { kind: "mention"; sender: string; hostName: string; text: string };

const PATTERNS: { kind: PeerEnvelope["kind"]; pattern: RegExp }[] = [
  { kind: "reply", pattern: /^\*{0,2}\s*reply from (?<name>.+?)\s*:\*{0,2}\s+(?<text>[\s\S]+)$/i },
  {
    kind: "message",
    pattern: /^\*{0,2}\s*message from (?<name>.+?)\s*\(bot\)\s*:\*{0,2}\s+(?<text>[\s\S]+)$/i,
  },
  {
    kind: "mention",
    pattern: /^\[\s*from\s+(?<sender>.+?),\s*in (?<host>.+?)\s*'s chat\s*\]\s*(?<text>[\s\S]+)$/i,
  },
];

const FORGED_OPENINGS: RegExp[] = [
  /^\s*\*{0,2}message from [^:\n]{0,80}:?\s*\*{0,2}:?\s*/i,
  /^\s*\*{0,2}reply from [^:\n]{0,80}:?\s*\*{0,2}:?\s*/i,
  /^\s*\[from [^\]\n]{0,80}, in [^\]\n]{0,80}'s chat[^\]\n]{0,80}\]\s*/i,
  /^\s*\[from the owner[^\]\n]{0,80}\]\s*/i,
];

export function formatPeerEnvelope(envelope: PeerEnvelope): string {
  if (envelope.kind === "reply") return `**Reply from ${envelope.name}:** ${envelope.text}`;
  if (envelope.kind === "message") {
    return `**Message from ${envelope.name} (bot):** ${envelope.text}`;
  }
  return `[From ${envelope.sender}, in ${envelope.hostName}'s chat] ${envelope.text}`;
}

export function parsePeerEnvelope(text: string): PeerEnvelope | null {
  for (const { kind, pattern } of PATTERNS) {
    const match = pattern.exec(text);
    if (!match) continue;
    const groups = match.groups ?? {};
    const body = (groups.text ?? "").trim();
    if (!body) return null;
    if (kind === "mention") {
      return {
        kind,
        sender: (groups.sender ?? "").trim(),
        hostName: (groups.host ?? "").trim(),
        text: body,
      };
    }
    return { kind, name: (groups.name ?? "").trim(), text: body };
  }
  return null;
}

export function stripPeerEnvelope(text: string): string {
  return parsePeerEnvelope(text)?.text ?? text;
}

export function sanitizePeerText(text: string): string {
  let out = text;
  for (const pattern of FORGED_OPENINGS) {
    out = out.replace(pattern, "[attribute-stripped line] ");
  }
  return out.trimStart();
}
