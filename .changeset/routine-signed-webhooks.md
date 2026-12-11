---
"tiny-agents": minor
---

Webhook routines can be signed. Making a routine's webhook URL now asks whether deliveries must be signed (on by default in the dialog); a signed URL comes with a `whsec_` secret, shown once, and then only accepts requests with a valid Standard Webhooks signature (`webhook-id`, `webhook-timestamp`, `webhook-signature`) sent within 5 minutes, deduplicated by `webhook-id` (`apps/web/src/server/api/routines/routines.signature.ts`). `POST /api/v1/routines/:id/hook` requires `{ "signed": boolean }` and returns `{ url, secret }`. Unsigned URLs work as before. `pnpm secrets:rotate` also re-seals the signing secrets.
