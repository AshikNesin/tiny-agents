# Artifact research

This folder holds the research done on 2026-12-12 into rebuilding the artifact primitive. ADR 0083 (`docs/adr/0083-artifacts-belong-to-the-bot-and-three-tools-edit-them.md`) records what was built. Where the two differ, the ADR is the current decision.

| File                                                                         | What it is                                                                                                                                     |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| [rebuild-design.md](rebuild-design.md)                                       | The report: the recommended design, one decision at a time, its token costs against the old design, and the steps it was built in. Start here. |
| [notes/current-implementation.md](notes/current-implementation.md)           | How artifacts worked in tiny-agents before the rebuild (checkout `86f2814`).                                                                   |
| [notes/chat-products.md](notes/chat-products.md)                             | Claude artifacts, ChatGPT canvas and other chat products: how they create, update and store artifacts.                                         |
| [notes/open-source-assistants.md](notes/open-source-assistants.md)           | OpenClaw, Hermes Agent, pi, Goose, nanobot, CopilotKit OpenBot and Agent Zero.                                                                 |
| [notes/rendering-security-delivery.md](notes/rendering-security-delivery.md) | Sandboxed rendering, storage, versioning, sharing and delivery for a self-hosted agent.                                                        |
| [notes/token-efficiency.md](notes/token-efficiency.md)                       | Measured and claimed token costs of ways to create, edit and read long content.                                                                |

The notes are research records from that date. Their facts about outside projects are not kept up to date.
