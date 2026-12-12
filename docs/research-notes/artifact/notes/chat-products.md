# Chat-product artifacts / canvas: creation and update protocols, types, storage, pain points (as of December 2026)

Source-quality legend used below:

- **[official]** vendor docs, help center, engineering blog, or the vendor's own open-source repo.
- **[leaked]** system prompt extracted by third parties and posted on GitHub/gists/X. Unverified by the vendor; versions differ between copies.
- **[secondary]** third-party write-up, blog or forum report.

Research caveat: several primary pages returned HTTP 404 through this session's fetcher (OpenAI help center canvas article, Open WebUI artifacts page under its old path, LibreChat's artifacts prompt source file, the asgeirtj canmore file). Where that happened the finding is taken from a search-result summary or a mirror and is marked.

---

## 1. Inline markup vs dedicated tool call vs plain files surfaced by a presenter: mechanisms and trade-offs

### Takeaway

Three mechanisms exist and the industry has moved along them in order: inline tags in the assistant message (Claude 2024, LobeChat, LibreChat, bolt.new), a dedicated tool call (ChatGPT `canmore`, Claude `artifacts` tool 2025, Vercel template), and "write a real file, then call a present/publish tool with the path" (Claude from mid-2026, Claude Code, Manus, Devin/Replit-style agents). No vendor publishes a head-to-head measurement of the three; the evidence is that the two largest products both abandoned or never used inline markup for edits, and Anthropic's 2026 protocol is file-plus-publish.

### Cited Findings

**Mechanism per system**

| System                                  | Creation mechanism                                                                                                                                                                                                                       | Source class                |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| Claude.ai, 2024 (3.5 Sonnet)            | Inline `<antArtifact identifier type title [language]>…</antArtifact>` streamed in the assistant message, preceded by a one-sentence `<antThinking>` evaluation                                                                          | leaked                      |
| Claude.ai, 2025 (Claude 4 / Sonnet 4.5) | `artifacts` tool with `create` / `update` (`old_str`,`new_str`) / `rewrite` commands; same MIME type list                                                                                                                                | leaked + secondary          |
| Claude.ai + Claude Code, 2026           | Model writes a self-contained HTML (or `.md`) file with ordinary file tools, then calls an `Artifact` tool with the file path; typed templates (Docs, Slides, Design, Sheets, Whiteboards, Data, Motion) go through their own connectors | official + leaked           |
| ChatGPT Canvas                          | Tool namespace `canmore`: `create_textdoc`, `update_textdoc`, `comment_textdoc`                                                                                                                                                          | leaked                      |
| Vercel ai-chatbot template              | Tools `createDocument` / `updateDocument` / `requestSuggestions`; the tool handler makes a _second_ model call that streams the content to the client as custom data parts                                                               | official                    |
| LibreChat                               | Inline remark-directive `:::artifact{identifier type title}` wrapping a fenced code block, rendered with Sandpack                                                                                                                        | official                    |
| LobeChat                                | Inline `<lobeArtifact identifier type title>` + visible `<lobeThinking>`; parsed by a rehype plugin                                                                                                                                      | official RFC + secondary    |
| Open WebUI                              | No protocol: HTML/SVG/JS content in the reply is auto-detected and rendered in an Artifacts tab                                                                                                                                          | official                    |
| bolt.new                                | Inline `<boltArtifact id title>` containing ordered `<boltAction type="file" filePath>` and `<boltAction type="shell">`                                                                                                                  | official (open-source repo) |
| Manus                                   | Files in the sandbox are the artifact; context holds only paths                                                                                                                                                                          | official blog               |
| Chainlit                                | Developer code (not the model) attaches typed elements to a message with `display` = inline / side / page                                                                                                                                | official                    |

