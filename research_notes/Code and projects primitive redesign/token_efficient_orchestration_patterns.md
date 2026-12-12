# Token-efficient and low-friction orchestration of coding agents by a supervising agent (as of December 2026)

Notes on method: research done 2026-12-12. Every finding carries the source's publication date where known. "Fetched" means I read the primary page (through a summarizing fetch tool, so quoted phrases are as that tool returned them); "search snippet" means I only saw a search-result summary and the claim should be re-checked before it is relied on. Arithmetic I did myself is marked "estimate".

## Tool-surface design: how many tools, how big, and what should results look like?

### Takeaway

Tool definitions are a fixed tax paid on every orchestrator turn, so the delegate interface should be a handful of small, stably named tools that return short structured results and ids, with detail fetched on demand. The published evidence supports deferred loading (about 85% fewer tool-definition tokens, with better tool-selection accuracy) and "code mode" for chained calls (37% to 98.7% fewer tokens in vendor examples); I found no published measurement comparing one tool with an action enum against several small tools.

### Cited Findings

- A five-server MCP setup was "58 tools consuming approximately 55K tokens before the conversation even starts"; Anthropic has seen tool definitions consume 134K tokens before optimization (Anthropic, 2025-11-24, fetched) — [Advanced tool use](https://www.anthropic.com/engineering/advanced-tool-use)
- Tool Search Tool (deferred loading): upfront cost about 500 tokens instead of about 72K for 50+ tools; total context use about 8.7K vs about 77K, an 85% reduction; accuracy on MCP evals rose from 49% to 74% (Opus 4) and 79.5% to 88.1% (Opus 4.5) (2025-11-24, fetched) — [Advanced tool use](https://www.anthropic.com/engineering/advanced-tool-use)
- Programmatic tool calling (model writes code that calls tools; only the final result enters context): average usage fell from 43,588 to 27,297 tokens (37%) on complex research tasks; removes 19+ inference passes when 20+ calls are orchestrated in one code block; example of 200KB raw data reduced to 1KB of results; small accuracy gains (25.6% to 28.5% internal retrieval; 46.5% to 51.2% GIA) (2025-11-24, fetched) — [Advanced tool use](https://www.anthropic.com/engineering/advanced-tool-use)
- Tool use examples in definitions improved accuracy on complex parameter handling from 72% to 90% in Anthropic's internal testing (2025-11-24, fetched) — [Advanced tool use](https://www.anthropic.com/engineering/advanced-tool-use)
- Code execution with MCP: presenting tools as files the agent reads on demand cut one example from 150,000 tokens to 2,000 tokens ("a time and cost saving of 98.7%"); a 2-hour meeting transcript passed through the model twice costs about 50,000 extra tokens; filtering in the execution environment means "the agent sees five rows instead of 10,000" (Anthropic, 2025-11-04, fetched) — [Code execution with MCP](https://www.anthropic.com/engineering/code-execution-with-mcp)
- Cloudflare's claim: "LLMs are better at writing code to call MCP, than at calling MCP directly", because models have seen far more real TypeScript than tool-call syntax, and chained calls need not round-trip intermediate results through the model. The post gives no token numbers (Cloudflare, 2025-09-26, fetched) — [Code Mode](https://blog.cloudflare.com/code-mode/)
- Rewriting tool descriptions alone cut task completion time by 40% in Anthropic's research system (2025-06-13, fetched) — [Multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system)
- Returning references instead of content: subagents can store outputs in external systems and pass "lightweight references back to the coordinator", which avoids information loss and token overhead (2025-06-13, fetched) — [Multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system)
- Manus: compression must be restorable, for example keep the URL or file path after dropping the content; use the file system as unlimited external memory; use consistent tool-name prefixes (such as `browser_`, `shell_`) (Manus, 2025-07-18, fetched) — [Context Engineering for AI Agents](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus)
- Claude Code warns at startup when combined subagent descriptions exceed 15,000 tokens, which shows descriptions of delegates are themselves treated as a context budget (docs, fetched 2026-12-12) — [Claude Code subagents](https://code.claude.com/docs/en/sub-agents)

### Inferences

- For a personal-assistant orchestrator with many unrelated tools, the code-task surface should cost a few hundred tokens of definitions, not thousands. Estimate: at roughly 950 tokens per tool (55K / 58 from the Anthropic example), a five-tool delegate surface is on the order of 5K tokens if written verbosely; tight descriptions should bring that well under 1.5K.
- Code mode pays off when calls are chained and intermediate results are large. Delegating a code task is usually one call plus one result, so code mode adds little there; the bigger win is keeping the result small.
- A default result of status, one-paragraph summary, diff stat, PR link and check results, plus a task id for "give me more", follows directly from the handle/reference pattern above.
- Observation from this session's own tool list (not a web source): the tiny-agents MCP server currently exposes five code tools (`code_start`, `code_status`, `code_send`, `code_list`, `code_models`). That count is already in the range the evidence favors; the open design question is result size and completion delivery, not tool count.

### Gaps

- No source found that measures one tool with an `action` enum versus several separate tools. The enum design is cheaper in definition tokens by construction, but I found no accuracy data either way.
- Cloudflare's later "whole API behind two tools" code-mode work and its token figures: not verified; the fetched post does not contain it.
- Anthropic's "Writing tools for agents" post (response-format verbosity switches, default result caps) was not fetched in this pass.

## Brief and handoff design: what goes in a brief, and who gathers context?

### Takeaway

The best-supported brief has four parts (objective, output format, tool/source guidance, boundaries) plus pointers to files rather than pasted content, and the worker should gather its own repository context. The strongest warnings are about lossy or partial context transfer when agents make decisions in parallel, which is why current practice keeps writes single-threaded per task.

### Cited Findings

- Each subagent brief needs "an objective, an output format, guidance on the tools and sources to use, and clear task boundaries"; vague briefs produced duplicated work (one subagent researched the 2021 chip crisis while two others duplicated 2025 supply-chain searches) and early versions spawned 50 subagents for simple queries (Anthropic, 2025-06-13, fetched) — [Multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system)
- Effort-scaling rules written into the lead prompt: 1 agent with 3-10 tool calls for simple fact-finding; 2-4 subagents with 10-15 calls each for comparisons; 10+ subagents for complex research (2025-06-13, fetched) — [Multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system)
- Cognition's two principles: "Share context, and share full agent traces, not just individual messages" and "Actions carry implicit decisions, and conflicting decisions carry bad results"; passing only the original task to a subagent is not enough because earlier turns shape what the task means (Cognition, Walden Yan, 2025-06-12, fetched) — [Don't Build Multi-Agents](https://cognition.com/blog/dont-build-multi-agents)
- Same post on Claude Code (as of June 2025): subagents did not run in parallel with the main agent and were usually limited to answering a well-defined question, with the benefit that investigative work does not fill the main agent's history (2025-06-12, fetched) — [Don't Build Multi-Agents](https://cognition.com/blog/dont-build-multi-agents)
- Cognition's follow-up: multi-agent works when "writes stay single-threaded" and extra agents add intelligence, not actions; parallel-writer swarms are "mostly a distraction"; preferred shape is "map-reduce-and-manage". Observed manager failure modes: managers are overly prescriptive, assume shared state with children that does not exist, and children do not message back by default. Stated open problem: "How do you transfer context between agents without drowning the receiver?" (Cognition, 2026-04-22, fetched) — [Multi-Agents: What's Actually Working](https://cognition.com/blog/multi-agents-working)
- Amp removed compaction and replaced it with Handoff: compaction is lossy and encourages "stacking summary on top of summary"; Handoff takes a stated goal for the new thread, extracts "what matters for your next task", and produces a draft prompt plus a list of relevant files that the user can edit before sending (Amp, 2025-10-23, fetched) — [Handoff (No More Compaction)](https://ampcode.com/news/handoff)
- Claude Code: a non-fork subagent starts with its own system prompt, the delegation message, CLAUDE.md files, a git status snapshot and listed skills; it does not see the conversation history or files the parent already read. A fork inherits the parent conversation (docs, fetched 2026-12-12) — [Claude Code subagents](https://code.claude.com/docs/en/sub-agents)
- Cursor's swarm work: planners make design decisions themselves rather than delegating them, and must ensure no two delegated subtrees decide the same question (Cursor, 2026-07-20, fetched) — [Agent swarm model economics](https://cursor.com/blog/agent-swarm-model-economics)

### Inferences

- Goal-directed extraction beats summarization: both Amp's handoff and Anthropic's brief list are organized around what the next worker must do, not around what happened so far. A brief template of goal, acceptance criteria ("done means"), constraints and decisions already made, and file/issue pointers fits all four sources.
- The orchestrator should pass decisions and user intent it uniquely holds (the conversation), and leave repository exploration to the worker, which has the checkout and whose exploration tokens never enter the orchestrator. Pasting file contents into a brief pays for them twice.
- Cognition's "managers are overly prescriptive" finding argues for stating outcomes and constraints, not step lists.
- For a personal assistant, one worker per task with one branch satisfies "writes stay single-threaded" without any coordination protocol.

### Gaps

- No controlled study found that measures brief length or brief structure against coding-task success.
- OpenAI Agents SDK handoff semantics (history filters on handoff) and Codex subagent briefing were not checked in this pass.

## Result design: what comes back, and how to keep transcripts out of the orchestrator?

### Takeaway

Return a short structured summary with pointers (PR link, diff stat, check results, task id) and keep the transcript where the worker ran, readable only on request. Sources agree on the pattern, and one warns that even summaries add up when many workers report at once.

### Cited Findings

- Claude Code: each subagent's verbose work stays in its own context window and only the summary returns; the docs warn that detailed results from many subagents can still consume significant context. Transcripts live in separate per-agent files, and a finished subagent can be resumed by id with its full history (docs, fetched 2026-12-12) — [Claude Code subagents](https://code.claude.com/docs/en/sub-agents)
- Artifact pattern: specialized agents write outputs that persist independently and hand "lightweight references back to the coordinator" rather than routing everything through the lead (Anthropic, 2025-06-13, fetched) — [Multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system)
- Intermediate results stay in the execution environment by default and only what is explicitly returned reaches the model (Anthropic, 2025-11-04, fetched) — [Code execution with MCP](https://www.anthropic.com/engineering/code-execution-with-mcp)
- Devin Review sees only the diff, not the coding session; Cognition reports the clean context helps it catch issues the coder missed (Cognition, 2026-04-22, fetched) — [Multi-Agents: What's Actually Working](https://cognition.com/blog/multi-agents-working)
- OpenClaw: sub-agent completions arrive as internal parent-session events and "the parent/requester agent decides whether a user-facing update is needed" (docs, search snippet 2026-12-12) — [OpenClaw sub-agents](https://docs.openclaw.ai/tools/subagents)

### Inferences

- The diff and PR are the durable artifact; the summary is an index into them. A result of roughly 100-300 tokens (status, what changed, diff stat, checks run with pass/fail, PR URL, open questions) is enough for the orchestrator to tell the human and decide the next step. This size is my estimate, not a sourced number.
- Progressive disclosure should be explicit tool calls keyed by task id (for example, failing test output or the full diff), so the cost is paid only when the human asks.
- A resumable worker id makes follow-ups cheap: the correction goes to the worker that already has context, and the orchestrator does not restate anything.

### Gaps

- No published numbers on the ideal summary length or on how often orchestrators need to open the transcript.

## Async completion: push versus polling

### Takeaway

Current practice in Claude Code and OpenClaw is a non-blocking start that returns an id, followed by a completion event pushed into the parent conversation; both tell the agent not to poll. Polling costs a model turn each time, which on a long-lived orchestrator means re-reading the whole prefix.

### Cited Findings

- Claude Code: subagents spawned from the main conversation start in the background by default; "results arrive as a completion notification in a later turn"; Claude waits for that notification before reporting, and if asked earlier says the subagent is still running. Permission prompts from background subagents surface in the main session (docs, fetched 2026-12-12) — [Claude Code subagents](https://code.claude.com/docs/en/sub-agents)
- OpenClaw: `sessions_spawn` is always non-blocking and returns `{ status: "accepted", runId, childSessionKey }`; completion is push-based and the docs say not to poll `sessions_list` or `sessions_history` in a loop to wait; status checks are for debugging or intervention. If the requester cannot be woken, it falls back to a requester-agent handoff. One versioned mirror says announce is best-effort and pending announces are lost if the gateway restarts (docs, search snippet 2026-12-12; wording differs by release) — [OpenClaw sub-agents](https://docs.openclaw.ai/tools/subagents), [announce](https://docs.openclaw.ai/tools/subagents/announce)
- Anthropic's research system (June 2025) ran subagents synchronously and named the async costs: result coordination, state consistency and error propagation (2025-06-13, fetched) — [Multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system)
- Codex cloud median time to decision for its PRs is under one hour, and for Copilot and Devin 13 and 9 hours, which sets the timescale an orchestrator would otherwise poll across (MSR '26 paper, 2026-02-23, fetched) — [When AI Teammates Meet Code Review](https://arxiv.org/html/2602.19441v1)

### Inferences

- Polling cost, estimate: each poll is a full model turn. With a 30K-token orchestrator prefix read from cache at 0.1x, one poll costs about 3K input-token-equivalents plus output; polling every minute for a 20-minute task is about 60K token-equivalents, and if the cache has expired between polls each poll is a 30K write at 1.25x. A single pushed completion costs one turn.
- Because OpenClaw documents announce as best-effort across restarts, a push design needs a durable record of pending completions that is re-delivered on restart, plus a cheap `status` call as the manual fallback. Durable timers suit the "no completion by deadline" case.
- Deliver the completion as a message in the conversation that started the task, so the human sees it without asking and the orchestrator needs no loop.

### Gaps

- No source found with measured token cost of polling loops; the numbers above are my arithmetic.
- Codex cloud and Copilot notification mechanics (webhooks, GitHub events) were not checked in this pass.

## Prompt caching effects on a long-lived orchestrator

### Takeaway

Cache reads cost 2.5% to 10% of input price at Anthropic and 5% to 10% at OpenAI, but any change to tool definitions invalidates everything after it, and a wake after the TTL pays a write premium on the whole prefix. A stable, append-only prefix with a fixed tool list is the main cost lever for an orchestrator that wakes occasionally.

### Cited Findings

- Anthropic multipliers on base input price: 5-minute cache write 1.25x; 1-hour write 2x; read 0.1x, with 0.05x for Opus 5.5 and Sonnet 5.5 and 0.025x for Fable 5.2, Mythos 5.2, Fable 5.1 and Mythos 5.1 (docs, fetched 2026-12-12) — [Anthropic prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- Anthropic prefix order is tools, then system, then messages; changing tool definitions (names, descriptions, parameters) invalidates all three levels; changing `tool_choice` invalidates only messages; thinking-parameter changes invalidate messages. Reads refresh the TTL at no cost. Maximum 4 explicit breakpoints, 20-block lookback; minimum cacheable length is 512 to 4,096 tokens depending on model (docs, fetched 2026-12-12) — [Anthropic prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- OpenAI, GPT-5.6 and later: reads 0.1x (0.05x on five GPT-6.x models); writes 1.25x for the default 30-minute lifetime or 2.5x for 12 hours (Responses API); 1,024-token minimum. Earlier models: model-specific cached rate, no write charge, `in_memory` retention of about 5-10 minutes of inactivity up to one hour, or `24h` extended retention (docs, fetched 2026-12-12) — [OpenAI prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching)
- OpenAI stability rules: keep model, tool definitions and their ordering, `parallel_tool_calls`, output format and reasoning effort unchanged; append rather than rewrite; restrict tools with `tool_choice` or `allowed_tools` instead of removing definitions. Worked figure: ten requests cost 2.15x of one uncached input with caching versus 10x without (docs, fetched 2026-12-12) — [OpenAI prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching)
- Manus: KV-cache hit rate is "the single most important metric" for a production agent; input-to-output ratio about 100:1; a one-token prefix difference invalidates from that point; no second-precision timestamps at the start of the system prompt; deterministic JSON key order; mask tools rather than add or remove them mid-run (Manus, 2025-07-18, fetched) — [Context Engineering for AI Agents](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus)
- Google Gemini implicit caching is on by default for 2.5 models (launched May 2025 with a claimed 75% saving) and hits are not guaranteed (search snippets) — [TechCrunch, 2025-05-08](https://techcrunch.com/2025/05/08/google-launches-implicit-caching-to-make-accessing-its-latest-ai-models-cheaper/), [Simon Willison, 2025-05-09](https://simonwillison.net/2025/May/9/gemini-implicit-caching)

### Inferences

- Estimate for an orchestrator woken by a task completion: if the wake lands inside the TTL, the prefix is read at 0.025x-0.1x; if outside, it is written at 1.25x (Anthropic 5-minute) or 2x (1-hour). A 1-hour write costs 0.75x more than a 5-minute write, so it pays for itself if it converts even one later miss into a hit. Coding tasks often take longer than 5 minutes, so the 1-hour TTL (or OpenAI's 12-hour option) fits completion wake-ups better.
- Deferred tool loading and caching interact: loading a tool definition into the tools block mid-conversation changes the prefix. Keep the code-task tools permanently in the stable set rather than behind tool search. This is my reading of the invalidation table, not a statement from the docs.
- Short results and pushed completions also keep the cached prefix growing slowly, which lowers every later turn.

### Gaps

- Gemini late-2026 cached-token rates and minimums: only third-party blog figures found (5%-10% of input, model names I could not confirm). Treat as unverified; check Google's pricing page.
- The Anthropic page was read only to character 100,000 of 156,791; later sections were not read.

## Quality without friction: what actually raises merge rate and lowers rework?

### Takeaway

Published data points the same way: small, focused PRs that get a real review loop merge; large PRs, churn during review, design disagreement and incomplete solutions do not. An independent reviewer with clean context catches real bugs. Added tests alone did not predict merging once other factors were controlled.

### Cited Findings

- 33,596 agent-authored PRs across 2,807 repositories (AIDev popular subset): 71.5% merged, 21.6% closed unmerged, 6.9% open. Merge rate by agent: Codex 82.6%, Devin 53.8%, Copilot 43.0% (MSR '26, 2026-02-23, fetched) — [When AI Teammates Meet Code Review](https://arxiv.org/html/2602.19441v1)
- Same study, regression: reviewer engagement is the strongest positive correlate of merging; larger changes (lines and files) are less likely to merge; force pushes during review lower merge likelihood; test additions and commit counts had no significant independent effect. Qualitative sample of 60: "actionable review loop" in 32 PRs (30 merged); design disagreement 10, incomplete solution 7, process/policy 3, failing CI 2, all unmerged (2026-02-23, fetched) — [When AI Teammates Meet Code Review](https://arxiv.org/html/2602.19441v1)
- Other AIDev analyses give different per-agent rates under different filters: Devin 61.6%, Codex 77.9%, Copilot 68.0%, Cursor 74.5% in one; Codex 0.83 and Copilot 0.45 in another. The Copilot figures conflict across papers (search snippets) — [arXiv 2602.08915](https://arxiv.org/html/2602.08915v1), [arXiv 2602.02345](https://arxiv.org/html/2602.02345v1)
- The original AIDev paper (456,000+ agent PRs) says agents are often faster than humans but their PRs are accepted less often (search snippet) — [arXiv 2507.15003](https://arxiv.org/html/2507.15003v1)
- Devin Review catches an average of 2 bugs per Devin-written PR, about 58% severe (logic errors, missing edge cases, security); it works best with no shared context, seeing only the diff; a bridge lets the coder filter reviewer findings against user instructions and scope to prevent looping and out-of-scope work (Cognition, vendor-reported, 2026-04-22, fetched) — [Multi-Agents: What's Actually Working](https://cognition.com/blog/multi-agents-working)
- OpenAI's harness-engineering account: early progress lagged because the environment was underspecified, not because of model capability; the team made UI, logs and metrics legible to the agent per task so it could reproduce bugs and check fixes, and moved most review to agent-to-agent (OpenAI, 2026-02-11, search snippet, self-reported) — [Harness engineering](https://openai.com/index/harness-engineering/)
- Cursor's harness comparison: at a four-hour cutoff the new harness scored 73%-85% against 11%-77% for the old one across model mixes, so harness design moved results more than model choice in that experiment (Cursor, 2026-07-20, fetched) — [Agent swarm model economics](https://cursor.com/blog/agent-swarm-model-economics)
- Multi-agent failure taxonomy (MAST): 14 failure modes in 3 categories (specification issues, inter-agent misalignment, task verification), from 1,600+ annotated traces across 7 frameworks, annotator kappa 0.88 (NeurIPS 2025, search snippet) — [Why Do Multi-Agent LLM Systems Fail?](https://arxiv.org/abs/2503.13657)

### Inferences

- The lowest-friction quality stack consistent with the data: one task equals one small PR; the worker must run the repository's own gate and report command and outcome before it may say "done"; an independent reviewer sees only the diff plus the brief; the human reviews the PR, not the transcript.
- Because design disagreement and incomplete solutions account for most unmerged PRs in the qualitative sample (17 of 30), a short check of intent before work starts is worth it for ambiguous or large tasks, and not for small well-specified ones. That is the evidence-based version of "plan-approve-execute only when needed".
- "Tests added" is not evidence of quality by itself; "the existing gate passed, here is the output" is closer to what reviewers act on.
- Cap review-fix loops and scope them to the brief, as Cognition does, or the reviewer becomes a source of runaway cost.

### Gaps

- No vendor-published merge-rate data from Cursor, GitHub Copilot coding agent or Amp was gathered in this pass.
- I found no study isolating the effect of plan approval or of CI auto-fix loops on merge rate.
- MAST per-category percentages are only in the paper's figure and were not retrieved.

## Project memory: AGENTS.md, setup scripts, cached environments

### Takeaway

Context files help agents follow repo rules but the one rigorous study found no gain in task success and over 20% higher inference cost, so they should be short and point elsewhere. Cached environments are standard (Codex caches container state for up to 12 hours), but I found no published figure for how much time or money they save.

### Cited Findings

- "Evaluating AGENTS.md" (Gloaguen et al., ETH; arXiv 2026-02-12): across several agents and models, context files gave no improvement in task success (v1 abstract says they tended to reduce it) and raised inference cost by over 20%; agents do follow the instructions and explore more broadly; the authors recommend human-written files state only minimal requirements. Benchmark reportedly 138 issues across 12 Python repos with developer-written files (search snippet; versions differ in wording) — [arXiv 2602.11988](https://arxiv.org/abs/2602.11988)
- OpenAI harness engineering: a single large AGENTS.md drifted and was hard to verify, so the team cut it to about 100 lines as a map into a structured `docs/` directory; when everything is flagged important, agents pattern-match locally (OpenAI, 2026-02-11, search snippet) — [Harness engineering](https://openai.com/index/harness-engineering/)
- Codex cloud: the setup script runs once and the resulting container state is cached for up to 12 hours; on resume Codex checks out the task branch and can run a maintenance script; the cache is invalidated when the setup script, maintenance script, environment variables or secrets change; setup runs in a separate shell so `export` does not persist (docs, search snippet 2026-12-12) — [Codex cloud environments](https://developers.openai.com/codex/cloud/environments)
- GitHub Copilot coding agent: environment is prepared by `.github/workflows/copilot-setup-steps.yml`; if a setup step fails, Copilot skips the rest and starts with the current state (docs, search snippet 2026-12-12) — [Customize the agent environment](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/coding-agent/customize-the-agent-environment)
- Claude Code subagents load CLAUDE.md automatically (except built-in Explore, Plan and web-fetch agents), so repo rules reach workers without the orchestrator restating them (docs, fetched 2026-12-12) — [Claude Code subagents](https://code.claude.com/docs/en/sub-agents)

### Inferences

- Project memory belongs to the worker and the repo, not the orchestrator's context. The orchestrator needs only a project handle and at most a line or two per project.
- Keep the repo file short and move rules into checks whose failure messages name the fix. This repository's own AGENTS.md already follows that pattern ("Checks carry the rules").
- A per-project record of setup and verify commands, plus a warm environment, removes re-exploration and re-install from each task. The saving is plausible but unquantified in sources.

### Gaps

- No published measurement of time or tokens saved by cached environments or snapshots.
- Whether Copilot caches setup state between runs was not established.

## Model routing: cheap orchestrator and strong worker, or the reverse?

### Takeaway

For decomposing large work, the evidence favors a strong planner with cheaper workers, because workers consume 69% to over 90% of tokens. A weak primary agent that must decide when to ask a stronger one underperformed. No source measured a thin chat orchestrator that only relays to a single worker.

### Cited Findings

- Cursor swarm runs: workers used at least 69% of tokens in every run and over 90% in most. Total cost ranged from $1,339 (Opus 4.8 planner with Composer 2.5 workers) to $10,565 (GPT-5.5 for both); the worker fleet cost $411 in the hybrid versus $9,373 for GPT-5.5 workers; in the hybrid the planner used a small share of tokens but about two-thirds of cost. Quality was reported as similar across mixes, and every new-harness configuration eventually passed 100% of the suite (Cursor, vendor-reported single project, 2026-07-20, fetched) — [Agent swarm model economics](https://cursor.com/blog/agent-swarm-model-economics)
- Cognition "smart friend": a fast cheap primary (SWE-1.5, about 950 tokens/sec) with Sonnet 4.5 as advisor failed because the gap was "too wide" for the primary to know when to escalate; pairing strong frontier models gave gains on the hardest tasks; mitigations include forcing at least one advisor call and fixed escalation rules (Cognition, 2026-04-22, fetched) — [Multi-Agents: What's Actually Working](https://cognition.com/blog/multi-agents-working)
- Anthropic research system: Opus 4 lead with Sonnet 4 subagents beat single-agent Opus 4 by 90.2% on an internal research eval; agents use about 4x the tokens of chat and multi-agent about 15x; token usage alone explains about 80% of performance variance on BrowseComp (Anthropic, 2025-06-13, fetched) — [Multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system)
- Claude Code: model is selectable per subagent and per invocation; routing all subagents to Haiku is a documented cost control; a subagent's context window is that of its own model (docs, fetched 2026-12-12) — [Claude Code subagents](https://code.claude.com/docs/en/sub-agents)
- Earlier Cursor work found different models suit different roles in long-running runs (Cursor, January 2026, search snippet) — [Scaling long-running autonomous coding](https://cursor.com/blog/scaling-agents)

### Inferences

- Judgment should sit where decisions are made. If the orchestrator writes the brief and decides "done", it needs a capable model, though its token volume is small when results are compact. The worker is where token spend concentrates, so worker model choice per task is the main cost dial.
- A reasonable default from this evidence: capable orchestrator on a cached prefix, worker model chosen by task difficulty, and a fixed rule for when to use the strongest worker (rather than letting a weak model decide to escalate).

### Gaps

- Amp's oracle/subagent model split was not fetched in this pass; no finding recorded.
- Cursor and Anthropic figures come from swarm and research settings, not from single-task delegation by a chat assistant.

## Failure modes and mitigations

### Takeaway

Documented failures cluster around unclear specification, parallel writers colliding, workers not reporting back, and lost completion events. The mitigations with evidence are single-writer isolation per task, explicit decision ownership, forced reporting, and durable completion delivery; budgets and idempotency keys are sound practice but I found no measurements for them.

### Cited Findings

- Conflicting parallel edits: Cursor's old harness produced over 70,000 merge conflicts before being paused, with one file hit 7,771 times by 1,173 agents; the new harness had fewer than 1,000 conflicts in four hours and 47 on the hottest file. An earlier integrator role created more bottlenecks than it removed (Cursor, 2026-07-20, fetched; integrator point from search snippet) — [Agent swarm model economics](https://cursor.com/blog/agent-swarm-model-economics)
- Earlier Cursor experiments: flat peer coordination failed on locking bottlenecks and risk-averse agents; a judge decides whether to continue at the end of each cycle and the next iteration starts fresh to counter drift (Cursor, January 2026, search snippet via secondary summaries) — [Scaling long-running autonomous coding](https://cursor.com/blog/scaling-agents)
- Workers not reporting and false shared-state assumptions: "children don't write messages back to managers by default"; managers assume shared state that does not exist (Cognition, 2026-04-22, fetched) — [Multi-Agents: What's Actually Working](https://cognition.com/blog/multi-agents-working)
- Over-spawning and duplicate work from vague briefs: 50 subagents for simple queries; duplicated searches (Anthropic, 2025-06-13, fetched) — [Multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system)
- Lost completions: OpenClaw announce is described as best-effort in one docs version, with pending announces lost on gateway restart, and a fallback handoff when the requester cannot be woken (docs, search snippet) — [OpenClaw sub-agents](https://docs.openclaw.ai/tools/subagents)
- Isolation and limits in Claude Code: `isolation: worktree` gives a subagent its own copy of the repo, branched from the default branch rather than the parent's HEAD; nesting defaults to three layers; default concurrency of at least 20; background subagents' permission prompts surface in the main session (docs, fetched 2026-12-12) — [Claude Code subagents](https://code.claude.com/docs/en/sub-agents)
- Churn during review predicts rejection: force pushes lower merge likelihood; "coordination break" and "incomplete solution" PRs in the qualitative sample were all unmerged (2026-02-23, fetched) — [When AI Teammates Meet Code Review](https://arxiv.org/html/2602.19441v1)
- Taxonomy: specification issues, inter-agent misalignment and task verification are the three failure categories across 1,600+ traces (search snippet) — [Why Do Multi-Agent LLM Systems Fail?](https://arxiv.org/abs/2503.13657)

### Inferences

- Mapping to mitigations: lost task, durable task record plus re-delivery and a deadline timer; duplicate task, an idempotency key on start and an "already running for this goal" check; runaway cost, per-task token or time budget and a cap on review-fix rounds; unanswered worker question, a distinct "needs input" state pushed to the conversation like a completion, with a timeout that parks the task; conflicting edits, branch or worktree per task and one writer per branch.
- Worker questions should travel the same push channel as completions, so there is one wake path to make reliable.

### Gaps

- No published incident rates for lost or duplicated agent tasks, and no measured effect of budgets or idempotency keys; these mitigations rest on general distributed-systems practice.
