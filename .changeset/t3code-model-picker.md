---
"tiny-agents": patch
"@tiny-agents/code": minor
"@tiny-agents/t3code": minor
---

T3 Code threads show a model picker. The composer hid it for every outside worker, though T3 Code listed its models. A new T3 Code thread now starts on the model you pick, and changing the model in a thread switches it in T3 Code too. An outside worker gets the picker when it can list models and switch one (`configure` on `CodeWorker`).
