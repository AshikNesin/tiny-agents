---
"@tiny-agents/agent": patch
---

The secret redactor (`packages/agent/src/redact.ts`) now also masks a registered value when it is form-encoded (`URLSearchParams`), `encodeURI`-encoded, or JSON-escaped twice. It masks all values in one longest-first pass, so a short secret no longer masks only the front of a longer one that contains it.