- Claude 3.5 Sonnet prompt: artifacts open with `<antArtifact>`, attributes `identifier` (kebab-case, reused for updates), `type` (MIME), `title`, plus `language` for code; before each artifact the model writes one sentence in `<antThinking>` evaluating it against the criteria; one artifact per message unless asked; "if unsure, don't create an artifact" **[leaked]** — [dedlim gist, Claude 3.5 Sonnet artifacts prompt](https://gist.github.com/dedlim/6bf6d81f77c19e20cd40594aa09e3ecd)
- Claude's later tool form is described by users as a function with parameters like `command` ("create", "update", "rewrite"), an artifact id, and `old_str`/`new_str` **[secondary, bug report]** — [claudeissues.com #9434](https://claudeissues.com/issue/9434-bug-claude-web-not-given-an-error-message-when-it-passes-in-an-incorrect-string)
- Leaked Claude Sonnet 5.5 prompt (mid-2026): "For anything else, Claude writes the self-contained HTML to a file and calls Artifact with the file's path."; revisions: "Claude edits its files and calls Artifact again for the same artifact."; standalone files are delivered with a separate `SendUserFile` tool; typed artifacts listed are Slides, Docs, Sheets, Design, Whiteboard, Tasks, Design System, Motion, Dashboard; "In a hand-built page, markup, styles and script stay in one file." **[leaked; only the first 100k of ~590k characters were read]** — [asgeirtj/system_prompts_leaks claude-sonnet-5.5.md](https://raw.githubusercontent.com/asgeirtj/system_prompts_leaks/refs/heads/main/Anthropic/claude-sonnet-5.5.md)
- Official confirmation of the file-based model in Claude Code: "The published file must be `.html`, `.htm`, or `.md`"; "An artifact is a single HTML page"; Claude "publishes again to the same URL"; a "one-step update" is "a small change Claude makes to an artifact's file as part of a publish, instead of through an `Edit` or `Write` call" **[official]** — [Claude Code docs: artifacts](https://code.claude.com/docs/en/artifacts.md)
- Anthropic retired the chat-inline artifact: artifacts "made before September 16, 2026" are "legacy artifacts" and can no longer be created; creating or editing artifacts in chat now requires the "Cloud code execution and file creation" setting **[official]** — [Claude help: What are artifacts](https://support.claude.com/en/articles/9487310-what-are-artifacts-and-how-do-i-use-them)
- ChatGPT `canmore`: `create_textdoc{name, type, content}`, `update_textdoc{updates:[{pattern, multiple, replacement}]}`, `comment_textdoc{comments:[{pattern, comment}]}`; guidance "Lean towards NOT using `canmore` if the content can be effectively presented in the conversation" **[leaked, Oct 2024 GPT-4o copy]** — [dg gist, gpt-4o-canmore](https://gist.github.com/dg/72bc9f585a068d2e9c4edc5ae4c6d9ee)
- OpenAI trained (not only prompted) the canvas trigger: correct triggering 83% for writing and 94% for coding versus a prompted zero-shot GPT-4o baseline; the coding trigger was deliberately biased against opening canvas "to avoid disrupting power users"; trained with synthetic data distilled from o1-preview and 20+ automated evals **[official]** — [OpenAI: Introducing canvas](https://openai.com/index/introducing-canvas/)
- Vercel template: `onCreateDocument({title, dataStream})` calls `streamText` with the title as prompt and writes each delta to the data stream; `onUpdateDocument({document, description, dataStream})` makes a second `streamText` call whose system prompt contains the existing `document.content`; the client applies parts in `onStreamPart` (part types named on the page: `content-update`, `info-update`) **[official]** — [chatbot.ai-sdk.dev: artifacts](https://chatbot.ai-sdk.dev/docs/customization/artifacts)
- LibreChat: `:::artifact{identifier="unique-id" type="text/html" title="Short Title"}`, content in a fenced code block, closed with `:::`; three per-agent modes (Normal, shadcn/ui, Custom where the agent's own instructions must teach the syntax); user can edit source only after streaming finishes **[official]** — [LibreChat docs: artifacts](https://www.librechat.ai/docs/features/artifacts)
- LobeChat's RFC states the problem with inline tags directly: `antThinking`/`antArtifact` tags are not displayed by a standard React Markdown renderer, so they are parsed into rehype nodes and replaced by React components; a later commit had to insert an empty line between adjacent `lobeThinking` and `lobeArtifact` tags to make parsing work **[official RFC + fork commit]** — [LobeHub RFC 053](https://lobehub.com/de/blog/rfc-053); [fork commit](https://github.forks.workers.dev/latentcat/lobe-chat/commit/7d782b1165c7d075c9ad917a0bc19ed1307c5596)
- Open WebUI: "Detect Artifacts Automatically" is on by default and opens the tab when a new artifact is generated; only single-page HTML, SVG, complete web pages (HTML+JS+CSS) and JS visualizations (ThreeJS, D3) render; Markdown documents, code snippets and React components are not rendered as artifacts **[official]** — [Open WebUI docs: code execution & artifacts](https://docs.openwebui.com/features/chat/code-execution); [older artifacts page](https://docs.openwebui.com/features/code-execution/artifacts)
- bolt.new: `<boltArtifact>` has `title` and kebab-case `id` ("For updates, reuse the prior identifier"); actions are `shell` and `file` (with `filePath` relative to cwd); "The order of the actions is VERY IMPORTANT"; dependencies first **[official repo]** — [stackblitz/bolt.new prompts.ts](https://raw.githubusercontent.com/stackblitz/bolt.new/main/app/lib/.server/llm/prompts.ts)
- Chainlit: elements (Text, Image, PDF, etc.) are attached by application code; `side` shows a clickable name that opens beside the message, `page` opens a dedicated page, `inline` renders in the message; `cl.ElementSidebar.set_elements(...)` opens the side panel programmatically **[official]** — [Chainlit docs: elements](https://docs.chainlit.io/concepts/element)
- CopilotKit frames the design space as tiers from "high control, low freedom" (predefined components driven by tool calls, AG-UI) through declarative JSON UI (A2UI, Open-JSON-UI) to "low control, high freedom" (MCP Apps / open-ended generated UI) **[official repo]** — [CopilotKit/generative-ui](https://github.com/CopilotKit/generative-ui)

**Reported trade-offs**

- Token cost of artifacts is paid as output tokens: "a styled page is more token-intensive than the same content as terminal text. Inline CSS, JavaScript for interactive controls, and especially images embedded as data URIs are the main contributors" **[official]** — [Claude Code docs: artifacts](https://code.claude.com/docs/en/artifacts.md)
- Streaming UX of the tool form: users watch old text disappear and new text appear live as `old_str`/`new_str` are generated, while the model itself is unaware of this and gets no error signal **[secondary, Oct 2025]** — [Bram Cohen: How Claude Web is Broken](https://bramcohen.com/p/how-claude-web-is-broken)
- JSON-wrapped code is itself a reliability cost: Aider found that structured formats with JSON escaping "often" produce invalid code or decode failures, and that function/tool-calling edit formats did not perform as well as a plain diff in the message **[official, Aider benchmark]** — [aider.chat: unified diffs](https://aider.chat/docs/unified-diffs.html)
- v0 treats the stream as something to repair in flight: "LLM Suspense" rewrites imports during streaming in under 100 ms with no extra model call; long blob-storage URLs are swapped for short placeholders before the call and restored after, so the model "reads and writes fewer tokens"; post-stream autofixers (deterministic + a small fine-tuned model) run in under 250 ms; Vercel says generated code errors "as often as 10% of the time" and the pipeline gives a "double-digit increase in success rates" **[official]** — [Vercel: How we made v0 an effective coding agent](https://vercel.com/blog/how-we-made-v0-an-effective-coding-agent)
- Cache cost of anything that mutates earlier context: "even a single-token difference can invalidate the cache from that token onward"; cached input 0.30 USD/MTok vs 3 USD/MTok uncached on Claude Sonnet; Manus's input:output ratio is about 100:1 **[official]** — [Manus: Context Engineering for AI Agents](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus)

### Inferences

- Inline markup gives the best first-paint streaming and needs no tool support from the model, which is why every open-source UI that must work with arbitrary models (LibreChat, LobeChat, Open WebUI) uses markup or detection. Its costs are a custom streaming parser, fragile parsing at tag boundaries (the LobeChat blank-line fix), and the full artifact body living inside the assistant message forever.
- A tool call gives a typed, validated operation and a place to return an error, but the two documented implementations show the tool only pays off if the tool result actually reports failure (Claude's silent no-op is the counter-example).
- File-plus-presenter costs one extra tool call, but reuses the edit tools the model is already best at, gives multi-file for free, makes the artifact addressable outside the conversation, and keeps the body out of the message history. Anthropic's move to this form in 2026 is the strongest available signal; it is an inference, not a published Anthropic rationale.
- The Vercel "tool triggers a second model call" design keeps the artifact body out of the main conversation entirely (the main model only sees title/description), at the price of the writer model not seeing the full chat.

### Gaps

- No vendor has published a measured comparison (latency, token overhead, failure rate) of inline tag vs tool call vs file for the same model. All trade-off statements above are per-system reports.
- Anthropic's reason for replacing `<antArtifact>` with the `artifacts` tool and then with files is not documented in any source found.
- Gemini Canvas, Copilot Pages and Le Chat canvas: no protocol-level source (leaked or official) was found for how the model emits canvas content.
- assistant-ui, big-AGI and Onyx: searches returned no artifact-specific mechanism documentation; not covered.
- Devin and Replit Agent: only leaked tool lists found (see section 2); nothing on how output is surfaced as an artifact/preview.

---

## 2. How edits are handled, and reported failure modes

### Takeaway

Exact-unique-string replacement is the dominant edit primitive (Claude `update`, Claude Code `Edit`, Devin, Replit), with a hard-coded escape hatch to full rewrite; ChatGPT uses regex but instructs the model to rewrite whole code documents with `.*`; bolt.new and the Vercel template only do full rewrites. The best-documented failures are silent non-matching replacements on Claude.ai and lazy "rest of code unchanged" placeholders on full rewrites.

### Cited Findings

- Claude `artifacts` tool rule: "Use update when changing fewer than 20 lines and fewer than 5 distinct locations."; update may be called at most 4 times per message, after which substantial changes require a rewrite; "old_str must be perfectly unique (i.e. appear EXACTLY once) in the artifact." **[leaked, Sonnet 4.5, Sep 29 2025]** — [elder-plinius/CL4R1T4S Claude Sonnet 4.5](https://raw.githubusercontent.com/elder-plinius/CL4R1T4S/main/ANTHROPIC/Claude_Sonnet-4.5_Sep-29-2025.txt)
- The same thresholds appear in a Claude 4 Opus copy (May 2025) **[leaked]** — [Wyatt Walls on X](https://x.com/lefthanddraft/status/1925627622215524810)
- Failure: a non-matching `old_str` produced a new version identical to the old one with no error: "It made a v2 but it looks identical to v1" **[secondary bug report]** — [claudeissues.com #9434](https://claudeissues.com/issue/9434-bug-claude-web-not-given-an-error-message-when-it-passes-in-an-incorrect-string)
- Bram Cohen (Oct 3 2025): on no match the tool result is "still OK with no hint that there was an error"; uniqueness is not enforced (with multiple matches the first is replaced silently); the model "cannot reread the file" so it reproduces long passages from memory and gets stuck insisting edits were applied. Proposed fix: return an explicit error and include the full current artifact text in it **[secondary]** — [How Claude Web is Broken](https://bramcohen.com/p/how-claude-web-is-broken)
- 2026 Claude protocol: no artifact-specific edit command; "Claude edits its files and calls Artifact again for the same artifact" **[leaked]** — [claude-sonnet-5.5.md](https://raw.githubusercontent.com/asgeirtj/system_prompts_leaks/refs/heads/main/Anthropic/claude-sonnet-5.5.md)
- Optimistic concurrency in the 2026 system: "If an editor publishes while Claude holds an older copy of the page, Claude Code refuses a publish built on that copy. Claude then merges its changes onto the newer version and publishes again." **[official]** — [Claude Code docs: artifacts](https://code.claude.com/docs/en/artifacts.md)
- ChatGPT `update_textdoc`: each `pattern`/`replacement` is a Python regex applied with `re.finditer` and `re.Match.expand`; code documents are to be rewritten with a single `.*` pattern; `document` types usually get `.*` unless only a small isolated section changes **[leaked, via mirror summary]** — [system_prompts_leaks tool-canvas-canmore (mirror)](https://github-users.yhajoa.workers.dev/asgeirtj/system_prompts_leaks/blob/main/OpenAI/tool-canvas-canmore.md); [dg gist](https://gist.github.com/dg/72bc9f585a068d2e9c4edc5ae4c6d9ee)
- OpenAI: the model makes targeted edits when the user has explicitly selected text, and otherwise favors rewriting; canvas-trained GPT-4o was 18% better than prompted GPT-4o on targeted edits **[official]** — [Introducing canvas](https://openai.com/index/introducing-canvas/)
- bolt.new: "CRITICAL: Always provide the FULL, updated content of the artifact."; "NEVER use placeholders like" `<- leave original code here ->`; "Avoid any form of truncation or summarization." **[official repo]** — [bolt.new prompts.ts](https://raw.githubusercontent.com/stackblitz/bolt.new/main/app/lib/.server/llm/prompts.ts)
- Claude 3.5 inline protocol: an update re-emits the whole artifact under the same identifier; artifacts "must contain the complete content, with no truncation" **[leaked]** — [dedlim gist](https://gist.github.com/dedlim/6bf6d81f77c19e20cd40594aa09e3ecd)
- Vercel template: "Updates are full regenerations, not patches"; the example passes the current content as an OpenAI `prediction` (predicted outputs) to speed the rewrite **[official]** — [chatbot.ai-sdk.dev: artifacts](https://chatbot.ai-sdk.dev/docs/customization/artifacts)
- A community fork of the Vercel template adds an `editDocument` tool and describes `updateDocument` as "for full rewrites when editDocument is inefficient" **[secondary, one project's config]** — [continue.dev hub: vercel-ai-chatbot-assistant](https://hub.continue.dev/nate/vercel-ai-chatbot-assistant)
- v0: `<QuickEdit>` is for small changes "in a few (1-20) lines of code and a few (1-3) steps"; larger changes write complete code; in the CodeProject format unchanged sections are marked with a fixed-pattern "existing code" comment and "the system will merge together the original code block with the specified edits" **[leaked]** — [x1xhlol collection, v0 (mirror)](https://www.mintlify.com/x1xhlol/system-prompts-and-models-of-ai-tools/commercial/v0)
- Lovable: `lov-write` for full file contents and `lov-line-replace` for search-and-replace anchored by line numbers; prompt says to prefer search-replace and use write only for new or fully rewritten files **[leaked]** — [x1xhlol collection, Lovable (mirror)](https://www.mintlify.com/x1xhlol/system-prompts-and-models-of-ai-tools/commercial/lovable)
- Devin: XML-style `str_replace` command with `old_str`/`new_str` that must match exactly including whitespace. Replit Agent: `str_replace_editor` with view / create / str_replace / insert / undo_edit **[leaked]** — [x1xhlol Devin (mirror)](https://www.mintlify.com/x1xhlol/system-prompts-and-models-of-ai-tools/commercial/devin); [x1xhlol Replit (mirror)](https://www.mintlify.com/x1xhlol/system-prompts-and-models-of-ai-tools/commercial/replit)
- Anthropic's API text editor tool defines the same primitive: `str_replace` with `old_str` that "must match exactly, including whitespace and indentation" **[official]** — [Claude docs: text editor tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/text-editor-tool)
- Measured laziness (Aider, 89 refactoring tasks, GPT-4 Turbo): SEARCH/REPLACE scored 20% with lazy comments on 12 tasks; unified diff scored 61% with lazy comments on 4 tasks (about 3X less). Line-number formats did worse; fine-grained "surgical" edits raised editing errors 30-50% versus whole-block ("high level") hunks; disabling flexible/fuzzy patch application increased editing errors 9X. Emotional-appeal prompts made both formats worse **[official benchmark; old models, 2023-24]** — [aider.chat: unified diffs](https://aider.chat/docs/unified-diffs.html)
- User-reported v0 failures: threads titled "Tired of v0 randomly removing existing content" and "Every edit and re-generation erases all context" **[secondary forum]** — [Vercel community 13390](https://community.vercel.com/t/tired-of-v0-randomly-removing-existing-content-try-this/13390.md); [Vercel community 11500](https://community.vercel.com/t/every-edit-and-re-generation-erases-all-context/11500)
- User-reported ChatGPT canvas failures: edits not reliably saved, older version restored after a save, hard to find a previous version in long edit chains **[secondary forum]** — [OpenAI community 1231713](https://community.openai.com/t/canvas-overwrites-work-without-warning-major-issue-for-creators/1231713)
- Open WebUI: the model edits through chat and each edit creates a new version; nothing constrains the model to a patch, so every edit is a re-emitted block **[official]** — [Open WebUI docs](https://docs.openwebui.com/features/chat/code-execution)

### Inferences

- Edit-format summary: whole rewrite (Claude 3.5 inline, bolt.new, Vercel template, Open WebUI, ChatGPT for code); exact unique string replace (Claude 2025 tool, Claude Code/2026 file edits, Devin, Replit); regex (ChatGPT documents); line-anchored replace (Lovable); elided-section merge (v0). No product found uses unified diffs as the model-facing artifact edit format, despite Aider's benchmark favoring them for GPT-4-era models.
- The Claude.ai failure was a harness bug, not a weakness of string replace: the same primitive is reliable where a failed match returns an error and the model can re-read the file. A from-scratch design should treat "edit returns an explicit error plus a way to re-read" as mandatory.
- Anthropic's numeric rule (under 20 lines, under 5 locations, max 4 updates, else rewrite) is a prompt-level cost heuristic: many small replaces cost more round trips and more failure chances than one rewrite. With file tools and a re-read available the rule is less necessary.
- Full-rewrite-only systems put the "no placeholders" rule in capitals because truncation is their main failure; patch-based systems trade that for match failures.

### Gaps

- No published failure rate for Claude's `update` command, ChatGPT's regex updates, or Lovable's line replace.
- LibreChat's model-side update instruction (whether an edit re-emits the full artifact under the same identifier) could not be confirmed from the prompt source (404); a docs mirror says the same identifier is reused and each modification creates a new version — [Mintlify mirror of LibreChat docs](https://www.mintlify.com/danny-avila/LibreChat/features/artifacts).
- Aider's numbers are for 2023-24 OpenAI models; no equivalent public benchmark was found for 2026 models.

---

## 3. How user-side edits get back to the model

### Takeaway

Only bolt.new documents a cheap, explicit mechanism: a diff-or-full-file block prepended to the next user message, with the system choosing whichever is smaller. Claude's 2026 system makes the stored artifact the source of truth that the model re-reads (with a stale-version check); for ChatGPT, Gemini and LibreChat the return path is undocumented.

### Cited Findings

- bolt.new: user changes appear in a modifications section at the start of the user message; each modified file is either `<diff path="...">` (GNU unified diff, header omitted) or `<file path="...">` (full content); "The system chooses `<file>` if the diff exceeds the new content size, otherwise `<diff>`."; "ALWAYS use the latest file modifications and make any edits to the latest content of a file." **[official repo]** — [bolt.new prompts.ts](https://raw.githubusercontent.com/stackblitz/bolt.new/main/app/lib/.server/llm/prompts.ts)
- Claude 2026: users can type in docs, edit slides and move design elements directly; "Edit with Claude" on highlighted text; "Ask Claude inside an artifact (beta)" lets the user point at a section, and Claude "saves a new version" with an Undo **[official]** — [Claude help: What are artifacts](https://support.claude.com/en/articles/9487310-what-are-artifacts-and-how-do-i-use-them)
- Claude Code: to update from another session or after someone else's edit, "Claude pulls the current content and republishes with their changes"; a publish built on an older copy is refused and Claude merges onto the newer version **[official]** — [Claude Code docs: artifacts](https://code.claude.com/docs/en/artifacts.md)
- Claude Code: comments on an artifact are a return channel; a comment with "Send to Claude" or an `@claude` mention reaches the publishing session, which can read the thread and reply; rate limit of 60 comments/activations from other editors per artifact per hour **[official]** — [Claude Code docs: artifacts](https://code.claude.com/docs/en/artifacts.md)
- Claude Code documents an explicit pattern where the artifact is an editor whose result the user pastes back: an export control such as a "Copy as prompt" button "so the result of interacting with the page flows back into the session" **[official]** — [Claude Code docs: artifacts](https://code.claude.com/docs/en/artifacts.md)
- "Try fixing with Claude" sends runtime error details from the artifact back to the model **[official]** — [Claude help: What are artifacts](https://support.claude.com/en/articles/9487310-what-are-artifacts-and-how-do-i-use-them)
- ChatGPT: users can type directly in the canvas; selecting text steers the model to a targeted edit rather than a rewrite **[official]** — [Introducing canvas](https://openai.com/index/introducing-canvas/)
- LibreChat: user edits in the Code tab "are saved back to the message", so the stored assistant message itself is modified **[official]** — [LibreChat docs: artifacts](https://www.librechat.ai/docs/features/artifacts)
- Vercel template: the content renderer receives `onSaveContent`; the `Document` table key is (`id`, `createdAt`), so a save can be a new version row **[official; the row-per-version reading is an inference from the composite key]** — [chatbot.ai-sdk.dev: artifacts](https://chatbot.ai-sdk.dev/docs/customization/artifacts)
- Gemini Canvas: users edit code directly in a Code view; a "Show console" option exposes errors and logs from the preview; changes are auto-saved **[official]** — [Google Gemini help: Canvas](https://support.google.com/gemini/answer/16047321?hl=en)

### Inferences

- Two workable patterns exist: (a) push — inject a diff of the user's change into the next turn (bolt); (b) pull — the artifact store is authoritative, the model is told the version changed and re-reads before editing (Claude 2026). Pattern (b) costs a read but never leaves the model editing a stale copy, and its version check converts stale edits into explicit errors.
- LibreChat's approach (mutating the stored assistant message) is the cheapest to build and means the model simply sees the edited text next turn, but it rewrites history and breaks prompt caching from that message onward (per the Manus cache finding in section 1).
- Selection context ("user highlighted this span") is a cheap, high-value signal: OpenAI uses it to switch between targeted edit and rewrite.

### Gaps

- How ChatGPT serializes a user's manual canvas edit into the model's context is not in any leaked prompt or official page found; a targeted search for it returned nothing.
- Same gap for Gemini Canvas, Copilot Pages and Le Chat.
- Whether Claude's typed editors (Docs/Slides) send the model a diff or only a "changed" signal is not documented in the sources read.

---

## 4. What happens to artifact content in conversation history / context window

### Takeaway

Inline and tool-argument designs leave every version's full body in the transcript; only file-centric designs (Manus explicitly, Claude 2026 and the Vercel template structurally) keep the body out of history and hold a restorable reference instead. Manus is the only vendor that states this as a principle.

### Cited Findings

- Manus: "Our compression strategies are always designed to be restorable."; "the content of a web page can be dropped from the context as long as the URL is preserved"; "a document's contents can be omitted if its path remains available in the sandbox."; the file system is "unlimited in size, persistent by nature" and used "not just as storage, but as structured, externalized memory." **[official]** — [Manus: Context Engineering for AI Agents](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus)
- Manus on cache: "the KV-cache hit rate is the single most important metric for a production-stage AI agent"; context should be append-only because a single-token change invalidates the cache from that point; typical task is about 50 tool calls **[official]** — [Manus: Context Engineering](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus)
- Manus on errors: "leave the wrong turns in the context"; "Erasing failure removes evidence." **[official]** — [Manus: Context Engineering](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus)
- Claude 2025 tool design: the model "cannot reread the file" and must reproduce passages from memory of earlier turns **[secondary]** — [Bram Cohen](https://bramcohen.com/p/how-claude-web-is-broken)
- Claude 3.5 inline design: every update re-emits the complete artifact in the assistant message **[leaked]** — [dedlim gist](https://gist.github.com/dedlim/6bf6d81f77c19e20cd40594aa09e3ecd)
- Vercel template: the body is produced by a second model call inside the tool and streamed to the client as data parts; the document is stored in a `Document` table, not in the message **[official]** — [chatbot.ai-sdk.dev: artifacts](https://chatbot.ai-sdk.dev/docs/customization/artifacts)
- Claude Code 2026: the session can "save the page's full source to a local file, which Claude can open", i.e. content re-enters context by an explicit read **[official]** — [Claude Code docs: artifacts](https://code.claude.com/docs/en/artifacts.md)
- v0 swaps long blob URLs for short placeholders before the model call and restores them afterwards **[official]** — [Vercel: v0 coding agent](https://vercel.com/blog/how-we-made-v0-an-effective-coding-agent)

### Inferences

- In a file-based design, creation still puts the body in history once (as the write tool's arguments), and each string-replace adds only the changed span; superseded bodies can later be compacted to "path + version" without loss because the store can restore them. This is the Manus rule applied to artifacts.
- Compaction that rewrites old turns conflicts with the cache rule; the two are reconciled by compacting only at defined boundaries, or by never putting the body in a cacheable prefix in the first place (the Vercel second-call design).
- A design where the model's memory of the artifact is the only copy (Claude 2025) is the root of the "edits from memory drift from reality" failure; any new design needs a cheap read-current-version operation.

### Gaps

- No source states whether claude.ai or ChatGPT strip or summarize old artifact versions from the context they send to the model.
- No measured figure for how much of a long artifact-heavy conversation's tokens are superseded versions.

---

## 5. Types that exist, which are used, and how dependencies are handled

### Takeaway

The original MIME-typed set (markdown, code, HTML, SVG, Mermaid, React) has collapsed toward "one self-contained HTML page plus a few first-class document templates" at Anthropic; React-in-a-bundler survives in LibreChat and ChatGPT. Dependencies are handled either by a fixed pre-installed import list or by a CDN allowlist enforced with CSP.

### Cited Findings

- Claude 2024-25 types: `application/vnd.ant.code` (with `language`), `text/markdown`, `text/html` (single file), `image/svg+xml` (viewBox, not width/height), `application/vnd.ant.mermaid`, `application/vnd.ant.react` **[leaked]** — [dedlim gist](https://gist.github.com/dedlim/6bf6d81f77c19e20cd40594aa09e3ecd); [CL4R1T4S Sonnet 4.5](https://raw.githubusercontent.com/elder-plinius/CL4R1T4S/main/ANTHROPIC/Claude_Sonnet-4.5_Sep-29-2025.txt)
- Claude React dependencies, 2024: React, lucide-react@0.263.1, recharts, shadcn/ui; "NO OTHER LIBRARIES (e.g. zod, hookform) ARE INSTALLED OR ABLE TO BE IMPORTED."; Tailwind classes only with no arbitrary values (e.g. `h-[600px]`); external scripts only from cdnjs.cloudflare.com; no web images, use `/api/placeholder/400/320` **[leaked]** — [dedlim gist](https://gist.github.com/dedlim/6bf6d81f77c19e20cd40594aa09e3ecd)
- Claude React dependencies, Sep 2025: adds mathjs, lodash, d3, Plotly, Papaparse, SheetJS, Chart.js, Tone, mammoth, tensorflow and Three.js (r128) **[leaked]** — [CL4R1T4S Sonnet 4.5](https://raw.githubusercontent.com/elder-plinius/CL4R1T4S/main/ANTHROPIC/Claude_Sonnet-4.5_Sep-29-2025.txt)
- Claude 2026: source must be `.html`, `.htm` or `.md` (Markdown renders "as styled document pages with syntax-highlighted code"); scripts load from six CDN hosts (cdnjs, Tailwind, jQuery, unpkg, Plotly, selected jsDelivr paths such as `/npm/`); fonts from Google Fonts, others inlined as `@font-face` data URIs; "The CSP blocks all other third-party scripts. An image from your server or a `fetch`, XHR, or WebSocket call to your API fails."; images embedded as data URIs; rendered page at most 16 MiB **[official]** — [Claude Code docs: artifacts](https://code.claude.com/docs/en/artifacts.md)
- Claude 2026 templates: Docs, Slides, Design (all plans); Data; Sheets (beta); Whiteboards (beta); Motion (beta). Exports: Docs to Word/PDF/Markdown/HTML/plain text/Google Docs; Slides to PowerPoint/PDF/Google Slides; Designs to zip/PDF/PowerPoint/standalone HTML; animations to MP4 **[official]** — [Claude help: What are artifacts](https://support.claude.com/en/articles/9487310-what-are-artifacts-and-how-do-i-use-them)
- Claude creation threshold: content that is "significant and self-contained, typically over 15 lines" and likely to be edited, reused or referred back to **[official]** — [Claude help: What are artifacts](https://support.claude.com/en/articles/9487310-what-are-artifacts-and-how-do-i-use-them)
- ChatGPT types: `document` (markdown, rich-text editor), `code/*` (about 30 languages plus `code/other`), and `webview` (single HTML file with inline JS/CSS in an unprivileged iframe, no cross-domain resources) in the Oct 2024 copy; later copies say `code/react` and `code/html` "can be previewed in ChatGPT's UI"; creation threshold about 10 lines **[leaked]** — [dg gist](https://gist.github.com/dg/72bc9f585a068d2e9c4edc5ae4c6d9ee); [asgeirtj ChatGPT tools (mirror)](https://mintlify.wiki/asgeirtj/system_prompts_leaks/openai/chatgpt-tools)
- LibreChat types: `text/html`, `application/vnd.react`, `image/svg+xml`, `application/vnd.mermaid`, `text/markdown`; React artifacts import "a fixed set of common libraries" and "anything else will fail to load"; admins can self-host the Sandpack bundler **[official]** — [LibreChat docs: artifacts](https://www.librechat.ai/docs/features/artifacts)
- LobeChat types include `application/lobe.artifacts.code`, `application/lobe.artifacts.react`, `image/svg+xml`, `text/html` **[secondary copies of the prompt]** — [HF space copy of LobeChat prompt](https://huggingface.co/spaces/K00B404/HugChatWrap/blob/main/system_prompts.py)
- Vercel template kinds: `text`, `code`, `image`, `sheet`; a new kind needs a client module and a server module and three registrations (handler map, DB enum, client definitions) **[official]** — [chatbot.ai-sdk.dev: artifacts](https://chatbot.ai-sdk.dev/docs/customization/artifacts)
- Gemini Canvas content: documents, slides, apps and code; export to Google Docs, Google Slides/PDF, and Python to Colab **[official]** — [Google Gemini help: Canvas](https://support.google.com/gemini/answer/16047321?hl=en)
- Mistral Le Chat canvas (launched Nov 18 2024, beta): documents, presentations, code, mockups; "modify its contents in place without regenerating responses, version your drafts, and preview your designs" **[official]** — [Mistral release note](https://docs.mistral.ai/resources/release-note/2024-11-18-le-chat-web-search-canvas-and-image-generation)
- Copilot Pages: a persistent, editable page created from a Copilot response; distinct feature is that the page/component can be embedded live in Word, Outlook, OneNote and Teams via "Copy component" (Loop component) **[official]** — [Microsoft: How Copilot Pages works](https://support.microsoft.com/topic/how-microsoft-365-copilot-pages-works-d155bd99-c3cc-4ef8-8da4-c0a92bfce29b); [Microsoft: compare Loop, Pages, Notebooks](https://support.microsoft.com/en-us/microsoft-365-copilot/compare-microsoft-loop-copilot-pages-and-copilot-notebooks)
- bolt.new dependencies: real `package.json` in a WebContainer; "Add all required dependencies to the `package.json` already and try to avoid `npm i <pkg>` if possible!" **[official repo]** — [bolt.new prompts.ts](https://raw.githubusercontent.com/stackblitz/bolt.new/main/app/lib/.server/llm/prompts.ts)
- v0 fixes hallucinated dependencies after the fact: invalid lucide-react icon names are replaced by the nearest valid icon via embedding search during streaming; missing `package.json` dependencies are added by scanning generated code **[official]** — [Vercel: v0 coding agent](https://vercel.com/blog/how-we-made-v0-an-effective-coding-agent)

### Inferences

- Anthropic dropped the separate React/Mermaid/SVG/code types in favor of a single HTML page: any of them can be expressed as HTML plus an allowed CDN script, which removes the bundler and the type enum from the protocol. Rich documents, decks and sheets became separate products with their own editors and storage rather than MIME types.
- Pinned-version import lists age badly (lucide-react@0.263.1 and Three.js r128 were still pinned in a 2025 prompt), and the model must be told the list in the prompt. A CDN allowlist moves version choice to the page and enforcement to CSP.
- "Single self-contained file, everything inlined" is the common denominator across Claude HTML, ChatGPT `webview`, and Open WebUI.

### Gaps

- No vendor publishes usage share by artifact type. "Which types users actually use" can only be inferred from which types vendors kept (HTML page, document, slides, sheet) and dropped (standalone code, Mermaid, SVG as first-class types at Anthropic).
- LibreChat's exact library list and versions (source file 404).
- Whether ChatGPT canvas is still offered in its 2024-25 form: one Medium post claims OpenAI "quietly killed it" and an OpenAI community thread asks to "restore Canvas"; no official confirmation was found — [Medium post](https://medium.com/@mubashirburfat4/i-used-chatgpts-canvas-feature-for-six-months-then-openai-quietly-killed-it-88c542f1a63f); [OpenAI community 1393271](https://community.openai.com/t/canvas-again-restore-canvas-as-a-persistent-model-independent-workspace/1393271).

---

## 6. Persistence across conversations and identity

### Takeaway

Early artifacts were identified by a model-chosen kebab-case identifier scoped to one conversation and could not be reopened elsewhere. Claude's 2026 system gives each artifact a server-assigned UUID and stable URL, a gallery, versions, and update-from-any-session; this is the only fully documented cross-conversation model.

### Cited Findings

- Claude 2024: `identifier` is a descriptive kebab-case string chosen by the model; updates reuse it within the conversation **[leaked]** — [dedlim gist](https://gist.github.com/dedlim/6bf6d81f77c19e20cd40594aa09e3ecd)
- Users worked around conversation-scoped identity with custom instructions forcing persistent, distinct identifiers in Projects **[secondary]** — [lmmx gist](https://gist.github.com/lmmx/b4e9577b544d12a54c9102adefc0a550)
- Claude 2026: URL form `https://claude.ai/code/artifact/5fbea6f3-...`; "To update an artifact from a different session, give Claude its URL, or attach it with `/artifacts`"; the list is read from the account so it "works in a new session and after `/clear`"; galleries at claude.ai/code/artifacts and claude.ai/artifacts; artifacts can be moved into shared folders; "Duplicate" in the title menu makes a copy **[official]** — [Claude Code docs: artifacts](https://code.claude.com/docs/en/artifacts.md)
- Versions are first-class server objects: the Compliance API exposes `GET /v1/compliance/apps/code/artifacts/{artifact_id}/versions/{version_id}`; Enterprise can set separate retention for private and shared artifacts **[official]** — [Claude Code docs: artifacts](https://code.claude.com/docs/en/artifacts.md)
- A repository can pin its artifact: `/design-sync` records the artifact's link in a JSON file in the repository so teammates update the same artifact **[official]** — [Claude Code docs: artifacts](https://code.claude.com/docs/en/artifacts.md)
- Branching on chat edit is a known hazard: "Editing an earlier message can replace everything after it, and later messages may not be recoverable" **[official]** — [Claude help: What are artifacts](https://support.claude.com/en/articles/9487310-what-are-artifacts-and-how-do-i-use-them)
- Migration cost of changing the model: Cowork "live artifacts" made before August 19 2026 cannot be edited in place and must be republished as a new artifact (an existing shared link carries over) **[official]** — [Claude help: artifacts in Cowork](https://support.claude.com/en/articles/14729249-use-artifacts-in-claude-cowork)
- ChatGPT: `update_textdoc` takes no document id and edits the most recent textdoc; "never use this function unless a textdoc has already been created" **[leaked]** — [dg gist](https://gist.github.com/dg/72bc9f585a068d2e9c4edc5ae4c6d9ee)
- ChatGPT version history: arrows in the top toolbar navigate and restore previous versions; a show-changes/diff view exists **[official, via search summary of help article]** — [OpenAI help: canvas](https://help.openai.com/en/articles/9930697-what-is-the-canvas-feature-in-chatgpt-and-how-do-i-use-it); [VentureBeat on tracked changes](https://venturebeat.com/ai/chatgpts-canvas-now-shows-tracked-changes)
- Vercel template: `Document(id, createdAt, title, content, kind, userId)` with primary key (`id`, `createdAt`); the client gets `currentVersionIndex`, `isCurrentVersion` and a `"diff"` mode **[official]** — [chatbot.ai-sdk.dev: artifacts](https://chatbot.ai-sdk.dev/docs/customization/artifacts)
- LibreChat and Open WebUI: artifacts live inside the chat's messages; LibreChat's version menu switches among artifacts produced in that conversation; Open WebUI's selector switches versions created by successive edits in that chat **[official]** — [LibreChat docs](https://www.librechat.ai/docs/features/artifacts); [Open WebUI docs](https://docs.openwebui.com/features/chat/code-execution)
- Manus: identity is the file path in the sandbox **[official]** — [Manus: Context Engineering](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus)

### Inferences

- Identity models seen: model-chosen slug per conversation (Claude 2024, LibreChat, LobeChat, bolt); implicit "most recent document" (ChatGPT); DB row id with timestamp versions (Vercel); file path (Manus, agents); server-assigned UUID with URL and version ids (Claude 2026). Only the last two survive outside the originating conversation.
- "Implicit most recent" identity makes multi-artifact conversations ambiguous; model-chosen slugs collide and drift; a server-assigned id returned from the create call, plus an explicit base-version on each update, avoids both and enables the stale-write check.

### Gaps

- Whether a ChatGPT canvas can be reopened and updated from a different conversation is not documented in sources found.
- Gemini, Le Chat: no identity/persistence details found beyond auto-save.

---

## 7. Data and capability access from inside an artifact

### Takeaway

Claude is the only product with a documented capability surface inside the artifact: a key-value/document store, calls to the model billed to the viewer, MCP connector calls made by the host on the page's behalf under the viewer's account, uploads and downloads, each declared at publish time and consented to at first use. Other systems offer a sandboxed iframe and nothing else.

### Cited Findings

- Model access, history: June 2025 `window.claude.complete(prompt)` (string in, string out, no attachments, no conversation); by July 31 2025 replaced by plain `fetch()` to `https://api.anthropic.com/v1/messages`, with `fetch` monkey-patched in the artifact to redirect to a claude.ai proxy (`/api/organizations/.../proxy/v1/messages`) so no key is in the page **[secondary, Simon Willison]** — [Simon Willison, Jul 31 2025](https://simonwillison.net/2025/Jul/31/updates-to-claude/); [Simon Willison, Jun 25 2025](https://simonwillison.net/2025/Jun/25/ai-powered-apps-with-claude/)
- Prompt text for that feature: endpoint `https://api.anthropic.com/v1/messages`, model string `claude-sonnet-4-20250514`, "You don't need to pass in an API key"; files read with `window.fs.readFile` (Uint8Array by default, string with an encoding option) **[leaked]** — [CL4R1T4S Sonnet 4.5](https://raw.githubusercontent.com/elder-plinius/CL4R1T4S/main/ANTHROPIC/Claude_Sonnet-4.5_Sep-29-2025.txt)
- Official: AI-powered artifacts need no API keys and have no cost to the creator; "Usage counts against each user's own plan limits"; some ask permission on first use; org owners can turn the capability off **[official]** — [Claude help: What are artifacts](https://support.claude.com/en/articles/9487310-what-are-artifacts-and-how-do-i-use-them)
- Browser storage, history: Sep 2025 prompt says "NEVER use localStorage, sessionStorage, or ANY browser storage APIs in artifacts" **[leaked]** — [CL4R1T4S Sonnet 4.5](https://raw.githubusercontent.com/elder-plinius/CL4R1T4S/main/ANTHROPIC/Claude_Sonnet-4.5_Sep-29-2025.txt). Mid-2026 prompt says browser storage works in published artifacts but is per-viewer and may be empty, should be wrapped in try/catch, and an Artifact capability that keeps state is preferred for shared or durable state **[leaked]** — [claude-sonnet-5.5.md](https://raw.githubusercontent.com/asgeirtj/system_prompts_leaks/refs/heads/main/Anthropic/claude-sonnet-5.5.md)
- `window.storage` (legacy chat artifacts): a persistent key-value store with personal and shared scopes; keys under 200 characters with no whitespace or slashes; values up to 5 MB **[secondary write-up of a leaked June 2026 prompt]** — [horiamc.com, Jun 19 2026](https://horiamc.com/blog/claude-fable-5-system-prompt-leaked). Search-result summaries of leaked copies describe four methods (get, set, delete, list) each with an optional `shared` flag; this was not verified against the text directly **[leaked, unverified by this research]** — [leaked prompt copy on GitHub](https://github.com/saynchowdhury/claude-fable-5-system-prompt/blob/main/system-prompt/full-system-prompt.md)
- Official storage limits: new artifacts 100 MB and 25,000 documents per artifact; uploaded files up to 20 MB each (2 MB SVG), 5,000 files, 1 GB total; personal storage keeps each person's entries separate, shared storage gives everyone the same data, and the builder decides which is which. Legacy artifacts: 20 MB, text only, works only after publishing, and "Unpublishing permanently deletes all stored data" **[official]** — [Claude help: What are artifacts](https://support.claude.com/en/articles/9487310-what-are-artifacts-and-how-do-i-use-them)
- MCP connectors: "An artifact can call MCP connectors each time someone views it"; calls use the viewing account's connectors; "The page never sees anyone's credentials; claude.ai makes the calls on the page's behalf"; each viewer approves before the first call; controls can invoke tools with side effects under the viewer's account; responses are cached in the viewer's browser; local MCP servers "can supply data while Claude builds the page, but the published page can't call them"; live sharing is the exception where calls run through the sharer's account **[official]** — [Claude Code docs: artifacts](https://code.claude.com/docs/en/artifacts.md)
- Capabilities are declared at publish: a publish that "declares runtime capabilities for the page, such as connector calls or file downloads" requires approval; page-initiated downloads (`data:`/`blob:` links) are blocked and must use the downloads capability **[official]** — [Claude Code docs: artifacts](https://code.claude.com/docs/en/artifacts.md)
- Isolation: each artifact loads from a sandboxed `*.claudeusercontent.com` origin under a strict CSP; "No backend ... It can't authenticate viewers itself" **[official]** — [Claude Code docs: artifacts](https://code.claude.com/docs/en/artifacts.md)
- Reported risk: shared storage could be used to craft artifacts that move data between users via `shared: true` **[secondary analysis; source not individually identified in the search summary]** — [explainx.ai analysis](https://explainx.ai/blog/claude-fable-5-system-prompt-leak-analysis-2026)
- Open WebUI: sandboxed `srcdoc` iframe; defaults Allow Scripts on, Allow Forms on, Allow Downloads on, Allow Same Origin off (with it on "script in a preview can reach your session"); `IFRAME_CSP` env var prepends a CSP meta tag that overrides any CSP in the generated HTML; no artifact JS API documented **[official]** — [Open WebUI docs](https://docs.openwebui.com/features/chat/code-execution)
- ChatGPT `webview`: "unprivileged iframe", no external resources on other domains **[leaked]** — [dg gist](https://gist.github.com/dg/72bc9f585a068d2e9c4edc5ae4c6d9ee)
- Gemini Canvas apps have associated data: "anyone with that public link can view and edit data associated with the app" **[official]** — [Google Gemini help: Canvas](https://support.google.com/gemini/answer/16047321?hl=en)

### Inferences

- The stable shape of in-artifact capabilities is a host-mediated bridge: the page asks the host (postMessage or patched `fetch`), the host holds credentials, applies the viewer's identity and consent, and performs the call. The page never holds a token. Anthropic went from a custom global (`window.claude.complete`) to imitating the real API via patched `fetch`, so code written against the public API works unchanged.
- The legacy rule that storage only works after publishing and is destroyed on unpublish was a recognised defect: the 2026 system removes both constraints.
- For a single-user self-hosted agent the viewer-identity and per-viewer consent machinery is mostly unnecessary, but the declare-capabilities-at-publish step and a separate sandbox origin remain the relevant safety boundaries.

### Gaps

- The exact 2026 JS API names for storage/database, uploads, connector calls and model calls inside artifacts are not in the public docs read (the docs describe capabilities, not signatures).
- The `mcp_servers` parameter for MCP calls in legacy artifacts was not present in the leaked copy read; not confirmed.
- No documented in-artifact capability surface was found for ChatGPT canvas, Gemini Canvas, LibreChat or LobeChat.

---

## 8. Sharing / publishing model

### Takeaway

All products start private and share by link. Claude's 2026 model is the most elaborate (private, named people with Viewer/Commenter/Editor roles, whole org, shared folders, public link, a public Explore gallery, comments routed to the agent); Gemini shares a public link whose app data is editable by anyone; open-source UIs have no artifact-level sharing.

### Cited Findings

- Claude: "Artifacts start private to you. Nothing is shared until you share it."; options are specific people, everyone in the organization, and "Anyone with the link" (public, usually no sign-in); viewers see each published version but cannot change it; editors can invite others; public sharing is off on Team/Enterprise until an Owner enables it; turning it off blocks existing public links without changing each artifact's audience **[official]** — [Claude help: Share artifacts](https://support.claude.com/en/articles/9547008-share-artifacts); [Claude Code docs: artifacts](https://code.claude.com/docs/en/artifacts.md)
- Public viewers get a degraded page: connector and Claude-backed parts do not work without sign-in or from outside the org, comments are hidden, and the page shows "Content is user-generated and unverified." **[official]** — [Claude Code docs: artifacts](https://code.claude.com/docs/en/artifacts.md)
- Conflict between sources: one help-page version says a connector-backed artifact "can't be shared to a public link on any plan", while the Claude Code docs say such a page can be shared publicly and simply renders without live sections for signed-out viewers **[official, conflicting]** — [Claude help: Share artifacts](https://support.claude.com/en/articles/9547008-share-artifacts); contradicted by [Claude Code docs: artifacts](https://code.claude.com/docs/en/artifacts.md)
- Remix: legacy published artifacts offer "Copy" to paste the code into a new chat and describe changes; "Your version is separate from the original"; new artifacts have "Duplicate" **[official]** — [Claude help: What are artifacts](https://support.claude.com/en/articles/9487310-what-are-artifacts-and-how-do-i-use-them); [Claude Code docs: artifacts](https://code.claude.com/docs/en/artifacts.md)
- Explore (beta): a public collection browsable signed in or out **[official]** — [Claude help: What are artifacts](https://support.claude.com/en/articles/9487310-what-are-artifacts-and-how-do-i-use-them)
- Deep links: each view of a page can be linked with an anchor such as `#overview` **[official]** — [Claude Code docs: artifacts](https://code.claude.com/docs/en/artifacts.md)
- Live update for viewers: "Everyone with the page open sees each update live" **[official]** — [Claude Code docs: artifacts](https://code.claude.com/docs/en/artifacts.md)
- Agent-side guard: Claude Code asks at least once per conversation before changing a publicly shared artifact and before each reply to a comment on it **[official]** — [Claude Code docs: artifacts](https://code.claude.com/docs/en/artifacts.md)
- External invites exist as a separate flow **[official, title only]** — [Claude help: invite people outside your organization](https://support.claude.com/en/articles/16989529-invite-people-outside-your-organization-to-an-artifact)
- Gemini: Share creates a public link; work/school accounts cannot create public links **[official]** — [Google Gemini help: Canvas](https://support.google.com/gemini/answer/16047321?hl=en)
- Copilot Pages: sharing is by Microsoft 365 link or by embedding the live component in other M365 apps **[official]** — [Microsoft: How Copilot Pages works](https://support.microsoft.com/topic/how-microsoft-365-copilot-pages-works-d155bd99-c3cc-4ef8-8da4-c0a92bfce29b)
- LibreChat: Copy, Download (named after the title) and "Open in new window"; no artifact publishing **[official]** — [LibreChat docs: artifacts](https://www.librechat.ai/docs/features/artifacts)

### Inferences

- Publishing is where risk concentrates, and Anthropic's guards are all on that boundary: private by default, capabilities declared at publish, extra confirmation before mutating something already public, an "unverified" banner, and capability-stripped rendering for anonymous viewers.
- For a personal agent the minimum useful sharing model is: private by default, a stable URL per artifact, an optional unguessable public link that serves a static capability-free snapshot, and revocation that does not destroy data (the legacy Claude unpublish-deletes-storage behaviour is the anti-pattern).

### Gaps

- ChatGPT canvas sharing and export details could not be read from the official help article (404); not covered.
- No source found on abuse/phishing incident rates for public artifacts on any platform.
