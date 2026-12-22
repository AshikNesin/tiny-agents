import { secretRedactor } from "@tiny-agents/agent";

const SECRET_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
  /\b(?:sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{12,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|glpat-[A-Za-z0-9_-]{20,})\b/g,
  /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{16,}\b/gi,
  /((?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|secret[_-]?key|client[_-]?secret|password|passwd|private[_-]?key)\s*[:=]\s*["']?)([^\s"'`]{8,})(["']?)/gi,
  /([?&](?:api_key|apikey|token|access_token|secret|key|auth)=)([^&\s]{8,})/gi,
  /(https?:\/\/[^/\s:@]+:)([^/\s@]{6,})(@)/gi,
];

export function redactMemorySecrets(text: string): { text: string; redacted: boolean } {
  if (!text) return { text, redacted: false };
  let out = secretRedactor.scrub(text);
  let redacted = out !== text;

  out = out.replace(SECRET_PATTERNS[0]!, (match) => {
    redacted = true;
    return `[redacted ${match.length} chars]`;
  });
  out = out.replace(SECRET_PATTERNS[1]!, (match) => {
    redacted = true;
    return `[redacted ${match.length} chars]`;
  });
  out = out.replace(SECRET_PATTERNS[2]!, (_match, prefix: string) => {
    redacted = true;
    return `${prefix}[redacted]`;
  });
  out = out.replace(
    SECRET_PATTERNS[3]!,
    (_match, prefix: string, secret: string, suffix: string) => {
      redacted = true;
      return `${prefix}[redacted ${secret.length} chars]${suffix}`;
    },
  );
  out = out.replace(SECRET_PATTERNS[4]!, (_match, prefix: string) => {
    redacted = true;
    return `${prefix}[redacted]`;
  });
  out = out.replace(SECRET_PATTERNS[5]!, (_match, prefix: string, _secret: string, at: string) => {
    redacted = true;
    return `${prefix}[redacted]${at}`;
  });

  return { text: out, redacted };
}
