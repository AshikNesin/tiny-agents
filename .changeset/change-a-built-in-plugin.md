---
"tiny-agents": minor
"@groot/web": minor
---

A bot can now change the app's own features while it runs. The built-in plugins are listed by `read_plugin`, and a file written under a built-in's name is laid over the shipped one: the app rebuilds that plugin's pages and shows them without a reload. Switching the plugin off in Settings brings the shipped version back. A plugin's page may now also import the app's UI kit, its icon library and the other packages the app offers, in place of only React. So far this covers the page half of a built-in (ADR 0135).
