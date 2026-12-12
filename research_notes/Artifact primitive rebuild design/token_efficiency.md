# Token efficiency in how LLM agents create, edit, read and remember long-form artifacts (as of December 2026)

Reading guide: each finding is tagged **[measured]** (a benchmark or documented number), **[vendor claim]** (a number from the party selling the thing, not independently checked), **[guidance]** (qualitative advice from a primary source) or **[secondhand]** (I saw it only through a search summary or an aggregator, not the original page). Dates are given because several headline results are from 2023-2024 models and may not hold for current frontier models.

## 1. Edit formats: which is most accurate and cheapest per model?

### Takeaway

No single edit format wins across models: the best format is the one the model was trained on, and for current frontier models exact search/replace (str_replace) is at or near the top with 92-100% well-formed edits, while patch-style formats fail badly on models not trained for them (up to ~50% patch failures). Hash- or line-anchored edits are the only 2026 result showing both higher success and about 20-60% fewer output tokens, and whole-file rewrite is only defensible for small files (Cursor's own evidence covers files under 400 lines).

### Cited Findings

**Aider (the origin of most edit-format lore)**

- [measured, old: GPT-4 Turbo, late 2023] On an 89-task Python refactoring benchmark, GPT-4 Turbo scored 20% with search/replace blocks and 61% with unified diffs; lazy "... rest of code ..." comments fell from 12 tasks to 4 (the "3x less lazy" result). June GPT-4 went 26% to 59%. — [Aider: Unified diffs make GPT-4 Turbo 3X less lazy](https://aider.chat/docs/unified-diffs.html)
- [measured, old] Disabling flexible (fuzzy) patch application raised editing errors 9x; dropping the "write whole blocks, not surgical lines" prompting raised errors 30-50%. — [Aider unified diffs](https://aider.chat/docs/unified-diffs.html)
- [guidance] Aider's four design rules for an edit format: familiar (seen in training), simple (no escaping, no line numbers), high level (replace whole blocks), flexible (apply leniently). — [Aider unified diffs](https://aider.chat/docs/unified-diffs.html)
- [guidance] Failure modes Aider catalogued for diffs: elided unchanged code, missing leading `+`, stripped shared indentation, jumping to another part of the file without a new hunk. — [Aider unified diffs](https://aider.chat/docs/unified-diffs.html)
- [guidance] Aider's formats: `whole` ("slow and costly" because the entire file is returned even for small edits), `diff` (search/replace blocks; "efficient ... only needs to return parts of the file which have changes"), `diff-fenced` (Gemini family), `udiff` (mainly GPT-4 Turbo, to reduce lazy coding), and architect mode with `editor-diff` / `editor-whole`. — [Aider edit formats](https://aider.chat/docs/more/edit-formats.html)
- [measured, 2025] Aider polyglot leaderboard (225 Exercism exercises, last updated 20 Nov 2025): nearly every top model uses `diff` (search/replace) or `diff-fenced`. "Well-formed edit" rates: gpt-5 high 91.6% (88.0% correct), gpt-5 medium 88.4%, gpt-5 low 86.7%, o3-pro 97.8%, Gemini 2.5 Pro 99.6-100%, grok-4 97.3%, Claude Opus 4 (32k thinking) 97.3%, DeepSeek V3.2 97.3-98.2%, gpt-oss-120b 79.1%. o3 + gpt-4.1 in architect mode reached 100% well-formed. — [Aider LLM leaderboards](https://aider.chat/docs/leaderboards/)

**2026 harness comparison (hashline)**

- [measured, Feb 2026, single author, ~$300 of runs] Can Bölük benchmarked 16 models x 3 edit tools (apply_patch-style "patch", str_replace-style "replace", and "hashline") on 180 React-codebase mutation tasks, 3 runs each. Hashline beat patch on 14 of 16 models. — [The Harness Problem](https://stencil.so/blog/the-harness-problem)
- [measured] How hashline works: every line returned by read/grep is tagged with a 2-3 character content hash; edits reference tags (for example "replace line 2:f1") instead of reproducing old text; a stale hash rejects the edit before anything is corrupted. — [The Harness Problem](https://stencil.so/blog/the-harness-problem)
- [measured] Gains over patch in points (and output-token change): Grok Code Fast 1 +64.6 (6.7% to 68.3%, -49% tokens), MiniMax M2.1 +41.7 (-42%), GLM-4.7 +23.3 (-32%), Grok 4 Fast +17.4 (-61%), Claude Sonnet 4.5 +14.4 (-24%), Claude Haiku 4.5 +13 (-22%), Gemini 3 Flash +8 (-21%), GPT-5.2 Codex +4.6 (+26% tokens), DeepSeek V3.2 -5 (+20%). — [The Harness Problem](https://stencil.so/blog/the-harness-problem)
- [measured] Gains of hashline over str_replace were much smaller: between -8.3 and +11.3 points (Sonnet 4.5 +3.3, Haiku 4.5 +11.3, Gemini 3 Flash +11.3, GPT-5.2 Codex -0.4). The fetched table's column headers were garbled, so the "vs replace" reading is my best interpretation. — [The Harness Problem](https://stencil.so/blog/the-harness-problem)
- [measured] apply_patch failure rates on models not trained for it: Grok 4 50.7%, GLM-4.7 46.2%. — [The Harness Problem](https://stencil.so/blog/the-harness-problem)

**Academic**

- [measured, Oct 2025, NeurIPS 2025 workshop] Diff-XYZ (JetBrains Research, 1,000 real commits, formats: udiff, udiff with relaxed headers, udiff with explicit ADD/DEL/CON markers, search-replace). For strong models search-replace is best: GPT-4.1 exact match 0.96 apply / 0.93 anti-apply / 0.95 diff generation. GPT-4.1-mini scored 0.01 on diff generation with the explicit-marker udiff versus 0.92 with search-replace. Conclusions changed between v1 and v2 of the preprint (v1 favoured udiff for apply tasks), so cite the version. — [Diff-XYZ, arXiv 2510.12487](https://arxiv.org/abs/2510.12487v2) [secondhand: read via search summary]
- [secondhand] EDIT-Bench: only one model exceeds 60% pass@1 on realistic instructed edits. — cited in [The Harness Problem](https://stencil.so/blog/the-harness-problem)

**Anthropic text editor tool (exact str_replace)**

- [measured/doc] Commands: `view` (optional `view_range` of 1-indexed start/end lines, -1 for end of file), `str_replace`, `create`, `insert` (`insert_line`, 0 for start of file). `undo_edit` was removed in the Claude 4 version (`text_editor_20250429`). `max_characters` truncation for `view` exists from `text_editor_20250728`. — [Text editor tool docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/text-editor-tool)
- [measured/doc] Definition cost: 974 input tokens on Claude 4.7 and later, 745 on 4.6 and earlier. — [Text editor tool docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/text-editor-tool)
- [guidance] The two documented failure modes and their recommended error strings: "Found 3 matches for replacement text. Please provide more context to make a unique match." and "No match found for replacement. Please check your text and try again." The docs require exactly-one-match semantics. — [Text editor tool docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/text-editor-tool)

**OpenAI apply_patch (V4A)**

- [doc] The apply_patch tool emits `create_file`, `update_file` and `delete_file` operations whose `diff` is in V4A format; the harness must parse and apply V4A itself, and reports failures back as a status string. — [OpenAI apply_patch guide](https://developers.openai.com/api/docs/guides/tools-apply-patch)
- [doc] OpenRouter streams apply_patch results incrementally only for OpenAI models; other models return the patch as one output. — [OpenRouter apply_patch](https://openrouter.ai/docs/guides/features/server-tools/apply-patch)

**Fast-apply models (a second, small model merges a sketch into the file)**

- [vendor claim, May 2024] Cursor trained a Llama-3-70b fine-tune to rewrite the whole file at ~1,000 tokens/s (~3,500 chars/s) using "speculative edits", ~13x faster than vanilla Llama-3-70b and ~9x faster than their earlier GPT-4 deployment. Their stated reasons for full rewrite over diffs: diffs "force the model to think in fewer tokens", diffs are out of distribution, and models are "notoriously bad at counting line numbers". Evaluated on ~450 edits of files under 400 lines, graded by Claude 3 Opus (they admit this favours Claude outputs). — [Cursor: instant apply](https://cursor.com/blog/instant-apply)
- [vendor claim] Morph reports its apply model at 10,500+ tokens/s (earlier posts say 2,500 and 4,500) and 98-100% merge success versus search/replace at 95% (Claude Sonnet 4), 96% (Sonnet 4.5), 88.5% (DeepSeek Chat), 84.6% (Grok Code Fast 1) and 100% (GPT-5); about 2 tool calls per edit versus 2.5-7.4. Grading is an LLM judge against an expected diff, not tests. — [Morph fast apply benchmarks](https://www.morphllm.com/benchmarks/fast-apply) [secondhand: read via search summary]
- [vendor claim, unverified] Morph says Cursor has since removed its native apply model. — [Morph blog](https://morphllm.com/blog/cursor-composer-and-apply) [secondhand]

### Inferences

- For a Claude-first personal agent, exact str_replace is the low-risk default: Claude models are trained on it, it needs no line numbers, and independent data puts frontier search/replace well-formedness at 92-100%. The measured upside of hashline over str_replace for Claude Sonnet/Haiku 4.5 was +3 to +11 points with ~22-24% fewer output tokens, which is real but comes with a custom format the model has never seen in training.
- apply_patch/V4A should only be offered to OpenAI models; other models failed it about half the time in the one independent test.
- The Aider "udiff is 3x less lazy" result is specific to GPT-4 Turbo (2023). Later evidence (Aider's own leaderboard defaults, Diff-XYZ v2) points the other way for strong models. Treat it as historical.
- Whole-file rewrite has an output cost proportional to file size on every edit. For a 10k-token artifact a one-line change costs ~10k output tokens by rewrite versus on the order of 100-300 by str_replace, so rewrite should be reserved for creation and for changes touching most of the file.
- A fast-apply model adds a second provider and a second failure surface. Its main benefit is speed on full rewrites; at personal-agent volumes the saving is unlikely to justify the dependency.
- The two str_replace failure modes (no match, multiple matches) are cheap to handle well: return the match count and, on no match, the nearest candidate lines, so the retry does not need a full re-read.

### Gaps

- No independent 2026 benchmark of edit formats on HTML or prose documents; every benchmark found is on source code.
- No published failure-rate numbers from OpenAI for apply_patch on GPT-5.x, and no direct freeform-versus-JSON tool comparison from OpenAI was found.
- Could not find edit-format benchmarks on the current Claude 5.x generation; the newest Claude data points are Sonnet/Haiku 4.5 (hashline post) and Opus 4 (Aider).
- Relace was not researched (no source fetched).
- OpenAI Predicted Outputs page redirected and was not re-fetched; no cited facts on it are included.

## 2. Tool-argument cost: content in a JSON tool argument versus writing through code, shell or a script

### Takeaway

There is measured evidence that wrapping code in JSON tool arguments lowered quality on 2024 models, but no current measurement of escaping overhead for large HTML; the solid current facts are operational: tool input is buffered and unstreamed unless fine-grained streaming is enabled, a response cut at `max_tokens` truncates the argument mid-string, and unvalidated streaming can deliver invalid JSON.

### Cited Findings

- [measured, old: Aug 2024] Aider ran 133 Exercism Python exercises, 5 runs each, comparing whole-file output in markdown fences versus as a JSON tool-call argument. Claude 3.5 Sonnet and DeepSeek Coder scored significantly lower with JSON; gpt-4o-2024-05-13 dropped only 0.4 points; OpenAI strict mode did not help. Sonnet made no syntax errors in either mode yet still scored lower with JSON, which the author reads as JSON wrapping hurting reasoning, not only escaping. Exact per-model numbers are only in figures. — [Aider: LLMs are bad at returning code in JSON](https://aider.chat/2024/08/14/code-in-json.html)
- [doc] Without fine-grained streaming the API "buffers and validates each parameter value before streaming it back, so nothing prints for a large parameter until Claude has finished generating it". — [Fine-grained tool streaming](https://platform.claude.com/docs/en/agents-and-tools/tool-use/fine-grained-tool-streaming)
- [doc] Fine-grained streaming is enabled per tool with `eager_input_streaming: true` (the older `fine-grained-tool-streaming-2025-05-14` beta header still works), is available on every model, and carries the warning that "you might receive partial or invalid JSON" and that a `max_tokens` stop "can also cut a parameter off midway". — [Fine-grained tool streaming](https://platform.claude.com/docs/en/agents-and-tools/tool-use/fine-grained-tool-streaming)
- [guidance] On unparseable input, return a tool result with `is_error: true` whose content wraps the raw string as `{"INVALID_JSON": "..."}`. — [Fine-grained tool streaming](https://platform.claude.com/docs/en/agents-and-tools/tool-use/fine-grained-tool-streaming)
- [secondhand] Harnesses ship JSON-repair passes for tool arguments (trailing commas, invalid backslash escapes, unescaped source in `old_string`/`new_string`), which is indirect evidence the failure is common enough to engineer around. — [atomcode-core json_repair.rs](https://docs.rs/crate/atomcode-core/latest/source/src/turn/json_repair.rs)
- [vendor claim, Sept 2025] Cloudflare argues models are better at writing code than at emitting tool calls because tool-call tokens are "things LLMs have never seen in the wild"; no numbers are given. — [Cloudflare: Code Mode](https://blog.cloudflare.com/code-mode/)
- [measured/doc] The bash tool definition costs 325 input tokens on Claude 4.7 and later (244 earlier), versus 974 for the text editor tool. — [Anthropic pricing: specific tool pricing](https://platform.claude.com/docs/en/about-claude/pricing)
- [doc] Claude 4.7 and later use a tokenizer that produces about 30% more tokens for the same text, so byte-to-token estimates from older models understate cost. — [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing)

### Inferences

- The output-token cost of an artifact body is roughly the same whether it travels as a `content` tool argument, a heredoc in a shell command, or a `create` call; all three make the model emit every character. Escaping adds some overhead in JSON (each newline and double quote in HTML must be escaped), but I found no measurement of its size in tokens.
- The real savings come from not emitting the body at all (section 6), not from changing the envelope.
- If the body is a tool argument, enable `eager_input_streaming` on that tool, set `max_tokens` generously, and treat a `max_tokens` stop as a truncated write that must not be committed. A cut-off argument is the most likely silent-corruption path for a large artifact.
- The 2024 "code in JSON is worse" result predates models trained heavily on str_replace/write tools; current frontier models write files through JSON arguments all day in coding harnesses. Treat it as a caution for weaker or open models, not as a rule for Claude 5.x.

### Gaps

- No measured JSON-escaping token overhead for HTML, and no published failure rate for large (20-50 KB) HTML bodies in tool arguments on current models.
- No current replication of the Aider code-in-JSON test on 2025-2026 models was found.

## 3. History cost: keeping artifact bodies from bloating context

### Takeaway

Input tokens, not output, dominate agent cost, and tool results are most of the re-sent history; prompt caching cuts the price of re-sent bodies by 10x to 40x but does not free context space, so the durable fix is to keep bodies out of the transcript (terse results, restorable references) and let clearing or compaction remove what does get in.

### Cited Findings

**How big the problem is**

- [measured, Apr 2026, revised Dec 2026] A study of trajectories from eight frontier LLMs: input tokens account for most consumption in agentic coding; the most expensive run of a task uses about 2x the cheapest; similarly accurate models differ up to 3x in tokens; the harness can change consumption several-fold; more tokens does not mean more accuracy. — [How Do AI Agents Spend Your Money?, arXiv 2604.22750](https://arxiv.org/abs/2604.22750)
- [vendor measurement] Manus reports an average input-to-output token ratio of about 100:1 and about 50 tool calls per task. — [Manus: Context Engineering for AI Agents](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus)
- [secondhand, single author, 32 sessions] In one developer's Claude Code logs most input was re-read history and 88.8% of that history was tool return values. — [DEV Community post](https://dev.to/ploofnexa/i-measured-where-claude-code-actually-spends-tokens-968-is-re-reading-history-my-typing-was-16gm)

**Prompt caching (Anthropic, current docs)**

- [doc] Cache writes cost 1.25x base input for the 5-minute TTL and 2x for the 1-hour TTL. Cache reads cost 0.1x on most models, 0.05x on Opus 5.5 and Sonnet 5.5, and 0.025x on Fable/Mythos 5.1 and 5.2. — [Prompt caching docs](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- [doc] Default TTL is 5 minutes, refreshed free on each hit and measured from request start; 1 hour is opt-in via `"ttl": "1h"`. Break-even is one read for 5-minute writes and two reads for 1-hour writes. — [Prompt caching docs](https://platform.claude.com/docs/en/build-with-claude/prompt-caching); [Pricing](https://platform.claude.com/docs/en/about-claude/pricing)
- [doc] Up to 4 explicit breakpoints; automatic caching (one top-level `cache_control`) takes one slot and moves the breakpoint forward as the conversation grows; each breakpoint looks back at most 20 blocks. — [Prompt caching docs](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- [doc] Prefix order is tools, then system, then messages. Changing tool definitions invalidates everything; changing `tool_choice` or adding/removing images invalidates the messages cache; thinking-parameter changes invalidate messages. — [Prompt caching docs](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- [doc] Minimum cacheable prefix: 512 tokens on the 5.x generation, 1,024 on Sonnet 4.6/Opus 4.8/Sonnet 5, 2,048 on Opus 4.7, 4,096 on Opus 4.5/4.6 and Haiku 4.5. — [Prompt caching docs](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- [doc] Current prices per MTok (input / 5m write / cache read / output): Fable 5.2 $8 / $10 / $0.20 / $40; Opus 5.5 $4 / $5 / $0.20 / $20; Sonnet 5.5 $2 / $2.50 / $0.10 / $10; Haiku 5.5 (prompts up to 100k) $0.10 / $0.125 / $0.01 / $0.50, rising 5x for prompts over 100k tokens. — [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing)
- [vendor guidance] Manus calls KV-cache hit rate "the single most important metric for a production-stage AI agent" and lists cache killers: a timestamp at the start of the system prompt, editing earlier turns, non-deterministic JSON key order, and adding or removing tools mid-run (they mask tools instead). — [Manus context engineering](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus)

**Context editing, memory tool, compaction (Anthropic)**

- [doc] `clear_tool_uses_20250919` clears the oldest tool results once the prompt exceeds a trigger (default 100,000 input tokens), keeps the most recent 3 tool uses by default, and replaces cleared results with placeholder text. `clear_tool_inputs: true` also clears the call arguments (default false, so a large `content` argument stays). `exclude_tools` protects named tools; `clear_at_least` sets a minimum to clear. — [Context editing docs](https://platform.claude.com/docs/en/build-with-claude/context-editing)
- [doc] Clearing invalidates the cached prefix and incurs a new cache write; the docs advise using `clear_at_least` so each clear is worth the invalidation. — [Context editing docs](https://platform.claude.com/docs/en/build-with-claude/context-editing)
- [doc] Server-side compaction (`compact_20260112`) summarises and replaces the whole history, default threshold 100,000 tokens; the client-side SDK `compaction_control` is deprecated. With the memory tool (`memory_20250818`) Claude is warned before clearing so it can save important results to files. — [Context editing docs](https://platform.claude.com/docs/en/build-with-claude/context-editing)
- [vendor measurement, Sept 2025] On an internal agentic-search eval, memory tool plus context editing improved performance 39% over baseline and context editing alone 29%; in a 100-turn web-search eval context editing cut token consumption 84% and let runs finish that otherwise exhausted context. — [Anthropic: Managing context on the Claude Developer Platform](https://claude.com/blog/context-management)
- [guidance] "One of the safest lightest touch forms of compaction is tool result clearing." Claude Code's compaction keeps the summary plus the five most recently accessed files. Sub-agents may spend tens of thousands of tokens and return 1,000-2,000-token summaries. — [Anthropic: Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)

**Restorable references and terse results**

- [vendor guidance] Manus treats the file system as unlimited external memory and compresses context only restorably: a web page's content can be dropped if its URL stays, a document's if its sandbox path stays. — [Manus context engineering](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus)
- [guidance] Keep "lightweight identifiers" (file paths, stored queries, links) in context and load content just in time. — [Anthropic: Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- [measured example] A concise tool response of 72 tokens versus a detailed one of 206 tokens for the same call, about one third; Claude Code caps tool responses at 25,000 tokens by default. — [Anthropic: Writing effective tools for agents](https://www.anthropic.com/engineering/writing-tools-for-agents)

### Inferences

- Worked example (my arithmetic from the cited prices): a 10,000-token artifact body left in history for 20 further turns on Opus 5.5 costs 10k x 20 x $4/MTok = $0.80 uncached, or about $0.05 for one cache write plus 10k x 20 x $0.20/MTok = $0.04 in cache reads. Emitting those 10k tokens once costs $0.20. So with caching working, history rent is small next to the emission cost; without it, history rent is four times the emission cost. On Fable 5.2 the figures are $1.60 uncached versus about $0.14 cached, against $0.40 to emit.
- Caching fixes price, not capacity or attention: the body still occupies the window and still counts toward the 100k clearing/compaction triggers (and toward Haiku 5.5's 5x price step at 100k). Keeping bodies out is still worth doing.
- An artifact body enters history in three places: the create/rewrite call argument, any read result, and any tool result that echoes the body back. The echo is pure waste; a result of id, version, byte and line counts is enough. Read results are the next cheapest to remove (they are restorable by id). The call argument is the hardest: default context editing leaves tool inputs in place unless `clear_tool_inputs` is set.
- A self-hosted harness can do restorable replacement itself, deterministically and at a fixed point (for example when the body is more than N turns old), by swapping the body for "artifact X v3, 412 lines, read to view". Doing it at a stable boundary rather than every turn limits cache invalidation to one rewrite of the suffix.
- The 5-minute default TTL matters for a personal agent: a user who replies after six minutes pays a full cache write on the whole history. The 1-hour TTL costs 2x on write but pays back after two reads, which suits human-paced chat.
- Edits must be append-only in the transcript to stay cache-friendly: never mutate an earlier turn to "update" the artifact body in place.

### Gaps

- The 84% and 29%/39% figures are Anthropic's own, on search workloads, not on document or artifact editing.
- No public measurement isolates how much of a typical session's tokens are artifact bodies specifically.
- OpenAI and Gemini caching rules were not researched; numbers above are Anthropic-only.

## 4. Tool-surface cost: 5 artifact tools versus 1-2 versus files only

### Takeaway

A handful of tools is cheap in tokens (a few hundred to about a thousand tokens each) and the documented accuracy problems start at tens of tools and tens of thousands of definition tokens, so the choice between five artifact tools and two is mainly about selection ambiguity and overlap with file tools, not token count; the large claimed savings from code execution and tool search apply to large tool catalogues and bulky intermediate data.

### Cited Findings

- [measured/doc] Per-request tool-use system prompt overhead: 286 tokens on Opus 5.5 / Sonnet 5.5 / Haiku 5.5 (was 496-675 on 4.5-4.7 models). Anthropic's text editor tool adds 974 tokens and bash 325 on 4.7 and later. — [Anthropic pricing: tool use](https://platform.claude.com/docs/en/about-claude/pricing)
- [vendor measurement] Real MCP servers: GitHub 35 tools ~26K tokens (~740 per tool), Slack 11 tools ~21K (~1,900 per tool), Sentry 5 tools ~3K (~600 per tool), Grafana 5 tools ~3K, Splunk 2 tools ~2K; five servers total 58 tools ~55K tokens; Anthropic has seen 134K tokens of definitions before optimisation. — [Anthropic: Advanced tool use](https://www.anthropic.com/engineering/advanced-tool-use)
- [vendor measurement] Tool Search Tool: ~85% reduction in definition tokens (about 8.7K versus ~77K), with accuracy on MCP evals rising from 49% to 74% on Opus 4 and 79.5% to 88.1% on Opus 4.5. Recommended when definitions exceed 10K tokens or there are 10+ tools; "less useful" with fewer than 10 tools or when all tools are used every session. — [Anthropic: Advanced tool use](https://www.anthropic.com/engineering/advanced-tool-use)
- [vendor measurement] Programmatic tool calling: average tokens 43,588 to 27,297 (37% reduction) on complex research tasks; internal knowledge retrieval 25.6% to 28.5%; GIA benchmark 46.5% to 51.2%; example of 200KB raw data reduced to 1KB reaching the model. Less useful for simple single-tool calls. — [Anthropic: Advanced tool use](https://www.anthropic.com/engineering/advanced-tool-use)
- [vendor measurement] Tool use examples raised accuracy on complex parameter handling from 72% to 90%. — [Anthropic: Advanced tool use](https://www.anthropic.com/engineering/advanced-tool-use)
- [vendor claim, illustrative] Code execution with MCP: one workflow went "from 150,000 tokens to 2,000 tokens—a time and cost saving of 98.7%"; copying a meeting transcript from one tool to another passes it through context twice, about 50,000 extra tokens for a 2-hour meeting. Caveat stated by Anthropic: needs a sandbox, which "add[s] operational overhead". — [Anthropic: Code execution with MCP](https://www.anthropic.com/engineering/code-execution-with-mcp)
- [vendor claim, no numbers] Cloudflare: agents "handle many more tools, and more complex tools, when those tools are presented as a TypeScript API"; with direct tool calls every intermediate result "must feed into the LLM's neural network, just to be copied over" to the next call. — [Cloudflare: Code Mode](https://blog.cloudflare.com/code-mode/)
- [guidance] Consolidate: prefer one `schedule_event` over `list_users` + `list_events` + `create_event`; prefer `search_logs` over `read_logs`; offer a `response_format` of concise or detailed; paginate, filter and truncate by default; make errors actionable; small description changes have large effects. — [Anthropic: Writing effective tools for agents](https://www.anthropic.com/engineering/writing-tools-for-agents)
- [guidance] "Curat[e] a minimal viable set of tools"; if a human engineer cannot say which tool applies, the agent cannot either. — [Anthropic: Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- [vendor guidance] Manus: do not add or remove tools mid-run (breaks cache and confuses the model); use consistent name prefixes such as `browser_` and `shell_`. — [Manus context engineering](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus)

### Inferences

- At roughly 500-1,000 tokens per well-described tool, five artifact tools cost about 2.5K-5K tokens per request, and at cache-read prices that is a fraction of a cent per turn. Token cost alone does not justify collapsing them. Tool definitions sit at the front of the cache prefix, so they are cached as long as the set never changes.
- The stronger argument for fewer tools is ambiguity. This session's own tool list shows the bot exposing `create_artifact`, `edit_artifact`, `rewrite_artifact`, `read_artifact`, `list_artifacts` alongside `write_file`, `edit_file`, `read_file` (observed in the session's tool list, not a web source). That is two parallel create/edit/read surfaces, which is the overlap Anthropic's guidance warns about. `create` and `rewrite` are the same operation with different preconditions and are natural candidates to merge.
- "Files only" (an artifact is a file in a known directory, edited with the existing file tools, published by a single small call or by convention) is the minimum surface and reuses the edit format the model is best at. Its cost is that artifact-specific behaviour (versioning, terse results, references instead of bodies) must hang off the file tools or a publish step.
- Tool search and code mode are solutions for catalogues of dozens of tools and for bulky intermediate data. The part that transfers to artifacts is narrower: let code running in the sandbox produce or transform the body so it never passes through the model (section 6).

### Gaps

- No controlled study found on accuracy with 2 versus 5 closely related tools; the published accuracy numbers concern 50+ tool catalogues.
- Per-tool token costs above are derived from MCP server totals, which vary 3x by how verbose the schemas are.

## 5. Reading: partial reads versus full reads

### Takeaway

Primary guidance consistently favours partial, targeted reads (line ranges, search with surrounding context, head/tail, truncation caps), and the limited quantitative evidence suggests reading is the largest share of agent input tokens, but the over-reading numbers come from small or secondhand samples.

### Cited Findings

- [doc] The text editor `view` command takes `view_range` and returns line-numbered content; line numbers are "essential" for `view_range` and `insert_line`; `max_characters` caps a view. — [Text editor tool docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/text-editor-tool)
- [guidance] Replace `read_logs` with `search_logs` returning "only relevant lines plus surrounding context"; implement pagination, range selection, filtering and truncation with sensible defaults; Claude Code caps tool responses at 25,000 tokens. — [Anthropic: Writing effective tools for agents](https://www.anthropic.com/engineering/writing-tools-for-agents)
- [guidance] Claude Code analyses large data with `head` and `tail` rather than loading whole files; metadata (paths, names, timestamps) helps the agent decide what to load. — [Anthropic: Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- [measured] In the hashline benchmark, reads and greps return per-line anchors, so a partial read is enough to edit safely; stale anchors are rejected. — [The Harness Problem](https://stencil.so/blog/the-harness-problem)
- [vendor claim] "The agent sees five rows instead of 10,000" when filtering in code before returning. — [Anthropic: Code execution with MCP](https://www.anthropic.com/engineering/code-execution-with-mcp)
- [doc] Rough sizes: a 10 kB web page is ~2,500 tokens, a 100 kB documentation page ~25,000 tokens. — [Anthropic pricing: web fetch](https://platform.claude.com/docs/en/about-claude/pricing)
- [secondhand] A Red Hat analysis of 219 Claude Code sessions is reported as finding the median request spends about 75% of tokens on reading context. I did not see the original. — [DEV Community summary](https://dev.to/gentic_news/claude-code-turns-are-75-reading-219-sessions-show-40e8)
- [secondhand, vendor] Sonar: 27 tasks, ~540 Claude Code runs on Sonnet 4.6; better codebase context cut input tokens ~7% and returns to already-edited files 34%. — [Sonar: token optimization](https://www.sonarsource.com/resources/library/token-optimization/)
- [secondhand, single author] One glob consumed ~180,000 tokens of which ~50,000 were relevant (42 runs, Sonnet 4.6). — [DEV Community post](https://dev.to/nicolalessi/i-tracked-every-token-my-ai-coding-agent-consumed-for-a-week-70-was-waste-465)

### Inferences

- An artifact read tool should default to cheap views: metadata plus an outline (headings or top-level element list with line ranges), with body access by line range or search. A full read should be an explicit choice with a size cap, since a 50 KB HTML artifact is on the order of 12,000-16,000 tokens on current tokenizers (my estimate from the ~4 bytes/token doc figure plus the 30% tokenizer note).
- str_replace does not require reading the whole file, only the region being changed, so "search, read 30 lines, replace" is the token-minimal edit loop. A failed match that returns nearby candidate lines avoids the common fallback of re-reading everything.
- After a successful edit the harness knows the new content; returning a few lines of context around the change (not the whole file) lets the model verify without a read.

### Gaps

- No rigorous public study quantifying over-reading on documents or HTML; the numbers are from coding sessions, small samples or reports I could not trace to the original.
- No evidence found comparing outline-first reading against full reads on task success.

## 6. Generation patterns that avoid emitting bulk tokens

### Takeaway

The only ways to cut output tokens by an order of magnitude are to not have the model write the body: run a script that renders it from data, fill a prebuilt template or component catalogue with a small JSON spec, or copy/compose existing content by reference; the mechanisms are well documented but token savings for the declarative-UI family are argued, not measured.

### Cited Findings

- [vendor claim, illustrative] Processing in an execution environment kept a workflow at 2,000 tokens instead of 150,000 (98.7%); intermediate results "stay in the execution environment by default". — [Anthropic: Code execution with MCP](https://www.anthropic.com/engineering/code-execution-with-mcp)
- [vendor measurement] Programmatic tool calling: 37% fewer tokens on average (43,588 to 27,297); 200KB of raw data reduced to 1KB of results. — [Anthropic: Advanced tool use](https://www.anthropic.com/engineering/advanced-tool-use)
- [vendor claim] Passing a document between two tools by direct tool calls sends it through the model twice (~50,000 extra tokens for a 2-hour transcript); in code it is passed by variable. — [Anthropic: Code execution with MCP](https://www.anthropic.com/engineering/code-execution-with-mcp)
- [spec] MCP Apps (SEP-1865): a server supplies prebuilt HTML through `ui://` resources rendered in a sandboxed iframe; proposed 21 Nov 2025, shipped as the first official MCP extension 26 Jan 2026. The model supplies tool-call data, not the markup. — [SEP-1865](https://modelcontextprotocol.io/seps/1865-mcp-apps-interactive-user-interfaces-for-mcp); [MCP blog](https://blog.modelcontextprotocol.io/posts/2025-11-21-mcp-apps/)
- [spec] A2UI: the agent emits declarative JSON choosing components from a client-side catalogue; the client validates and maps it to native widgets, with no code execution. Google also documents serving A2UI over MCP. — [A2UI ecosystem comparison](https://a2ui.org/introduction/agent-ui-ecosystem/); [Google Developers Blog](https://developers.googleblog.com/en/a2ui-and-mcp-apps/)
- [secondhand] Vercel json-render: developers define a catalogue of components and actions with Zod schemas; the model emits a JSON spec constrained to it; it has a streaming parser and AI SDK transform, and is pre-1.0 (v0.14.0 reported). — [vercel-labs/json-render](https://github.com/vercel-labs/json-render); [InfoQ](https://www.infoq.com/news/2026/03/vercel-json-render)
- [vendor claim] Cursor's speculative edits and fast-apply models address the same problem from the other side: when most of the output is a copy of existing text, a specialised decoder can produce it at 1,000-10,000 tokens/s rather than the main model's rate. — [Cursor: instant apply](https://cursor.com/blog/instant-apply); [Morph benchmarks](https://www.morphllm.com/benchmarks/fast-apply)

### Inferences

- Ranking by output tokens for a data-heavy artifact (a report or dashboard over many rows): a script that reads the data and writes the file costs the script's length (hundreds to low thousands of tokens) regardless of output size; template plus JSON data costs the data's size; freeform HTML costs the full rendered size. For a 50 KB report built from tabular data, the script route is plausibly 10-50x fewer output tokens. This is arithmetic from the mechanisms, not a published benchmark.
- For prose-heavy artifacts (an essay, a design doc) none of these help: the words are the content and the model must emit them once. The saving there is in never emitting them twice (edit by replacement, no echoes, no full rewrites).
- Server-side copy/fork ("new artifact from artifact X", "insert attachment Y at this point") is a zero-output-token operation that a tool can offer with a few arguments. It also avoids the double pass through context that Anthropic flags.
- Declarative catalogues trade expressiveness for tokens and safety. For a personal agent whose artifacts are mostly free-form pages, a catalogue is a second rendering system to maintain; a small set of reusable HTML/CSS templates the model can reference gives most of the saving with far less machinery.
- A sandbox with a shell already gives "script writes the artifact" for free if artifacts are files; it is an argument for a file-backed artifact store.

### Gaps

- No published token or latency comparison of A2UI / json-render JSON versus equivalent generated HTML; the saving is asserted by secondary sources only.
- No benchmark found on quality differences between model-written HTML and template-filled output.
- The Vercel generative UI (AI SDK) pattern was not separately researched beyond json-render.

## 7. Streaming and perceived latency

### Takeaway

Output speed, not cost, is the binding constraint on large artifacts: at the roughly 50-240 tokens/s reported for current Claude models a 10,000-token artifact takes about 40 seconds to over 3 minutes, and unless fine-grained tool streaming is on, a body sent as a tool argument shows nothing until it is complete.

### Cited Findings

- [doc] Fast mode gives "up to 2.5x higher output tokens per second" at 2x price (Fable 5.2 $16/$80, Opus 5.5 $8/$40 per MTok input/output); available on Fable 5.2, Mythos 5.2, Opus 5.5 and Opus 5. — [Anthropic pricing: fast mode](https://platform.claude.com/docs/en/about-claude/pricing)
- [doc] Without `eager_input_streaming`, "nothing prints for a large parameter until Claude has finished generating it"; with it, fragments arrive as generated but may be invalid JSON and can be cut off by `max_tokens`. — [Fine-grained tool streaming](https://platform.claude.com/docs/en/agents-and-tools/tool-use/fine-grained-tool-streaming)
- [secondhand, low-quality sources that disagree] Reported output speeds: Haiku 5.5 ~237-240 tokens/s, Sonnet 5.5 ~127-139, Opus 5.5 ~96-97; older generation Sonnet 4.6 ~40-60, Opus 4.6-4.8 ~20-45, Haiku 4.5 ~80-150. The search tool itself flagged these as inconsistent and unverified against Artificial Analysis. — [tech-insider.org comparison](https://tech-insider.org/claude-opus-vs-sonnet-vs-haiku-2026/); [Artificial Analysis: Anthropic](https://artificialanalysis.ai/providers/anthropic)
- [vendor claim] Apply models run at ~1,000 tokens/s (Cursor, 2024) to 10,500 tokens/s (Morph), the speed range needed for a full-file rewrite to feel instant. — [Cursor: instant apply](https://cursor.com/blog/instant-apply); [Morph benchmarks](https://www.morphllm.com/benchmarks/fast-apply)
- [doc] Cache TTL is measured from the start of the request, so a long generation eats into the 5-minute window. — [Prompt caching docs](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- [doc] OpenRouter streams apply_patch output incrementally only for OpenAI models. — [OpenRouter apply_patch](https://openrouter.ai/docs/guides/features/server-tools/apply-patch)

### Inferences

- Time for a 10,000-token artifact (my arithmetic): ~200 s at 50 tokens/s, ~100 s at 100 tokens/s, ~42 s at 240 tokens/s. A str_replace edit of ~200 output tokens takes 1-4 s at the same speeds. This is the strongest user-visible argument for edit-by-replacement and for script or template generation.
- To show progress during creation: stream the tool argument with `eager_input_streaming`, parse the partial JSON string incrementally, and render the partial body (HTML tolerates being rendered unclosed). Commit only when the block closes with valid JSON and a normal stop reason.
- A cheap interim signal is to have the tool call start with small fields (title, type) before the body, so the UI can open a titled placeholder within the first second.
- A generation that runs for minutes plus a slow user reply can outlast the 5-minute cache TTL, which is another reason to consider the 1-hour TTL for chat-paced agents.

### Gaps

- No trustworthy primary-source output-speed figures for the current Claude generation were retrieved; the numbers above are from aggregators and should be re-measured on the actual deployment.
- No published data on how often eagerly streamed tool input arrives as invalid JSON.
- Output token limits per model (maximum `max_tokens`) were not checked.
