# Token efficiency and scheduling reliability for unattended, recurring agent runs ("routines")

Notes on method and dating:

- All prices, limits and TTLs below were read from the vendors' live pages on 2026-12-12 unless a different date is given. Blog and paper figures carry their own publication date.
- "Community" marks a claim from a third-party blog or a search-result summary that was not checked against a primary source.
- "Inference" items are my own arithmetic or reasoning from the cited facts, not something a source states.
- Sources I could not open or did not have budget to open are listed under Gaps, not as findings.

---

# PART A: Token and cost efficiency

## A1. Prompt caching: rules per vendor, and does it help an hourly or daily job?

### Takeaway

Caching does not carry across runs of an hourly or daily routine on Anthropic (longest TTL is 1 hour, measured from request start, and a 1-hour write costs 2x input), so its value for routines is inside one run's tool loop and across several routines fired close together with a shared prefix. OpenAI (GPT-5.6 and later, 12-hour TTL option) and Gemini (implicit cache, best-effort up to 24 hours) are the only ones where a cross-run hit on an hourly job is plausible, and neither guarantees it.

### Cited Findings

Anthropic (read 2026-12-12)

- Default cache lifetime is 5 minutes and "is refreshed for no additional cost each time the cached content is used"; a 1-hour TTL is available "at additional cost" — [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- Price multipliers: 5-minute write 1.25x base input, 1-hour write 2x base input, read 0.1x on most models; reads are 0.025x on Fable 5.2 / 5.1 and Mythos 5.2 / 5.1, and 0.05x on Opus 5.5 and Sonnet 5.5 — [Pricing](https://platform.claude.com/docs/en/about-claude/pricing)
- Break-even stated by Anthropic: 5-minute cache pays off "after one cache read", 1-hour cache "after two cache reads" — [Pricing](https://platform.claude.com/docs/en/about-claude/pricing)
- "The lifetime is measured from the start of the request that writes or reads the cache entry, not from the end of its response." A read of an entry written with a 5-minute TTL restarts a 5-minute lifetime even if the reading request asks for 1h — [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- Up to 4 explicit cache breakpoints per request; a single top-level `cache_control` enables automatic caching and uses one of the 4 slots; the system checks at most 20 positions back from each breakpoint — [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- Minimum cacheable prefix: 512 tokens (Fable 5.x, Mythos 5.x, Opus 5.5, Opus 5, Sonnet 5.5, Haiku 5.5); 1,024 (Opus 4.8, Sonnet 5, Sonnet 4.6); 2,048 (Opus 4.7, Mythos Preview); 4,096 (Opus 4.6, Opus 4.5, Haiku 4.5). Shorter prompts are processed uncached with no error — [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- Invalidation: changing tool definitions invalidates tools, system and messages caches ("invalidates the entire cache"); toggling web search or citations invalidates system and messages; changing `tool_choice` or adding/removing images invalidates messages only; thinking and effort changes are model-specific for tools/system and always invalidate messages — [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- Isolation: caches are never shared between organizations, and on the Claude API they are also isolated between workspaces — [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- Concurrency: "a cache entry only becomes available after the first response starts. If you need cache hits for parallel requests, wait for the first response before sending subsequent requests." — [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- Haiku 5.5 switches to a higher price list when a request's prompt exceeds 100,000 tokens, counting cache reads and writes toward the threshold — [Pricing](https://platform.claude.com/docs/en/about-claude/pricing)
- Claude 4.7 and later use a tokenizer that produces about 30% more tokens for the same text — [Pricing](https://platform.claude.com/docs/en/about-claude/pricing)

OpenAI (read 2026-12-12)

- Caching is automatic. Minimum cacheable prompt is 1,024 tokens for GPT-5.6 and later — [Prompt caching guide](https://developers.openai.com/api/docs/guides/prompt-caching)
- GPT-5.6 and later: cache lifetime is set by `prompt_cache_options.ttl`, `"30m"` (default) or `"12h"`; writes cost 1.25x input for 30 minutes or 2.5x for 12 hours; reads cost 0.1x (0.05x on several models); cached input "discounted up to 95%" — [Prompt caching guide](https://developers.openai.com/api/docs/guides/prompt-caching)
- Earlier models: no write charge; in-memory entries "typically remain active for around 5 to 10 minutes of inactivity, up to one hour"; extended (`24h`) retention "typically keeps entries available for around 30 minutes and can retain them for up to 24 hours" — [Prompt caching guide](https://developers.openai.com/api/docs/guides/prompt-caching)
- `prompt_cache_key` influences routing but does not guarantee a hit; "traffic above 15 requests per minute can lead to overflow routing" per key — [Prompt caching guide](https://developers.openai.com/api/docs/guides/prompt-caching)

Google Gemini (read 2026-12-12)

- "Implicit caching is enabled by default on all Gemini 2.5 and newer models"; minimum 4,096 input tokens on current models (2,048 on 2.5); discount 95% on Gemini 4 models, 90% on 3.8 / 3.6 Flash; no storage fee for implicit caching; TTL is best-effort, up to 24 hours, with no guaranteed retention — [Gemini caching](https://aistudio.google.com/docs/caching)
- Explicit caches with custom TTL remain on older models (Gemini 3 and 2.5); explicit cache storage is billed per hour (for example $4.50 per 1M tokens per hour on gemini-3.1-pro-preview, $1.00 on Flash-Lite models) — [Gemini caching](https://aistudio.google.com/docs/caching), [Gemini pricing](https://aistudio.google.com/docs/pricing)

### Inferences

- Hourly or daily routine on Anthropic: a cross-run hit is not achievable in practice. Even with the 1-hour TTL, an hourly job fires at the moment the entry expires, and paying 2x on the prefix every run with zero reads is strictly worse than no caching. Do not set a 1-hour breakpoint on a once-per-run prefix.
- Inside one run, caching still pays: an agent loop resends the whole prefix on every tool turn, so a run with k model turns reads the stable prefix k-1 times. With a 5-minute write (1.25x) and reads at 0.025x to 0.1x, any run with 2 or more model turns comes out ahead. Automatic caching (one top-level `cache_control`) is enough.
- Several routines in the same minute: put the shared part (tool list, system prompt, skills index) first and byte-identical, the per-routine part last. Fire one run, wait until its first response starts streaming, then release the rest; fired simultaneously they all pay the write. For N runs sharing a prefix on Fable 5.2 the prefix costs about 1.25 + 0.025(N-1) units instead of N.
- Cache entries are per model, so a triage model and an escalation model do not share a cache (stated as a design consideration in Anthropic's bundled API guidance; the docs page read here states org and workspace isolation only).
- Things that silently break sharing between routines: a timestamp or run id in the system prompt, a per-routine tool subset placed in `tools` (tool changes invalidate everything), unordered JSON serialization. A per-routine tool subset and a shared cached prefix pull in opposite directions; for runs that are far apart in time the subset wins, because there is no cache to protect.
- Keeping a cache warm with pings is not worth it for routines: a ping every under-5-minutes is 12+ reads an hour of the full prefix to save one write.

### Gaps

- No vendor publishes a measured cross-run hit rate for hourly workloads on OpenAI's 12-hour TTL or Gemini's implicit cache; both describe retention as non-guaranteed.
- I did not open Anthropic's "Tool use with prompt caching" page, which explains how `defer_loading` preserves the cache.
- Gemini explicit-cache default TTL and minimums were not on the page as fetched.

---

## A2. Batch and asynchronous APIs

### Takeaway

Batch gives a flat 50% discount on all three vendors and stacks with caching on Anthropic, but it is a per-request discount with up to 24 hours latency, so it fits single-call routines (digest, summarise, classify) and not multi-turn tool loops.

### Cited Findings

- Anthropic Message Batches: "50 percent discount on both input and output tokens"; batch prices are exactly half (for example Opus 5.5 $2 / $10, Sonnet 5.5 $1 / $5, Haiku 5.5 $0.05 / $0.25 per MTok) — [Pricing](https://platform.claude.com/docs/en/about-claude/pricing)
- "most batches completing within 1 hour"; results available when all messages complete or after 24 hours; "Batches expire if processing does not complete within 24 hours"; under load "you might see more requests expiring after 24 hours" — [Batch processing](https://platform.claude.com/docs/en/build-with-claude/batch-processing)
- Limits: 100,000 requests or 256 MB per batch; results downloadable for 29 days after creation — [Batch processing](https://platform.claude.com/docs/en/build-with-claude/batch-processing)
- Caching combines with batch ("These multipliers stack with other pricing modifiers, including the Batch API discount"), but in a batch "cache hits are provided on a best-effort basis" because requests run concurrently and in any order; Anthropic suggests the 1-hour cache for batches with shared context — [Pricing](https://platform.claude.com/docs/en/about-claude/pricing), [Batch processing](https://platform.claude.com/docs/en/build-with-claude/batch-processing)
- Not supported in batches: `stream`, `speed` (fast mode), `fallbacks`, `max_tokens: 0`, async tools — [Batch processing](https://platform.claude.com/docs/en/build-with-claude/batch-processing)
- Batch is not zero-data-retention eligible (29-day storage) — [Batch processing](https://platform.claude.com/docs/en/build-with-claude/batch-processing)
- Claude Managed Agents sessions get no batch discount ("Sessions are stateful and interactive. There is no batch mode.") — [Pricing](https://platform.claude.com/docs/en/about-claude/pricing)
- OpenAI Batch tier is half of Standard (gpt-6.3-astra $4 / $20 vs $8 / $40; gpt-5.4-mini $0.375 / $2.25 vs $0.75 / $4.50; gpt-5.4-nano $0.10 / $0.625 vs $0.20 / $1.25 per 1M) — [OpenAI pricing](https://developers.openai.com/api/docs/pricing)
- OpenAI Flex: gpt-5.4-mini is priced the same as Batch ($0.375 / $2.25); gpt-6.3-astra does not support Flex; no Flex price is listed for gpt-5.4-nano — [OpenAI pricing](https://developers.openai.com/api/docs/pricing)
- Gemini Batch is half of standard (for example gemini-3.1-pro-preview $1.00 / $6.00 vs $2.00 / $12.00; gemini-3.5-flash-lite $0.15 / $1.25 vs $0.30 / $2.50) — [Gemini pricing](https://aistudio.google.com/docs/pricing)

### Inferences

- A morning digest suits batch only if it is shaped as "gather deterministically, then one model call": submit at, say, 05:00 for a 07:00 delivery, poll, and fall back to a synchronous call if the batch has not ended by a deadline. An agentic routine that needs tool round trips would pay the batch latency on every turn.
- A batch-backed routine needs an extra durable state (submitted, with batch id) and a poller, so it is one more thing to make crash-safe. For a single user the absolute saving is small: a 20K-in / 2K-out digest on Opus 5.5 is about $0.12 standard and $0.06 batched (my arithmetic from the price list), while the same call on Haiku 5.5 is about $0.003 standard. Model choice moves the bill far more than batch does.
- OpenAI Flex is the closer fit for routines with a tool loop (synchronous API, batch price), where the chosen model supports it.

### Gaps

- OpenAI Batch completion window and Flex latency behaviour were not read from a primary page this session (the pricing page gives prices only).
- No published data on real batch turnaround distributions beyond "most within 1 hour".

---

## A3. Gating before the model

### Takeaway

The most effective saving is not calling the model: mainstream personal-agent frameworks now ship a deterministic pre-check that can veto the run (Hermes `wakeAgent`, script-only jobs; OpenClaw skipping an empty checklist), and conditional HTTP makes the pre-check itself nearly free.

### Cited Findings

- Hermes Agent cron: a pre-run script can run before the agent, its output can be injected into the prompt, and it can print a `wakeAgent` flag to skip the agent for that tick — [Hermes cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- Hermes also has a no-agent mode where a script runs on schedule and its stdout is delivered directly with no LLM — [Hermes cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- Community (search-result summary of Hermes docs pages): the gate is `{"wakeAgent": false}` printed as the last line of stdout, shared between LLM jobs and script-only jobs; scripts must live in the Hermes scripts directory and absolute paths, `~/` and `../` are rejected at creation and at run time — [Script-only cron jobs](https://hermes-agent.nousresearch.com/docs/guides/cron-script-only)
- OpenClaw: the proactive-check job "skips an explicitly empty scratch checklist; missing scratch still runs"; "A completed check that returns `NO_REPLY` does not need an extra final-answer model request"; `activeHours` "restricts execution to a timezone-aware window" — [OpenClaw heartbeat docs](https://docs.openclaw.ai/gateway/heartbeat)
- OpenClaw has folded heartbeat into ordinary automation jobs: "Scratch is not a scheduler. Put recurring work in separate automation jobs" — [OpenClaw heartbeat docs](https://docs.openclaw.ai/gateway/heartbeat)
- GitHub REST: send the saved `etag` as `if-none-match` (or `last-modified` as `if-modified-since`); "Making a conditional request does not count against your primary rate limit if a `304` response is returned"; honour `x-poll-interval` when polling — [GitHub REST best practices](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api)
- Anthropic's code-execution-with-MCP post describes the same idea inside a run: "filter and transform results in code before returning them" to the model — [Code execution with MCP, 2025-11-04](https://www.anthropic.com/engineering/code-execution-with-mcp)

### Inferences

- A gate contract that covers the known cases: the gate returns (a) wake or do not wake, (b) an optional payload injected into the prompt, and (c) a new value for the routine's small state (cursor, ETag, content hash). Persist (c) only after the run that consumed it succeeds, otherwise a failed run loses the change.
- Gate kinds, cheapest first: time window (active hours), HTTP 304, hash of the normalised fetched data against the last hash, a script's exit status, an empty-checklist check.
- A gate that runs arbitrary scripts is a code-execution surface; Hermes's path restrictions show the minimum care needed.

### Gaps

- Home Assistant conditions were not researched this session (no source opened).
- No measured figure for what fraction of ticks a gate suppresses in real personal-agent use.

---

## A4. Model routing and current prices

### Takeaway

At December 2026 prices the small tier is 40x to 80x cheaper than the top tier within a vendor (Haiku 5.5 $0.10 / $0.50 vs Opus 5.5 $4 / $20 vs Fable 5.2 $8 / $40), so a cheap triage pass that escalates rarely is the largest single price lever after gating; published cascade results report 35% to 98% savings but come from 2023 to 2024 benchmarks.

### Cited Findings

Prices per 1M tokens, standard tier, read 2026-12-12.

| Model                                             | Input | Cache read | Output | Batch in / out  | Source                                                                |
| ------------------------------------------------- | ----- | ---------- | ------ | --------------- | --------------------------------------------------------------------- |
| Claude Fable 5.2                                  | $8    | $0.20      | $40    | $4 / $20        | [Anthropic](https://platform.claude.com/docs/en/about-claude/pricing) |
| Claude Opus 5.5                                   | $4    | $0.20      | $20    | $2 / $10        | [Anthropic](https://platform.claude.com/docs/en/about-claude/pricing) |
| Claude Sonnet 5.5                                 | $2    | $0.10      | $10    | $1 / $5         | [Anthropic](https://platform.claude.com/docs/en/about-claude/pricing) |
| Claude Haiku 5.5 (prompt up to 100K)              | $0.10 | $0.01      | $0.50  | $0.05 / $0.25   | [Anthropic](https://platform.claude.com/docs/en/about-claude/pricing) |
| Claude Haiku 5.5 (prompt over 100K)               | $0.50 | $0.05      | $2.50  | $0.25 / $1.25   | [Anthropic](https://platform.claude.com/docs/en/about-claude/pricing) |
| Claude Haiku 4.5                                  | $1    | $0.10      | $5     | $0.50 / $2.50   | [Anthropic](https://platform.claude.com/docs/en/about-claude/pricing) |
| gpt-6.3-astra                                     | $8.00 | $0.40      | $40.00 | $4.00 / $20.00  | [OpenAI](https://developers.openai.com/api/docs/pricing)              |
| gpt-5.4-mini                                      | $0.75 | $0.075     | $4.50  | $0.375 / $2.25  | [OpenAI](https://developers.openai.com/api/docs/pricing)              |
| gpt-5.4-nano                                      | $0.20 | $0.02      | $1.25  | $0.10 / $0.625  | [OpenAI](https://developers.openai.com/api/docs/pricing)              |
| gemini-3.1-pro-preview (up to 200K)               | $2.00 | $0.20      | $12.00 | $1.00 / $6.00   | [Google](https://aistudio.google.com/docs/pricing)                    |
| gemini-3.8-flash / 3.6-flash (through 2026-12-31) | $0.75 | $0.075     | $3.75  | $0.375 / $1.875 | [Google](https://aistudio.google.com/docs/pricing)                    |
| gemini-3.8-flash / 3.6-flash (from 2027-01-01)    | $1.50 | $0.15      | $7.50  | $0.75 / $3.75   | [Google](https://aistudio.google.com/docs/pricing)                    |
| gemini-3.5-flash-lite                             | $0.30 | $0.03      | $2.50  | $0.15 / $1.25   | [Google](https://aistudio.google.com/docs/pricing)                    |
| gemini-2.5-flash-lite                             | $0.10 | $0.01      | $0.40  | $0.05 / $0.20   | [Google](https://aistudio.google.com/docs/pricing)                    |

- Anthropic's own cost guidance: start with Opus 5.5, "then, try a lower effort level, Claude Sonnet 5.5, or Claude Haiku 5.5, and compare cost per completed task" — [Pricing](https://platform.claude.com/docs/en/about-claude/pricing)
- RouteLLM (LMSYS, 2024-07-01): "cost reductions of over 85% on MT Bench, 45% on MMLU, and 35% on GSM8K" while keeping 95% of GPT-4's performance; on MT Bench the best router sent 14% of calls to GPT-4; "over 40% cheaper" than commercial routers at equal performance — [RouteLLM blog](https://lmsys.org/blog/2024-07-01-routellm/)
- Community (search summary of the paper, not opened): FrugalGPT reports up to 98% inference cost reduction while matching the best single model — [FrugalGPT, TMLR 2024](https://lchen001.github.io/papers/2024_FrugalGPT_TMLR.pdf)
- Hermes lets a job pin its own model and reasoning effort, with a cron-wide default model separate from the main agent model — [Hermes cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- OpenClaw supports a model override per heartbeat job, subject to the agent's model policy — [OpenClaw heartbeat docs](https://docs.openclaw.ai/gateway/heartbeat)

### Inferences

- For routines the practical form of routing is a per-routine model setting plus an optional "triage then escalate" step, not a learned router: the triage call answers "is there anything to act on?" with a structured yes/no and a short reason, and only a yes starts the large-model run.
- The RouteLLM spread (85% on chat-like MT Bench, 35% on GSM8K maths) shows savings depend on how much of the workload is easy. Routine ticks are mostly "nothing to do", which is the favourable end.
- A cascade forfeits cache sharing between its models and adds a second call on escalated runs; with gating in front, the escalation rate decides whether it is worth the extra code. Lower effort on one model is the simpler alternative to measure first (Anthropic's guidance above says to compare cost per completed task).
- The Gemini Flash price doubles on 2027-01-01, a reminder to keep prices in data, not code.

### Gaps

- No 2026 primary study of cascades with current models was found; RouteLLM and FrugalGPT use GPT-4-era models and question-answering benchmarks, not agentic routines.
- The OpenAI pricing fetch returned only three models; whether a newer mini or nano exists was not confirmed.

---

## A5. Context minimisation for a run

### Takeaway

A fresh isolated session with a trimmed tool list, only the named skills, and a small per-routine state note is the cheap default; tool definitions alone can be tens of thousands of tokens, and deferred loading or code execution cut that by 85% to 98% in Anthropic's own measurements.

### Cited Findings

- Tool definitions are costly: a five-server, 58-tool MCP setup consumes "approximately 55K tokens before the conversation even starts"; Anthropic has "seen tool definitions consume 134K tokens before optimization" — [Advanced tool use, 2025-11-24](https://www.anthropic.com/engineering/advanced-tool-use)
- Tool search: "an 85% reduction in token usage while maintaining access to your full tool library"; accuracy on MCP evaluations rose from 49% to 74% (Opus 4) and 79.5% to 88.1% (Opus 4.5) — [Advanced tool use, 2025-11-24](https://www.anthropic.com/engineering/advanced-tool-use)
- Tool search docs: selection accuracy "degrades once you exceed 30-50 available tools"; use it with 10 or more tools or more than 10k tokens of definitions; keep the 3 to 5 most used tools non-deferred; up to 10,000 deferred tools; each search returns up to 5 tools by default; deferred tools are excluded from the system-prompt prefix; a deferred tool cannot carry `cache_control`; tool search is not billed as a separate server tool; it is not available in Managed Agents — [Tool search tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool)
- With deferred loading the full definitions are still sent in every request ("`defer_loading` controls what enters the context window, not what you send in the request") — [Tool search tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool)
- Programmatic tool calling: "Average usage dropped from 43,588 to 27,297 tokens, a 37% reduction on complex research tasks" — [Advanced tool use, 2025-11-24](https://www.anthropic.com/engineering/advanced-tool-use)
- Code execution with MCP: presenting tools as code on a filesystem "reduces the token usage from 150,000 tokens to 2,000 tokens", a 98.7% saving, through loading definitions on demand, filtering data in the execution environment, and saving working code as reusable functions documented with a SKILL.md — [Code execution with MCP, 2025-11-04](https://www.anthropic.com/engineering/code-execution-with-mcp)
- Fixed overhead of having any tool at all: 286 tokens of tool-use system prompt on Opus 5.5, Sonnet 5.5 and Haiku 5.5; bash tool adds 325 tokens, text editor 974, the computer-use toolset about 4,500 and the browser toolset about 6,600 — [Pricing](https://platform.claude.com/docs/en/about-claude/pricing)
- Hermes: "Each run starts a fresh agent session"; skills are attached per job and loaded in order; `enabled_toolsets` restricts a job's tools; `context_from` passes another job's output in, and `continuity` passes the job's own previous output — [Hermes cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- OpenClaw: "An isolated check starts with a fresh run context"; the `current` mode runs "detached with bounded context" — [OpenClaw heartbeat docs](https://docs.openclaw.ai/gateway/heartbeat)
- Community: an isolated, light-context heartbeat is reported at roughly 2,000 to 5,000 tokens against a default of roughly 8,000 to 15,000 per call (other write-ups cite about 120K for a full Opus session) — [DEV community guide](https://dev.to/zacvibecodez/the-complete-guide-to-reducing-openclaw-token-costs-up-9ob)

### Inferences

- Resuming the user's long conversation for each tick means paying for its whole history every time with no cache (runs are further apart than any TTL). A fresh session whose input is: routine instructions + named skills + state note + gate payload is bounded and predictable.
- The state note is Hermes's `continuity` generalised: a few hundred tokens of "last seen" facts written by the run (or by the gate) and read by the next one. It should be size-capped and overwritten, not appended, or it becomes history again.
- For runs far apart in time, sending a per-routine tool allowlist beats deferred loading: it removes the definitions from the request entirely, where `defer_loading` still ships them. Deferred loading is the right tool when the routine cannot know its tools in advance.
- "Compile after first success" is the code-execution-with-MCP skills idea applied to routines: when a run solves the task with a script, save the script and make later ticks a no-agent or gate-plus-script run, with the model called only when the script fails or reports something that needs judgment. Hermes's script-only mode is the runtime half of this; no framework surveyed here automates the promotion step.

### Gaps

- No published measurement of fresh-versus-resumed session cost for scheduled runs from a primary source; the OpenClaw numbers are community estimates that disagree with each other.
- I found no primary source describing automatic "compile a routine to a script" in a shipping personal agent.
- Anthropic's "effective context engineering" and "building effective agents" posts were not opened this session.

---

## A6. Output-side savings

### Takeaway

Output tokens cost 5x input on every current Claude model, so a strict no-op convention, structured verdicts, and low effort on routine ticks matter; fixed thinking budgets no longer exist on current Claude models, so effort is the control.

### Cited Findings

- Output is 5x input across the current Claude line (for example $4 / $20, $2 / $10, $0.10 / $0.50) — [Pricing](https://platform.claude.com/docs/en/about-claude/pricing)
- Hermes: if the agent's response contains `[SILENT]`, delivery is suppressed while output is still saved locally — [Hermes cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- Community (search summary of the Hermes troubleshooting guide): avoid asking for `[SILENT]` inside a longer explanation, "because cron treats that marker as a suppression signal" — [Hermes cron troubleshooting](https://hermes-agent.nousresearch.com/docs/guides/cron-troubleshooting)
- OpenClaw: `HEARTBEAT_OK` is stripped at delivery when an alert includes it; a check that returns `NO_REPLY` "does not need an extra final-answer model request" — [OpenClaw heartbeat docs](https://docs.openclaw.ai/gateway/heartbeat)
- Anthropic's bundled API guidance (cached 2026-11-03, shipped with Claude Code): `budget_tokens` returns a 400 on Fable 5.x, Opus 5.5 / 5 / 4.8 / 4.7, Sonnet 5.5 / 5 and Haiku 5.5; thinking cannot be disabled on Opus 5.5 or Fable; depth is set with `output_config.effort` (`low` to `max`), default `medium` on Opus 5.5 and Haiku 5.5 and `high` elsewhere; forced `tool_choice` is rejected on Opus 5.5, Sonnet 5.5 and Fable 5.1 / 5.2; changing effort mid-conversation invalidates the messages cache. Public reference for effort: [Effort](https://platform.claude.com/docs/en/build-with-claude/effort) (linked from the pricing page; not opened)
- Task budgets (beta) give the model a token ceiling it is aware of for a whole agentic loop, minimum 20,000 tokens, distinct from `max_tokens` which truncates — same bundled guidance; no public page opened

### Inferences

- A silent token works only if it is the entire reply and is checked by exact match; the Hermes warning shows the failure mode. A structured output (`{"notify": false}` or `{"notify": true, "message": ...}`) is more robust than a magic string and costs about the same.
- A low `max_tokens` is a blunt cap: it truncates and can cut a tool call in half. Prefer low effort plus a length instruction, and keep `max_tokens` as a safety ceiling.
- Skipping the "final answer" call when the run ended with a no-op (as OpenClaw does) saves one full prefix re-read per quiet tick.

### Gaps

- No measured data on how much output a silent convention saves; the saving is small per tick (tens of tokens against a short reply) and its main value is avoiding user-facing noise and a follow-up call.

---

## A7. Coalescing several due routines

### Takeaway

No surveyed framework merges separate routines into one model call; they instead offer explicit chaining (one job's output feeds another). Coalescing is best treated as a delivery concern (one digest message) and a cache-sharing concern (stagger runs), not as one merged prompt.

### Cited Findings

- Hermes offers `context_from` to pass one job's output into another job's prompt — [Hermes cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- OpenClaw moved from one heartbeat that reads a checklist of many things to separate automation jobs ("Put recurring work in separate automation jobs") — [OpenClaw heartbeat docs](https://docs.openclaw.ai/gateway/heartbeat)
- Parallel requests only share a cache after the first response starts — [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- Tool selection accuracy degrades past 30 to 50 tools in context — [Tool search tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool)

### Inferences

- Merging N routines into one call saves N-1 copies of the fixed prefix, but the same saving is available from cache reads when the runs are staggered a few seconds apart, without mixing tasks.
- Where merging hurts: the union of tools and skills grows (accuracy and cost), one routine's failure or timeout takes the others with it, per-routine model choice and budgets are lost, and attribution of cost and of the "nothing to report" verdict becomes unclear. OpenClaw's move away from the single checklist is consistent with this.
- Coalescing that is safe: several cheap deterministic gates in one tick; one triage call over several small gate payloads that returns a per-routine verdict; and merging the outputs of separate runs into one notification.

### Gaps

- I found no published quality measurement comparing merged and separate routine prompts.

---

## A8. Measured cost reports of always-on agents

### Takeaway

There is no primary, measured cost report; community figures for a 30-minute heartbeat range from cents to about $36 a day depending almost entirely on context size per tick and model, and the reported fixes are the techniques above.

### Cited Findings

- OpenClaw's default proactive check runs "every 30 minutes unless the provider supplies a different initial cadence" — [OpenClaw heartbeat docs](https://docs.openclaw.ai/gateway/heartbeat)
- Community: about 48 wake-ups a day, roughly 8,000 to 15,000 tokens per call, around 570,000 input tokens per 24 hours — [DEV: idle OpenClaw agents](https://dev.to/lars_winstand/why-does-nobody-talk-about-how-expensive-idle-openclaw-agents-are-56bo)
- Community estimate: about $0.75 per heartbeat at about 120K tokens on Opus 4.5, about $1,080 a month at 48 a day; moving from 30 to 60 minutes halves it — [Heartbeat explained (Substack)](https://mrprompts.substack.com/p/openclaw-heartbeat-explained-costs)
- Community: isolated session with light context cuts a heartbeat to roughly 2,000 to 5,000 tokens, about 90% less — [DEV: reducing OpenClaw token costs](https://dev.to/zacvibecodez/the-complete-guide-to-reducing-openclaw-token-costs-up-9ob)

### Inferences

- My arithmetic at current list prices, input only, 48 ticks a day: 10K tokens per tick is 480K tokens a day, which is $1.92 on Opus 5.5, $0.96 on Sonnet 5.5 and $0.05 on Haiku 5.5. At 120K tokens per tick on Opus 5.5 it is about $23 a day. At 3K tokens per tick on Haiku 5.5 it is about $0.014 a day. Context per tick and model tier are each worth more than an order of magnitude; interval is linear.
- The order in which reported fixes pay off: do not run (gate, active hours), run small (isolated session, trimmed tools), run cheap (small model, low effort), then caching and batch.

### Gaps

- The one page that looked like a structured analysis (justinhuangcode.github.io heartbeat cost analysis) returned 404.
- All dollar figures above are community estimates on older model prices (Opus 4.5 at $5 / $25), not measurements, and the sources disagree on tokens per call.

---

# PART B: Scheduling and trigger reliability (single user, self-hosted, Node/TypeScript, SQLite)

## B1. Schedule representation and Node libraries

### Takeaway

Mature schedulers keep two kinds side by side, calendar (cron-like, wall-clock, zoned) and interval (fixed period, monotonic or epoch-aligned), plus one-shot timestamps; cron cannot express "every 90 minutes" and DST behaviour differs between implementations, so the representation and library must be pinned.

### Cited Findings

- Temporal Schedules have two spec types: interval (a fixed period such as `45m`, aligned to the Unix epoch, with optional phase offset) and calendar (cron string or structured fields) — [Temporal Schedule](https://docs.temporal.io/schedule)
- systemd distinguishes `OnCalendar=` wall-clock timers from monotonic timers such as `OnUnitActiveSec=` ("relative to when the unit the timer unit is activating was last activated"); monotonic timers ignore wall-clock time and zones — [systemd.timer](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html)
- Hermes accepts one-shot delays ("in 30m"), recurring intervals, day/time phrases, cron expressions and ISO timestamps — [Hermes cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- Cloudflare Agents `this.schedule(when, ...)` takes "a delay in seconds, a `Date`, or a cron string", with a separate `scheduleEvery(intervalSeconds, ...)`; "Schedules are stored in SQLite ... so they survive restarts and evictions" — [Cloudflare Agents: schedule tasks](https://developers.cloudflare.com/agents/api-reference/schedule-tasks/)
- croner (version 11.1.0 in install examples): zero dependencies; `timezone` option; seconds and year fields; `L`, `W`, `#` modifiers; `nextRuns(n)`; `protect` ("Will block new triggers as long as an old trigger is in progress"); `maxRuns`; `interval`; day-of-month and day-of-week combine with OR by default, `domAndDow` switches to AND — [croner](https://github.com/Hexagon/croner)
- croner DST rule for fixed-time jobs: a time that occurs twice (fall back) "runs once, at the first occurrence"; a nonexistent time "runs at the first valid time after the gap, on the same day" — [croner](https://github.com/Hexagon/croner)
- Inngest warns that a zoned cron "may run zero, one, or two times on the day clocks change" — [Inngest scheduled functions](https://www.inngest.com/docs/guides/scheduled-functions)
- Node.js 26.0.0 (released 2026-05-05, V8 14.6) ships the Temporal API enabled by default, no flag — [Help Net Security, 2026-05-07](https://www.helpnetsecurity.com/2026/05/07/node-js-26-released/); community sources say Node 26 was due for LTS promotion in October 2026 — [NodeSource](https://nodesource.com/blog/nodejs-v26-is-here)

### Inferences

- A small schema covers the field: `kind` in {`once`, `every`, `cron`}, with `at` (instant), `every_seconds` plus anchor, or `expr` plus IANA zone. Add RRULE only if calendar-style rules ("second Tuesday", "until date", exceptions) are a real need; cron with `#` and `L` covers most of them.
- Pitfalls to encode as tests: `*/90` in the minute field is not "every 90 minutes" (cron fields reset each hour; use `every`); day 31 silently skips short months (use `L`); the day-of-month / day-of-week OR rule surprises people; 02:30 does not exist on spring-forward day and occurs twice on fall-back day, and libraries disagree (croner runs once; Inngest says zero, one or two).
- Compute next fire times with one library in one place and store the result as a UTC instant; never re-derive "was it due" from the expression at tick time.
- Temporal's `ZonedDateTime` is now available without a polyfill on Node 26 and removes most hand-rolled zone arithmetic; check the deployment's Node version before relying on it.

### Gaps

- cron-parser and rrule (the npm packages) and RFC 5545 were not opened this session; no claims about them are made above.
- The Node 26 LTS date is from secondary sources; the official release notes were not opened.

---

## B2. Timezones

### Takeaway

Store the IANA zone name with each calendar schedule and compute the next instant from it; whether "9am" follows a travelling user is a per-routine policy, and the tools surveyed default to a fixed zone per job with an agent-wide default.

### Cited Findings

- Temporal: calendar expressions are interpreted in UTC by default and Temporal recommends UTC; a named zone can be given and its definition is loaded from the server's zone database — [Temporal Schedule](https://docs.temporal.io/schedule)
- Inngest: prefix the cron with `TZ=Europe/Paris`; without a prefix the schedule is UTC — [Inngest scheduled functions](https://www.inngest.com/docs/guides/scheduled-functions)
- Hermes: jobs use the agent's timezone by default, or a per-job zone — [Hermes cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- systemd has explicit hooks for the clock jumping or the local zone changing (`OnClockChange=`, `OnTimezoneChange=`) — [systemd.timer](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html)
- OpenClaw `activeHours` is a timezone-aware window — [OpenClaw heartbeat docs](https://docs.openclaw.ai/gateway/heartbeat)

### Inferences

- Two meanings of "9am" need a flag: floating ("9am wherever I am": follow the user's current zone; morning digest) and pinned ("9am New York": fixed zone; market open, a colleague's office hours). Store `tz` as either an IANA name or a marker meaning "user's current zone".
- When the user's zone changes, recompute `next_run_at` for floating routines immediately (systemd's `OnTimezoneChange` is the precedent) and guard against a double fire: if today's occurrence already ran under the old zone, the run key for the local date should block a second one. A run key based on the local calendar date and slot, not the UTC instant, is what prevents this for floating schedules.
- Store the zone database version dependency in mind: Temporal reads zone rules from disk; a Node process uses the ICU data it shipped with, so rule changes arrive with Node upgrades.

### Gaps

- No primary source found that specifies travelling-user semantics for personal agents; the floating/pinned split is my framing (it mirrors iCalendar's floating time, which I did not open).

---

## B3. Missed runs and catch-up after downtime

### Takeaway

Every mature scheduler makes catch-up an explicit, bounded policy: a window after which a missed run is dropped, and a choice between running each missed occurrence or collapsing them into one. For LLM routines "at most one catch-up run, only if still inside a grace window" is the safe default.

### Cited Findings

- systemd `Persistent=`: last trigger time is stored on disk, and a run missed while the timer was inactive fires immediately on activation (once), still subject to the randomized delay; only for `OnCalendar=`; default false — [systemd.timer](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html)
- Kubernetes `startingDeadlineSeconds`: "After missing the deadline, the CronJob skips that instance of the Job (future occurrences are still scheduled)"; if unset, occurrences have no deadline — [Kubernetes CronJob](https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/)
- Temporal catchup window: default one year, minimum ten seconds; missed actions inside the window are run according to the overlap policy; manual triggers and backfills are not restricted by it — [Temporal Schedule](https://docs.temporal.io/schedule)
- APScheduler: on restart with a persistent store a due job has "misfired"; each missed time is checked against `misfire_grace_time`, so a job may run several times in succession, and `coalesce` rolls "all these missed executions into one" — [APScheduler user guide](https://apscheduler.readthedocs.io/en/3.x/userguide.html)
- Quartz: "A misfire occurs if a persistent trigger 'misses' its firing time" (scheduler down or no free threads); triggers default to a "smart policy" that depends on trigger type — [Quartz tutorial lesson 4](https://www.quartz-scheduler.org/documentation/quartz-2.3.0/tutorials/tutorial-lesson-04.html)
- DBOS: `automaticBackfill: true` backfills missed executions when the app starts or a paused schedule resumes; `backfillSchedule(name, start, end)` skips times already executed — [DBOS scheduled workflows](https://docs.dbos.dev/typescript/tutorials/scheduled-workflows)
- Hermes: missed occurrences catch up within a grace window tied to the job's period, with per-job overrides and a global setting — [Hermes cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- APScheduler's restart trap: without an explicit job id and `replace_existing=True`, "you will get a new copy of the job every time your application restarts" — [APScheduler user guide](https://apscheduler.readthedocs.io/en/3.x/userguide.html)

### Inferences

- Three policies cover the cases: `skip` (drop everything missed), `run_once` (one run for the latest missed occurrence if within grace; coalesce), `run_all` (backfill each; rarely right for an LLM routine because it multiplies cost and sends stale messages). Default `run_once` with grace scaled to the period, as Hermes does.
- The catch-up run should be told it is late and what slot it stands for, so "morning digest" at 14:00 can decide to say so or stay quiet.
- After catch-up, compute the next occurrence from now, not from the missed slot, or a long outage produces a burst.
- Define routines idempotently at startup (upsert by stable id): the APScheduler warning is the general failure of seeding schedules in code.

### Gaps

- Quartz's per-trigger misfire instruction names and Kubernetes's "more than 100 missed schedules" rule were not on the pages as fetched (the Quartz list lives in lessons 5 and 6; the Kubernetes page was truncated), so they are not cited.

---

## B4. Overlap, idempotency and exactly-once effects

### Takeaway

Skip-if-running is the default overlap policy in the systems surveyed, and "exactly once" is achieved by a deterministic run key (schedule id plus scheduled time) with a uniqueness constraint, not by timers; jitter is a standard, bounded option.

### Cited Findings

- Temporal overlap policies: Skip (default), BufferOne, BufferAll, CancelOther, TerminateOther, AllowAll — [Temporal Schedule](https://docs.temporal.io/schedule)
- Kubernetes `concurrencyPolicy`: Allow (default), Forbid (skip the new run), Replace (replace the running one); applies only within one CronJob — [Kubernetes CronJob](https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/)
- APScheduler: "By default, only one instance of each job is allowed to be run at the same time" — [APScheduler user guide](https://apscheduler.readthedocs.io/en/3.x/userguide.html)
- croner `protect` blocks new triggers while an old one is in progress — [croner](https://github.com/Hexagon/croner)
- systemd `DeferReactivation=` schedules the next elapse from when the unit becomes inactive, preventing immediate re-trigger when a run outlasts its interval — [systemd.timer](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html)
- DBOS: each scheduled invocation occurs "exactly once", with an idempotency key that is "a concatenation of the schedule name and the scheduled time" — [DBOS scheduled workflows](https://docs.dbos.dev/typescript/tutorials/scheduled-workflows)
- Hermes: the gateway ticks the scheduler every 60 seconds and a file lock prevents overlapping ticks — [Hermes cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- Jitter: systemd `RandomizedDelaySec=` delays "by a randomly selected, evenly distributed amount of time", and `FixedRandomDelay=` makes the delay deterministic per timer; Temporal adds a random offset bounded by the time to the next action; Inngest cron jitter "must be between 1 second and 5 minutes" — [systemd.timer](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html), [Temporal Schedule](https://docs.temporal.io/schedule), [Inngest scheduled functions](https://www.inngest.com/docs/guides/scheduled-functions)
- systemd `AccuracySec=` defaults to 1 minute so wakeups can be coalesced — [systemd.timer](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html)

### Inferences

- Minimum for SQLite: a `routine_runs` table with `UNIQUE(routine_id, scheduled_for)`. The tick does, in one transaction, "insert the run row for this slot, advance `next_run_at`"; a duplicate insert fails and the slot is not run twice. This is the DBOS key expressed as a constraint.
- One polling loop over `WHERE next_run_at <= now AND enabled` (a 30 to 60 second tick, as Hermes and systemd's default accuracy suggest) is more robust than one in-memory timer per routine: nothing to rebuild on restart, edits take effect on the next tick, and Node's long `setTimeout` limits and clock jumps stop mattering.
- A lease (`locked_until`, owner id, heartbeat) is still worth having in a single process: it is how a crashed run is detected and distinguished from a slow one. Overlap policy `skip` then reads "a live lease exists for this routine".
- Exactly-once scheduling is not exactly-once effects. The run can crash after sending a message and before recording it; pass the run key to side-effecting tools as an idempotency key where the target supports one, and record "delivered" in the same transaction as the outbox row.
- Per-routine deterministic jitter (hash of the routine id, like `FixedRandomDelay`) keeps a routine's time stable for the user while spreading the :00 herd; it also naturally staggers runs enough to let them share a prompt cache (A1).

### Gaps

- No primary source consulted on SQLite-specific job queue patterns; the schema above is inference from the cited systems.

---

## B5. Durable execution for the run itself

### Takeaway

The durable-execution products all provide the same three things for scheduled work: schedules persisted in a database, a deterministic key per occurrence, and steps or sleeps that survive restarts. A single-user SQLite implementation needs only a persisted run record with step checkpoints and a recovery sweep at startup.

### Cited Findings

- Temporal Schedules: overlap policy, catchup window, pause-on-failure (a run that fails or times out pauses the schedule), jitter, a remaining-actions limit, and backfill — [Temporal Schedule](https://docs.temporal.io/schedule)
- DBOS: schedules are stored in the system database, keyed by schedule name plus scheduled time, with optional automatic backfill — [DBOS scheduled workflows](https://docs.dbos.dev/typescript/tutorials/scheduled-workflows)
- Inngest: cron triggers with `TZ=` and jitter; `step.sleep` / `step.sleepUntil`; schedules survive "server restarts and redeploys"; on the free plan a function pauses automatically "after it fails 20 times in a row" — [Inngest scheduled functions](https://www.inngest.com/docs/guides/scheduled-functions)
- Cloudflare Agents: schedules live in the agent's SQLite and "survive restarts and evictions"; recurring schedule registration is idempotent across agent starts; `keepAliveWhile()` holds a heartbeat while a function runs — [Cloudflare Agents: schedule tasks](https://developers.cloudflare.com/agents/api-reference/schedule-tasks/)
- Anthropic's managed offering has scheduled deployments that fire agent sessions without a client-side scheduler, billed at $0.08 per session-hour of running time plus tokens — [Pricing](https://platform.claude.com/docs/en/about-claude/pricing) (runtime price); scheduled deployments are described in Anthropic's bundled API guidance, no public page opened

### Inferences

- Minimum durable-run feature set for SQLite: (1) run row with status (`queued`, `running`, `waiting`, `succeeded`, `failed`, `skipped`) and the run key; (2) lease with heartbeat; (3) a startup and periodic sweep that marks expired leases as crashed and applies the retry policy; (4) step checkpoints for anything with an external effect, so a retry resumes after the last completed effect instead of redoing it; (5) durable timers as rows (`wake_at`) polled by the same loop, which covers sleeps, batch polling (A2) and retries with backoff.
- For an LLM agent run, "resume" usually means restart the run with the same inputs plus a note of which effects already happened; replaying a half-finished model conversation is rarely worth the machinery.
- The project's memory index lists pi-durable as a fixed point the owner wants kept; this section should be read as requirements to check against it, not as a proposal to replace it (from the memory index line only; the note was not opened).

### Gaps

- Restate was not researched. DBOS's SQLite support and Inngest's sleep limits and default retry count were not stated on the pages read. Cloudflare's retry and overlap behaviour for scheduled callbacks is on a separate Scheduler page not opened.

---

## B6. Failure handling and runaway prevention

### Takeaway

The patterns that recur are: pause the schedule after failure (immediately or after N in a row), bound each run by time and spend, bound the number of fires, and forbid scheduled runs from creating schedules unless explicitly allowed.

### Cited Findings

- Temporal pause-on-failure: a run that ends in failure or timeout causes the schedule to "automatically pause" — [Temporal Schedule](https://docs.temporal.io/schedule)
- Inngest pauses a function "after it fails 20 times in a row" (free plan) — [Inngest scheduled functions](https://www.inngest.com/docs/guides/scheduled-functions)
- Kubernetes `suspend` stops future executions without touching running ones — [Kubernetes CronJob](https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/)
- Bounded fires: Temporal "remaining actions", croner `maxRuns`, Hermes repeat counts (one-shots default to one run) — [Temporal Schedule](https://docs.temporal.io/schedule), [croner](https://github.com/Hexagon/croner), [Hermes cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- Recursion guard: in Hermes, "cron-run sessions cannot create more cron jobs by default"; `allow_agent_scheduling` opts in — [Hermes cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- Timeouts: Hermes scripts default to a 3600-second timeout — [Hermes cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- Retry etiquette from an API provider: honour `retry-after`; otherwise "wait for an exponentially increasing amount of time between retries" and give up after a set number — [GitHub REST best practices](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api)
- The Anthropic SDK already retries twice by default, and a timeout is retried, so wall-clock can reach timeout x (retries + 1) — Anthropic's bundled API guidance (cached 2026-11-03); no public page opened
- Budget tools on the model side: `max_tokens` is a hard per-response ceiling; task budgets (beta, minimum 20,000 tokens) let the model pace a whole loop — same bundled guidance

### Inferences

- Separate two failure classes: transient (rate limit, network, 5xx: retry with backoff inside the run's slot, do not count toward auto-pause until retries are exhausted) and deterministic (bad prompt, missing credential, tool error every time: count toward a consecutive-failure counter, pause at N and tell the owner once, with the last error).
- A retry must not outlive its slot: if the next occurrence is due, drop the retry and let the next run proceed (overlap policy `skip` gives this for free).
- Per-run caps that cost little to implement: wall-clock timeout, maximum model turns, maximum tokens or dollars computed from `usage`, and a per-routine daily spend ceiling. A cap hit is a failure of the deterministic class.
- Unbounded self-scheduling guard, following Hermes: runs started by a routine cannot create or edit routines by default; if allowed, apply a global ceiling on routine count and a minimum interval, and require one-shots created by routines to carry an expiry.
- Alerts are themselves a notification source; send on state change (healthy to paused), not on every failure.

### Gaps

- No primary source gives a recommended N for consecutive failures in agent schedulers; Inngest's 20 is a platform limit, Temporal's is 1.

---

## B7. Event triggers: webhooks, email, polling fallback

### Takeaway

Webhook ingestion should verify a signature over the raw body, acknowledge fast, persist, and deduplicate on the sender's delivery id before any model is involved; polling with conditional requests is the fallback and doubles as a pre-model gate.

### Cited Findings

- GitHub: "Your server should respond with a 2XX response within 10 seconds of receiving a webhook delivery", otherwise the delivery is counted as failed; use a queue and process asynchronously — [GitHub webhook best practices](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks)
- GitHub: the `X-GitHub-Delivery` header is unique per event and redeliveries keep the original value, so it serves as a deduplication and replay key — [GitHub webhook best practices](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks)
- GitHub: use a high-entropy secret to verify deliveries; "If your server goes down, you should redeliver missed webhooks once your server is back up" — [GitHub webhook best practices](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks)
- Standard Webhooks is an open specification with reference libraries in JavaScript/TypeScript and other languages, addressing "SSRF, spoofing, and replay attacks"; its site states that Anthropic, OpenAI, xAI and Google use it and that MCP Events are "signed and verified using Standard Webhooks" — [Standard Webhooks](https://www.standardwebhooks.com/)
- Polling fallback: conditional requests with ETag / Last-Modified return 304 and do not consume GitHub's primary rate limit; "subscribe to webhook events instead of polling" where possible; obey `x-poll-interval` — [GitHub REST best practices](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api)

### Inferences

- Ingestion pipeline: verify signature on raw bytes and reject stale timestamps; insert into an `inbound_events` table with `UNIQUE(source, delivery_id)`; return 2xx; a worker then maps the event to a routine run whose run key is the event id. The unique constraint is the dedup, and it is the same mechanism as the schedule run key in B4.
- Event bursts need a debounce or coalescing window per routine (for example, one run per routine per N seconds carrying all queued events), otherwise a noisy source becomes a token bill. Treat this as the event-side analogue of overlap policy `BufferOne`.
- Webhook payloads and emails are untrusted text entering a model prompt: keep them in the user-data part of the prompt, and do not let an event-triggered run inherit broader tools than the routine was given.
- A self-hosted single-user server is often not reachable from the internet; polling with ETag is then the primary mechanism, not the fallback, and a missed-delivery reconciliation poll is worth running even when webhooks work (GitHub's own advice to redeliver after downtime implies deliveries are lost otherwise).
- Email triggers reduce to the same shape: a poller or push notification yields message ids; dedupe on message id; gate on sender and filter rules before the model.

### Gaps

- The Standard Webhooks specification text (header names, signature construction, timestamp tolerance, retry schedule) is on GitHub and was not opened; only the overview page was read.
- GitHub's "Validating webhook deliveries" page (HMAC header details) and any email-provider push documentation (Gmail watch, IMAP IDLE) were not opened.
