---
"tiny-agents": patch
---

Error logs now reach Sentry as exceptions with their stack: application log shipping to Sentry was extracted into its own module and fixed — logged errors were being sent as plain messages because the logger serializes them before they are forwarded. Sentry stays optional; nothing is wired when SENTRY_DSN is unset.
