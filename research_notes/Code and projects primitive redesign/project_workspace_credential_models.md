# Project, workspace and credential models in coding-agent products (state as of 2026-12-12)

Reading notes for the report writer:

- All pages were fetched or searched on 2026-12-12. "(snippet)" marks a claim taken from a search-result summary and not from a full page fetch; treat those as less certain.
- Three vendor doc sites redirected to new hosts on the fetch date. I report what the pages say and did not verify the corporate story behind the redirects:
  - `cursor.com/docs/cloud-agent` redirects (308) to `docs.grok.com/build/agents-window/cloud-agent`, where the product is called "Grok Build Cloud Agents" but still uses `.cursor/environment.json`.
  - `developers.openai.com/codex/...` redirects (308) to `learn.chatgpt.com/docs/...`.
  - `docs.superset.sh` redirects (308) to `docs.paradev.com`; the page says the product was renamed from Superset to Paradev.
- Products not covered by a primary source are listed under Gaps, not filled from memory.

## 1. Project / environment definitions: how per-repo setup is defined, minimum schema, auto-detection

### Takeaway

Every product converges on the same small record: a repo (or repo group), a setup script whose disk result is cached as a snapshot, a per-start script, plain env vars, secrets kept in a separate store, and a network policy. The 2026 trend is that the agent proposes this record itself on first run and a human approves it, with the result saved either in the vendor's settings or as a file in the repo.

### Cited Findings

Cloud products

- Codex cloud (page is labelled legacy but still current for Code Review, Linear and GitHub integrations): an environment has a setup script, an optional maintenance script that runs "when a cached container is resumed", env vars, secrets and an internet-access setting. The default image is `universal`; runtime versions can be pinned. — [Codex cloud environment](https://learn.chatgpt.com/docs/environments/cloud-environment)
- Codex auto-setup: Codex "can install dependencies for npm, yarn, pnpm, pip, pipenv, and poetry" without a script; a manual script covers the rest. If the repo has an AGENTS.md, "the agent uses it to find project-specific lint and test commands." — [Codex cloud environment](https://learn.chatgpt.com/docs/environments/cloud-environment)
- Codex secrets vs env vars: env vars are set for the whole run; secrets "are only available to setup scripts" and are removed before the agent phase. — [Codex cloud environment](https://learn.chatgpt.com/docs/environments/cloud-environment)
- Codex caching: "Codex caches container state for up to 12 hours." The cache is invalidated when the setup script, maintenance script, env vars or secrets change; on Business and Enterprise the cache is shared by all users of the environment. — [Codex cloud environment](https://learn.chatgpt.com/docs/environments/cloud-environment)
- Codex network: setup scripts have internet; "Agent internet access is off by default"; all outbound traffic goes through an HTTP/HTTPS proxy. — [Codex cloud environment](https://learn.chatgpt.com/docs/environments/cloud-environment)
- Claude Code cloud: a cloud environment is "the saved configuration that controls network access, environment variables, and setup scripts"; it also stores network secrets. The Default environment has Limited network access and "defines no environment variables or setup script". — [Claude Code cloud sessions](https://code.claude.com/docs/en/claude-code-on-the-web); [Cloud environments](https://code.claude.com/docs/en/cloud-environments.md)
- Claude Code setup script and cache: the script "runs when a new cloud session starts, before Claude Code launches". When it finishes "within roughly five minutes, Anthropic snapshots the filesystem and reuses that snapshot as the starting point for later sessions"; longer scripts are not cached. The cache "expires, after roughly two days" and is rebuilt when the script or allowed hosts change. "The cache stores files only, not running processes." — [Cloud environments](https://code.claude.com/docs/en/cloud-environments.md)
- Claude Code splits machine setup from project setup: "Use a setup script to provision the VM itself ... Use a SessionStart hook for project setup that should run everywhere, cloud and local, like `npm install`." The hook lives in the repo's `.claude/settings.json` and runs on every start and resume. — [Cloud environments](https://code.claude.com/docs/en/cloud-environments.md)
- Claude Code env vars are not secret: "Anyone who uses the environment can read its environment variables and setup script." Keys go in network secrets instead. — [Cloud environments](https://code.claude.com/docs/en/cloud-environments.md)
- Claude Code network levels are None, Limited (default allowlist of registries, GitHub and cloud SDKs, plus listed domains) and Full. VM size is 4 vCPUs, 16 GB RAM, 30 GB disk. The base image cannot be replaced; other images run alongside through `docker compose`. — [Cloud environments](https://code.claude.com/docs/en/cloud-environments.md)
- Cursor cloud agents (documented on the fetch date as "Grok Build Cloud Agents"): three ways to define an environment: "agent-led setup, a saved snapshot, or a Dockerfile in `.cursor/environment.json`". An environment includes "cloned repos, installed dependencies, secrets, startup commands, and network access." — [Cloud agent docs](https://docs.grok.com/build/agents-window/cloud-agent)
- `.cursor/environment.json` fields named in the setup page: `baseInstall` (system packages, full Builds only), `install` (repo bootstrap, every Build after clone), `start` (services at agent start), `terminals` (shared tmux processes, after `start`), `build` (Dockerfile base), `image`, `snapshot`, `repositoryDependencies` (extra repos given git credentials without cloning) and `clone` (`depth`, `shallowSince`, `singleBranch`, `filter`, `bundleUri` and more). No `ports` key is documented. — [Cloud agent setup](https://docs.grok.com/build/agents-window/cloud-agent/setup.md)
- Cursor Builds: Builds run in the background; agents start from the active Build and keep using the last good one when a Build fails. Builds persist disk state only, and scripts must be idempotent because they may run on earlier disk state. — [Cloud agent setup](https://docs.grok.com/build/agents-window/cloud-agent/setup.md)
- Cursor agent-led setup: the setup agent proposes a base image and scripts, writes them to `.cursor/environment.json`, verifies them, and the user reviews and saves; saving starts a Build. — [Cloud agent setup](https://docs.grok.com/build/agents-window/cloud-agent/setup.md)
- Cursor secrets: added in the dashboard, scoped to workspace or team, injected when an agent starts; agents started from shared surfaces run under a team service account so personal secrets stay off the machine. Snapshots will capture `.env.local` files if present. — [Cloud agent docs](https://docs.grok.com/build/agents-window/cloud-agent)
- Devin: the default path is that Devin explores the repo, proposes a blueprint as suggestion cards, the user approves, and "Devin runs a build from the approved blueprint and produces the snapshot that every session boots from." "Devin can infer tools and dependencies from your repository, but it cannot discover your credentials." — [Devin repo setup](https://docs.devin.ai/onboard-devin/repo-setup)
- Devin blueprint schema (YAML, optionally `.devin/blueprint.yaml` in the repo): `initialize` (build only, saved in snapshot), `maintenance` (run at build, surfaced to the agent at session start, "not auto-executed at session start"), `knowledge` (name and contents entries such as the lint command, loaded into context), `post-build`, and `clone` (`ref`, `path`, `filter`, submodules, LFS). Blueprints are layered: enterprise, organization, repository. — [Devin blueprints](https://docs.devin.ai/onboard-devin/environment/blueprints)
- Devin builds: triggered by saving a blueprint, adding a repo or secret, a manual click, a periodic refresh "roughly every 24 hours", a Devin suggestion or an opt-in push to the default branch. One active snapshot per organization per platform. Secrets are removed before the snapshot is saved, but a value written to a file during `initialize` persists. — [Devin blueprints](https://docs.devin.ai/onboard-devin/environment/blueprints)
- Jules: each task runs in "a secure, short-lived virtual machine (VM)". For simple repos Jules works out setup itself and reads agents.md or readme.md "for hints to setup an environment on the fly". For complex ones the user enters an "Initial Setup" script; "Run and Snapshot" saves a snapshot that "will be used for future Jules tasks started from this repository." — [Jules environment](https://jules.google/docs/environment/)
- GitHub Copilot cloud agent: setup is a workflow file at `.github/workflows/copilot-setup-steps.yml` with a single job that "MUST be called `copilot-setup-steps`". Only `steps`, `permissions`, `runs-on`, `services`, `snapshot` and `timeout-minutes` (max 59) are honoured. It takes effect only on the default branch. A failing step does not abort: remaining steps are skipped and the agent starts from the current state. It applies only to sessions on GitHub Actions, not to cloud sandbox sessions. — [Customize the agent environment](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/coding-agent/customize-the-agent-environment)
- Dev containers: the spec separates lifecycle stages the same way. `onCreateCommand` runs on first start and "typically lacks user-scoped assets or secrets"; `updateContentCommand` is the prebuild refresh step that cloud services "periodically execute ... to refresh cached or prebuilt containers"; `postCreateCommand` runs after the container is assigned to a user and can use user secrets; `postStartCommand` runs "each time the container is successfully started". Also `forwardPorts`, `portsAttributes`, `containerEnv`, `remoteEnv`, `features`, `hostRequirements`. — [devcontainer.json reference](https://containers.dev/implementors/json_reference/)
- Ona (formerly Gitpod): environments are defined by `devcontainer.json` plus an automations file (tasks and services); runners in the customer's cloud account "provision environments, clone code, inject secrets, and run agents". Sources disagree on the automations file name (`.ona/automations.yaml` vs `automations.yml` vs `.ona/config.yaml`). (snippet) — [Ona workshop lab 2](https://ona.com/docs/workshops/lab-2-configuration); [Coder migration guide](https://coder.com/docs/install/plan/migrate/ona/)

Local worktree managers

- Conductor: per-repo Setup script (runs "After Conductor creates a workspace"), Actions/run commands and an Archive script (runs "Before Conductor archives a workspace"). Scripts get `CONDUCTOR_WORKSPACE_PATH`, `CONDUCTOR_ROOT_PATH`, `CONDUCTOR_WORKSPACE_NAME` and `CONDUCTOR_PORT`. A separate "Files to copy" setting carries gitignored files such as `.env.local`. — [Conductor scripts](https://www.conductor.build/docs/reference/scripts)
- Conductor has moved away from `conductor.json`: settings are now stored on the Mac and in `.conductor/settings.toml`; `conductor.json` "fills in values the settings files don't set", is imported once, and is not read afterwards. — [Conductor settings](https://www.conductor.build/docs/core/conductor-json)
- Paradev (renamed from Superset): `.paradev/config.json` (legacy `.superset/`) with `setup`, `teardown`, `run` and `cwd`. Env vars `SUPERSET_ROOT_PATH`, `SUPERSET_WORKSPACE_NAME`, `SUPERSET_WORKSPACE_PATH`. Precedence: user override in `~/.paradev/projects/<repo-path>/config.json`, then worktree config, then repo config; `config.local.json` adds `before`/`after` steps. — [Paradev setup and teardown scripts](https://docs.paradev.com/setup-teardown-scripts)
- Vibe Kanban: per-repository Setup script ("before the coding agent starts working"), Dev server script (must print its URL so the preview panel detects it) and Cleanup script ("when a workspace closes"); a repo is registered as a display name plus a local path. — [Vibe Kanban projects and repositories](https://vibekanban.com/docs/settings/projects-repositories.md)
- Codex app (local): config lives in a `.codex` folder at the project root and can be committed; setup scripts "run automatically when Codex creates a new worktree at the start of a new thread", with per-OS overrides; Actions are reusable commands such as a dev server. (snippet) — [Codex local environments](https://learn.chatgpt.com/docs/environments/local-environment)
- T3 Code: project scripts are set in the UI; a script can be flagged to run automatically when a new worktree is created (default false). (snippet, from a docs mirror) — [T3 Code project scripts](https://www.mintlify.com/pingdotgg/t3code/configuration/project-scripts)
- Claude Code local: no setup-script file; a `.worktreeinclude` file (gitignore syntax) copies gitignored files such as `.env` into each new worktree, and dependency install is left to the agent or a SessionStart hook. — [Claude Code worktrees](https://code.claude.com/docs/en/worktrees.md)

### Inferences

- Minimum useful schema, as the intersection of the above: (1) repo identity (URL, default branch, optional subdirectory); (2) `setup` command(s) whose disk result is cached; (3) `start` command(s) run on every boot, since caches hold files and not processes; (4) optional `teardown`; (5) plain env vars; (6) secret references by name, with values held elsewhere; (7) network policy (off, allowlist, full); (8) optional `run`/preview command and port. Everything else (base image, clone depth, layering) is an optimisation.
- The build-time vs start-time split is universal (Codex setup/maintenance, Cursor install/start, Devin initialize/maintenance, devcontainer onCreate/postStart, Claude setup script/SessionStart hook). A schema with one script will have to be split later.
- Secrets and snapshots conflict: three vendors document that a secret present at build can end up baked into the snapshot (Devin, Cursor `.env.local`) or must be stripped (Codex). The safe rule is that build-time setup gets no long-lived secrets.
- "Learned setup" is now the default onboarding at Cursor and Devin and partly at Jules and Codex. The common shape is: agent explores, proposes, a human approves, the result is saved, a build verifies it. None of the sources describes saving silently without review.
- Two storage places compete: vendor settings (Codex, Claude, Jules, Conductor) and a file in the repo (Cursor, Devin optional, Copilot, Paradev, devcontainer). Repo files travel with the code but only take effect from the default branch (stated by Copilot; reported for Cursor).
- AGENTS.md doubles as the cheapest project definition: Codex and Jules both read it for lint, test and setup hints, so a product can start with zero config when the file exists.

### Gaps

- Current non-legacy Codex "Cloud environments" guide (`/codex/environments/cloud-environments`) was not fetched; the facts above are from the page labelled legacy.
- Amp: no source found on project or environment definitions.
- Sculptor: only container-per-agent behaviour found (section 2); no setup-script schema found.
- Nimbalyst (successor to Crystal): setup-script details not fetched.
- Copilot: how variables and secrets reach the agent (the "Agents" secrets settings) is on a linked page that was not fetched.
- Ona: no primary reference page for the automations schema was fetched.

## 2. Workspace isolation: worktrees, clones, containers/VMs, copy-on-write snapshots

### Takeaway

Local tools use one git worktree per task; cloud products use one VM or container per task started from a cached snapshot. Worktrees isolate tracked files only, so ports, databases, gitignored files and dependencies need explicit handling, which is why every worktree tool grew setup scripts, file-copy lists and per-workspace port variables.

### Cited Findings

Worktree per task

- Claude Code creates worktrees under `.claude/worktrees/<name>/` on a new branch `worktree-<name>`, from the remote default branch by default (`worktree.baseRef` "fresh") or from local HEAD ("head"). — [Claude Code worktrees](https://code.claude.com/docs/en/worktrees.md)
- A worktree shares the repository's `.git` directory with the main checkout, so git commands in any worktree write to the shared store; with sandboxing this can produce `index.lock` errors. Permission approvals and project-scope plugins are also shared. — [Claude Code worktrees](https://code.claude.com/docs/en/worktrees.md)
- Worktree isolation is not a security boundary: Claude Code blocks edits and git redirects into the main checkout, but "A command can still reach the main checkout" by writing files with `cp` or from inside a script. — [Claude Code worktrees](https://code.claude.com/docs/en/worktrees.md)
- Repo-local git config is an attack surface in shared stores: Claude Code skips the repository's own filter drivers when creating a worktree "because a filter driver is a shell command, and anything that can write to the repository, including Claude, could have put one there." — [Claude Code worktrees](https://code.claude.com/docs/en/worktrees.md)
- Ports: Conductor "allocates ten ports to each workspace: `CONDUCTOR_PORT` through `CONDUCTOR_PORT+9`" and offers a Nonconcurrent run mode in which "Starting an action stops actions running in the repository's other workspaces." — [Conductor scripts](https://www.conductor.build/docs/reference/scripts)
- Disk: Vibe Kanban stores worktrees in the system temp directory by default (`/var/tmp/vibe-kanban/worktrees` on Linux), warns that "Archived workspaces still consume disk space", and suggests cleanup scripts to remove `node_modules`, `target/` or `build/`. — [Vibe Kanban managing workspaces](https://vibekanban.com/docs/workspaces/managing-workspaces.md)
- Databases and containers: Paradev's example setup runs `docker-compose up -d` and migrations, with `docker-compose down -v` in teardown. — [Paradev setup and teardown scripts](https://docs.paradev.com/setup-teardown-scripts)
- Community write-ups list what a worktree does not isolate: "node_modules, database names, Redis databases, ports, tmp/ and PID files, logs"; a copied `.env` "points every worktree at the same database"; symlinking `node_modules` across worktrees removes the isolation; the recommended fix is a per-task port, database and Compose project name, sharing the package download cache and not the installed tree. (snippets, secondary sources) — [Upsun](https://developer.upsun.com/posts/ai/git-worktrees-for-parallel-ai-coding-agents); [sawinyh.com](https://sawinyh.com/blog/claude-code-worktrees-one-agent-per-checkout/); [dev.to](https://dev.to/rohansx/every-ai-agent-tool-creates-git-worktrees-none-of-them-make-worktrees-actually-work-3ae9)

Container or VM per task

- Sculptor: each agent runs in a dedicated container with a copy of the project, its own file system and a git branch; Pairing Mode checks out the agent's branch locally and mirrors files both ways. (snippet) — [Sculptor pairing mode](https://docs.imbue.com/features/pairing-mode)
- Jules: a short-lived VM per task. — [Jules environment](https://jules.google/docs/environment/)
- Devin: "Each session boots a fresh copy of the snapshot. When the session ends, all changes are discarded." Latest code is pulled at session start. — [Devin blueprints](https://docs.devin.ai/onboard-devin/environment/blueprints)
- Codex cloud: a container per task; on a cache miss it clones, runs setup and caches; on resume it checks out the task's branch and runs the maintenance script. — [Codex cloud environment](https://learn.chatgpt.com/docs/environments/cloud-environment)
- Claude Code cloud: one VM per session started from the environment's filesystem snapshot. — [Cloud environments](https://code.claude.com/docs/en/cloud-environments.md)
- Copilot: GitHub Actions sessions are capped at "a maximum execution time of 59 minutes"; cloud sandbox sessions "can be shared and resumed across clients". — [About Copilot cloud agent](https://docs.github.com/en/copilot/concepts/agents/coding-agent/about-coding-agent)

Copy-on-write snapshots and persistent VMs

- Sprites (Fly.io): "full Linux computers designed for agents, not sandboxes", each with a persistent 100 GB volume billed by use, its own HTTPS URL, and checkpoints that take "about a second", are copy-on-write and capture the whole writable filesystem but not running processes. — [Sprites](https://fly.io/sprites/)
- exe.dev: persistent Linux VMs on local NVMe created with `ssh exe.dev new`; `cp my-vm my-vm-copy` clones a VM and the copy inherits the egress policy; all VMs share one paid CPU/RAM pool ("you pay for underlying resources, not per VM"). — [exe.dev docs](https://exe.dev/docs/all)
- Startup latency figures are mostly vendor claims and conflict: Daytona advertises sub-90 ms creation while one test measured 742 ms create and 1254 ms resume; E2B is cited at about 150 ms by one source and 300 to 500 ms by another; Modal claims sub-second; one benchmark found an E2B snapshot with 2 GiB in use restores in 1.13 s but reading the 2 GiB back takes 99.3 s. (snippets, secondary sources; unverified) — [aimultiple benchmark](https://aimultiple.com/ai-agent-sandbox); [Upstash comparison](https://upstash.com/blog/ai-agent-sandbox-providers-compared-2026); [Superagent benchmark](https://www.superagent.sh/blog/ai-code-sandbox-benchmark-2026)

### Inferences

- The choice follows the trust boundary, not preference. Worktrees are fast and cheap but share the host, the git store and credentials, so they suit an owner's own trusted machine. A VM per task is needed once the agent runs with broad permissions or untrusted input.
- A combined shape is visible in several products and fits an owner's sandbox VM: one long-lived warm checkout per project (kept fetched, used as the snapshot or worktree base) plus one cheap disposable workspace per task (worktree inside the VM, or a VM cloned from the snapshot).
- Snapshot "restore time" understates real latency: lazy page-in (the 99.3 s read figure) and the per-start script both add to it. Measure time to first passing test command, not time to boot.
- Filesystem snapshots never capture running processes (stated by Claude, Cursor, Sprites), so databases and dev servers always need a start step.
- A shared git object store means one workspace can affect another through hooks, config and filter drivers. If tasks may process untrusted content, prefer a full clone (or a clone with `--reference` made read-only) over a shared-store worktree.

### Gaps

- No primary-source numbers were collected for E2B, Daytona, Modal, Morph or Cloudflare Sandbox start and fork latency; the figures above are secondary and conflict.
- Nothing found on reflink or APFS clone copies of `node_modules` as a worktree speed-up.
- Sprites wake latency is not stated numerically on the page; restore time is not given.
- exe.dev boot time and idle behaviour were not in the portion of the docs read.
- Instabox-like providers: no public documentation was researched.
- Where Conductor and Paradev store worktrees, and their default paths, were not on the fetched pages.

## 3. Branch and PR conventions

### Takeaway

The universal mapping is one task to one new branch to at most one pull request, with the agent's branch namespaced by a product prefix and follow-up messages adding commits to the same branch. The pull request is the durable, reviewable record; the conversation and VM are treated as disposable.

### Cited Findings

- Copilot: "a new `copilot/` branch is created for Copilot, and the agent can only push to that branch." It "can only work on one branch at a time and can open one pull request per task." — [Copilot risks and mitigations](https://docs.github.com/en/copilot/concepts/agents/cloud-agent/risks-and-mitigations); [About Copilot cloud agent](https://docs.github.com/en/copilot/concepts/agents/coding-agent/about-coding-agent)
- Copilot review rules: draft pull requests "must be reviewed and merged by a human"; the requester cannot approve their own Copilot PR; workflows "are not triggered until Copilot cloud agent's code is reviewed"; commits are authored by Copilot with the requester as co-author. — [Copilot risks and mitigations](https://docs.github.com/en/copilot/concepts/agents/cloud-agent/risks-and-mitigations)
- Claude Code Projects: a cloud thread "works on a new branch, started from the repository's default branch", "opens [a PR] when you ask, and can open one on its own for a bug fix or another concrete change", then watches it with auto-fix: "pushes fixes when CI fails, addresses review comments". — [Claude Code Projects](https://code.claude.com/docs/en/claude-projects.md)
- Claude Code Projects routes follow-ups: "New work goes to a new thread or to a thread already working in that area, and Claude tells you which." Threads are marked Resolved "automatically after a week with no activity" or once the PR is merged. — [Claude Code Projects](https://code.claude.com/docs/en/claude-projects.md)
- Claude Code auto-fix cannot see merge conflicts: "GitHub does not emit a webhook when the base branch advances and creates a merge conflict". — [Claude Code cloud sessions](https://code.claude.com/docs/en/claude-code-on-the-web)
- Pushing early matters for portability: teleporting a cloud session to a terminal requires that "The branch from the cloud session must have been pushed to the remote." — [Claude Code cloud sessions](https://code.claude.com/docs/en/claude-code-on-the-web)
- No remote: `claude --cloud` can bundle and upload a local repository "that has no git remote, or a github.com repository without the Claude GitHub App". The bundle must be under 100 MB, falling back to the current branch only and then to a squashed snapshot; uncommitted changes to files named like credentials (`.env`, `*.pem`, `id_rsa`) are left out. — [Claude Code cloud sessions](https://code.claude.com/docs/en/claude-code-on-the-web)
- Other hosts: in Anthropic-hosted environments, "repository cloning ... and pull request creation require GitHub"; GitLab or Bitbucket repos can be sent as a local bundle. — [Claude Code cloud sessions](https://code.claude.com/docs/en/claude-code-on-the-web)
- Multi-repo at Claude: one goal across many repositories becomes "a thread per repository, each with its own pull request". A session with several repositories does not load hooks from any repo's `.claude/settings.json`. — [Claude Code Projects](https://code.claude.com/docs/en/claude-projects.md); [Cloud environments](https://code.claude.com/docs/en/cloud-environments.md)
- Multi-repo at Cursor: several repos can be selected for one environment; each is cloned, "cross-repo changes can be made and opened as PRs", and agents "open pull requests in the repos they change". — [Cloud agent setup](https://docs.grok.com/build/agents-window/cloud-agent/setup.md); [Cloud agent docs](https://docs.grok.com/build/agents-window/cloud-agent)
- Multi-repo at Copilot: a Slack-started session "can span up to 11 repositories owned by the same organization or account". — [Copilot Slack integration](https://docs.github.com/en/copilot/how-tos/copilot-integrations/integrate-cloud-agent-with-slack)
- Monorepos at Devin: "per-subdirectory workspace blueprints" are supported. — [Devin blueprints](https://docs.devin.ai/onboard-devin/environment/blueprints)
- Jules: the user can "publish the current work-in-progress as a new branch or open a pull request" at any point; "Once a branch is published, you can continue editing the branch"; on PR feedback Jules "will then push a commit with the requested changes". (snippet) — [Jules reviewing code](https://jules.google/docs/code/)
- Local tools keep the branch when the workspace goes: Vibe Kanban, "The branch remains in your repository" after deletion, and a deleted worktree is recreated "from the branch's last commit" with uncommitted changes lost. Sculptor is the opposite: deleting an agent removes its container and branch (snippet). — [Vibe Kanban managing workspaces](https://vibekanban.com/docs/workspaces/managing-workspaces.md); [Sculptor agents](https://docs.imbue.com/core-concepts/core-concepts/agents)
- Hazard of reusing names: in Claude Code, removing a worktree and reusing its name "overwrites the `worktree-<name>` branch without checking for unmerged commits." — [Claude Code worktrees](https://code.claude.com/docs/en/worktrees.md)
- Codex: no official statement on a `codex/` branch prefix or branch reuse was found; forum posts report users cannot control branch naming and that follow-ups do not always commit to the wanted branch. (snippets, community reports, unverified) — [OpenAI community thread](https://community.openai.com/t/branch-naming-is-there-any-way-to-set-it/1315157)

### Inferences

- The branch is the only state that survives every lifecycle event (VM reclaim, worktree deletion, handoff to another harness). A task record therefore needs just `repo`, `base ref`, `branch name` and optional `PR number`; everything else can be rebuilt.
- A product prefix on branches (`copilot/`, `worktree-`) is what makes push restrictions and cleanup possible: the server side can allow pushes only under the prefix and garbage-collect only branches it created.
- Pushing early and often is the cheap durability mechanism; a draft PR adds a human-visible record and a place for follow-up comments. Opening the PR automatically is still product-dependent (Claude and Jules on request or by judgment; Copilot one PR per task).
- For a repo with no remote, there are two workable shapes: upload a git bundle into the sandbox (Claude), or keep the branch local and report a diff. Both need an explicit "no PR possible" state in the task model.
- Multi-repo tasks are modelled as N branches and N PRs under one task; no product found makes one PR span repos.

### Gaps

- Claude Code cloud branch prefix (`claude/`) was not confirmed in the pages read.
- Branch naming for Cursor, Devin, Jules, Conductor, Paradev, Vibe Kanban and T3 Code was not stated on the fetched pages.
- Whether products open PRs as draft by default was only confirmed for Copilot.
- Codex branch and follow-up behaviour: no primary source.

## 4. Credentials: git push and API access without leaking secrets

### Takeaway

Best practice in late 2026 is that real credentials never enter the sandbox: the agent holds a placeholder or a scoped session credential, and a proxy outside the sandbox swaps in the real token for approved hosts, combined with a default-deny or allowlist egress policy. This limits theft of the secret but not misuse of it through the proxy, so tokens must also be short-lived and narrowly scoped.

### Cited Findings

Threat model and incidents

- Simon Willison's "lethal trifecta" (16 June 2025): "Access to your private data", "Exposure to untrusted content" and "The ability to externally communicate"; the only reliable protection is to "avoid that lethal trifecta combination entirely". He lists exfiltration cases at Microsoft 365 Copilot, GitHub's MCP server, GitLab Duo, ChatGPT, Google Bard, Amazon Q, Slack and others. — [The lethal trifecta](https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/)
- "Comment and Control" (disclosed 15 April 2026 by Aonan Guan, Zhengyu Liu and Gavin Zhong): prompt injection in PR titles, issue bodies or comments hijacked agents running in GitHub Actions (Claude Code Security Review, Gemini CLI Action, GitHub Copilot Agent), which then posted secrets back through GitHub itself. The attack "requires no external attacker-controlled server"; for Copilot the channel was GitHub's own API, "which evaded the network firewall". Exposed values included `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `GEMINI_API_KEY` and `GITHUB_PERSONAL_ACCESS_TOKEN`. — [CSA research note](https://labs.cloudsecurityalliance.org/research/csa-research-note-comment-control-github-prompt-injection-20/)
- The same note reports bounties of $100 (Anthropic), $1,337 (Google) and $500 (Microsoft), and that none of the three assigned a CVE or published an advisory. Mitigations listed: minimum `GITHUB_TOKEN` permissions, "Eliminate unnecessary secrets from GitHub Actions runner environments", gate triggers on maintainer approval, strip HTML comments, scan agent-posted output for secrets. — [CSA research note](https://labs.cloudsecurityalliance.org/research/csa-research-note-comment-control-github-prompt-injection-20/)
- Other 2026 reports: an Orca Security finding that Copilot in Codespaces could be made to leak `GITHUB_TOKEN` through a JSON file, patched after disclosure; an October 2026 Register report of indirect prompt injection against Copilot CLI. (snippets, not fetched) — [The Register](https://theregister.com/ai-and-ml/2026/10/06/zombie-instructions-on-carefully-constructed-web-pages-could-trick-github-copilot-cli-into-sharing-secrets/5301206)
- Anthropic (20 October 2025): effective sandboxing needs both filesystem and network isolation; without network isolation "a compromised agent could exfiltrate sensitive files such as SSH keys". Sandboxing "safely reduces permission prompts by 84%" in internal use. — [Anthropic: Claude Code sandboxing](https://www.anthropic.com/engineering/claude-code-sandboxing)

Git credentials

- Claude Code cloud: "your GitHub credentials stay encrypted on Anthropic's servers and never enter a session's VM." The git client in the VM "uses a scoped credential, which the proxy verifies and swaps for your actual GitHub token." — [Claude Code cloud sessions](https://code.claude.com/docs/en/claude-code-on-the-web); [Cloud environments](https://code.claude.com/docs/en/cloud-environments.md)
- Claude's GitHub proxy also enforces policy: it "rejects branch deletions and pushes of anything other than a branch, such as a tag"; it serves API requests only "for the repositories attached to the session" (403 otherwise, even for public repos' archives); and it blocks GraphQL entirely. — [Cloud environments](https://code.claude.com/docs/en/cloud-environments.md)
- Conflict between sources: the October 2025 Anthropic post says the proxy checks that a push goes "only ... to the configured branch"; the current docs say "It doesn't limit which branches a push can update. To do that, use branch protection rules or rulesets on GitHub." The docs are newer. — [Anthropic: Claude Code sandboxing](https://www.anthropic.com/engineering/claude-code-sandboxing); contradicted by [Cloud environments](https://code.claude.com/docs/en/cloud-environments.md)
- Inside a Claude cloud session `GH_TOKEN` and `GITHUB_TOKEN` "read as the placeholder string `proxy-injected`"; "a script that reads `GITHUB_TOKEN` directly gets the placeholder, not a usable token." — [Cloud environments](https://code.claude.com/docs/en/cloud-environments.md)
- Two ways to grant GitHub access at Claude: the GitHub App (installed per repo or organization) or `/web-setup`, which sends the local `gh` token and reaches "Any repository your `gh` token can access". Auto-fix and Projects require the App. — [Claude Code cloud sessions](https://code.claude.com/docs/en/claude-code-on-the-web)
- GitHub App installation tokens: "The installation access token will expire after 1 hour." A token can be narrowed at creation with `repositories` or `repository_ids` (up to 500) and a `permissions` subset; it can never exceed what the installation was granted. — [GitHub: installation access tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app)
- Copilot: GitHub "Limits the agent's credentials", the agent "can only perform simple push operations. It cannot directly run `git push`", and "Only users with write access to the repository can trigger" it. HTML comments in issues are filtered out before reaching the agent. — [Copilot risks and mitigations](https://docs.github.com/en/copilot/concepts/agents/cloud-agent/risks-and-mitigations)
- Cursor: `repositoryDependencies` grants git credentials to extra repos without cloning them. — [Cloud agent setup](https://docs.grok.com/build/agents-window/cloud-agent/setup.md)
- exe.dev: a GitHub integration means "you don't have to log into GitHub on every VM or manage personal access tokens by hand". — [exe.dev docs](https://exe.dev/docs/all)

API keys and other secrets

- Claude Code network secrets: "The key is stored outside the session's VM, and Anthropic's agent proxy adds it to requests for the hosts you list, after each request leaves the VM." Configured as host plus header name plus prefix plus value. Not available to setup scripts, because the agent proxy connects only after setup has run. — [Cloud environments](https://code.claude.com/docs/en/cloud-environments.md)
- Docker Sandboxes: a host-side proxy "overwrites the auth header before forwarding the request"; "the agent sees only a sentinel like `proxy-managed`"; custom secrets appear as a generated placeholder such as `sbx-cs-<rand>`. Injection requires HTTPS by default. Response masking of secrets is best effort: "This filtering cannot guarantee that a secret stays hidden." SSH keys stay on the host; the sandbox can request signatures from a forwarded agent but "can't read or copy a private key." — [Docker Sandboxes credentials](https://docs.docker.com/ai/sandboxes/security/credentials/)
- Cloudflare Sandboxes (13 April 2026): outbound Workers act as a programmable egress proxy registered per hostname; "The sandboxed agent never has access to these credentials." Stated goal: "Zero trust. No token is ever granted to an untrusted user for any amount of time." Policies are identity-aware per sandbox and can be switched at runtime, for example allow hosts during clone and install and then block. TLS is intercepted with a per-sandbox ephemeral CA. — [Cloudflare: Sandbox auth](https://blog.cloudflare.com/sandbox-auth/)
- exe.dev integrations "inject secrets on the network, so that those secrets cannot be extracted from the VM itself"; an `http-proxy` integration gives the VM an internal URL whose requests get a header added. — [exe.dev docs](https://exe.dev/docs/all)
- Sprites: connectors let an agent call external services "without the provider credential entering the Sprite". — [Sprites](https://fly.io/sprites/)
- Limit of the proxy pattern (Vercel): in a shared sandbox generated code can still "misuse credentials through the proxy", so the agent harness and generated code should run in separate contexts. (snippet) — [Vercel: security boundaries](https://vercel.com/blog/security-boundaries-in-agentic-architectures)
- Older pattern still in use: Codex gives secrets only to the setup script and removes them before the agent phase; Devin and Cursor inject secrets as env vars into the session. — [Codex cloud environment](https://learn.chatgpt.com/docs/environments/cloud-environment); [Devin blueprints](https://docs.devin.ai/onboard-devin/environment/blueprints); [Cloud agent docs](https://docs.grok.com/build/agents-window/cloud-agent)

### Inferences

- Ranked from weakest to strongest: (a) long-lived PAT or `.env` inside the sandbox; (b) secrets as env vars in the session (Devin, Cursor); (c) secrets at setup time only, agent phase offline (Codex default); (d) short-lived, repo-scoped token minted per task (GitHub App installation token, 1 hour, permission subset); (e) placeholder in the sandbox with a proxy outside that swaps in the real token per host and enforces policy (Claude, Docker, Cloudflare, exe.dev, Sprites). (d) and (e) combine well: the proxy holds a freshly minted installation token.
- Comment and Control shows egress allowlists alone are not enough: the exfiltration channel was the allowed host (GitHub). The defences that still work are that the secret is not present to be read, the token cannot reach other repos, and the write surface is narrow (push branch only, no tags or deletions, no GraphQL).
- For an owner-run sandbox the minimum credible design is: no real token on disk in the VM; a git credential helper or HTTPS proxy on the control side that mints a per-task installation token scoped to the task's repo(s) with `contents:write` and `pull_requests:write` only; branch protection on the default branch as the backstop.
- Setup scripts are a hole in every proxy design (Claude: no network secrets during setup). Private package registries therefore need either build-time-only secrets that are stripped from the snapshot, or the proxy made available before setup.
- Handing a task to a third-party harness means the third party's GitHub App, not the owner's token, should do the pushing; the owner's project record should store which installation or connection covers the repo, never a token.

### Gaps

- No vendor postmortem (as opposed to researcher write-ups) of a production credential theft through a coding agent was found.
- The CVSS figure for a June 2026 Claude Code GitHub Action chain conflicts across secondary sources (7.8 vs 9.4) and was not resolved.
- How Codex, Cursor, Devin and Jules authenticate git pushes internally (token type and lifetime) is not documented on the fetched pages.
- Deploy keys as an agent credential: no product found documenting them.
- Using an installation token for git over HTTPS (`x-access-token`) is not on the GitHub page fetched.

## 5. Repo identification UX from chat

### Takeaway

Products resolve a repo from chat through a fixed fallback chain: explicit `owner/repo` in the message, then names or keywords in the message, then recent activity, then routing rules, then a channel default, then a personal or global default. Registration is mostly implicit: the set of repos the GitHub App can see is the registry.

### Cited Findings

- Cursor in Slack: explicit `repo=acme/backend` and `env=` options; otherwise Cursor "automatically selects the right repository based on: Your message content, Recent agent activity, Routing rules, Default repository". Channel defaults are set with `@Cursor settings`. Cursor's own pages disagree on where the channel default sits in the order. (snippet) — [Cursor Slack integration](https://cursor.com/docs/integrations/slack)
- Cursor forum reports (community, unverified): routing rules bias but do not force the choice; a single default repo is awkward for multi-repo setups; wrong repo or branch selections occur. (snippet) — [Cursor forum](https://forum.cursor.com/t/slack-integration-wrong-repo-branch/107202)
- Copilot in Slack: a default repository is set at setup; `@GitHub settings` sets channel defaults with the first repo as primary; "If a channel has no defaults, the repository from your first session there becomes the default." In DMs there is no default, so the prompt must name the repo. — [Copilot Slack integration](https://docs.github.com/en/copilot/how-tos/copilot-integrations/integrate-cloud-agent-with-slack)
- Copilot accepts natural language for both repo and branch: `@GitHub Add "Hello World" to the README in octo-org/octo-repo on the develop branch`. "The entire thread becomes the decision-making context for the artifact." — [Copilot Slack integration](https://docs.github.com/en/copilot/how-tos/copilot-integrations/integrate-cloud-agent-with-slack)
- Claude Code Projects: repos are attached to the project up front ("Add the repositories most tasks need rather than every one the work might touch") and more can be added later; on creation Claude posts "Setup recommendations: repositories to add and scheduled tasks to create", each on by default. — [Claude Code Projects](https://code.claude.com/docs/en/claude-projects.md)
- Claude GitHub setup is once per account and once per repo or organization; when a step is missing, "the New project dialog and the project page name the missing step and link to where you finish it." — [Claude Code Projects](https://code.claude.com/docs/en/claude-projects.md)
- Claude from the terminal: `claude --cloud` uses "your current directory's GitHub remote at your current branch", so the working directory is the repo reference. — [Claude Code cloud sessions](https://code.claude.com/docs/en/claude-code-on-the-web)
- Claude's proxy enforces the result: an API request for a repo not attached to the session gets a 403 whose message "contains `is not enabled for this session`". — [Cloud environments](https://code.claude.com/docs/en/cloud-environments.md)
- Cursor resolves environment config "by repository or repo group", with `.cursor/environment.json` in the repo taking precedence over saved personal and team environments. (snippet) — [Cursor cloud agent setup](https://cursor.com/docs/cloud-agent/setup)
- Vibe Kanban registers a repo as a display name plus a local path. — [Vibe Kanban projects and repositories](https://vibekanban.com/docs/settings/projects-repositories.md)

### Inferences

- A workable resolution order for a personal assistant: explicit `owner/repo` or URL; exact match on a registered project name or alias; fuzzy match against repos the GitHub App installation can list; the conversation's last-used project; then ask. Always echo the resolved repo and branch in the first reply, since the documented failure mode is silently choosing the wrong repo.
- Auto-registration on first use is what Copilot does for channels (first session becomes the default) and what Cursor and Devin do for environments (agent-led setup on first run). The pattern is: resolve, create a project record with defaults, run, then offer to save what was learned.
- Scope the default to the conversation, not only globally: both Slack integrations ended up with per-channel defaults on top of a global one.
- The access list should be the source of truth: if the App cannot see the repo, the right response is a link to grant access, not a guess.

### Gaps

- Codex and Devin Slack or chat repo resolution were not researched from primary sources.
- No product documentation of user-defined aliases for repos was found.
- Whether `repo=` overrides routing rules at Cursor is not officially stated.
- How Claude's project coordinator picks among several attached repos for one message is not described beyond routing to threads.

## 6. Lifecycle: suspend/resume, warm checkouts, garbage collection, previews

### Takeaway

State is kept in three tiers with different lifetimes: the conversation and branch (kept indefinitely), a paused VM or worktree (minutes to days, reclaimable), and the environment snapshot (rebuilt on a schedule). Resuming days later means rebuilding the machine from the snapshot plus the pushed branch, so anything unpushed or running is lost.

### Cited Findings

- Claude Code cloud: "after a few minutes without activity, a session's VM pauses with its files saved. Your next message restores the same VM". A paused VM can later be reclaimed; reopening then "provisions a fresh VM" with conversation history restored but shell commands, subagents and session-scoped scheduled tasks not restored. — [Cloud environments](https://code.claude.com/docs/en/cloud-environments.md); [Claude Code cloud sessions](https://code.claude.com/docs/en/claude-code-on-the-web)
- Claude: the setup script does not run on restore after idle; env var changes reach a session only when its VM is next restored or rebuilt. — [Cloud environments](https://code.claude.com/docs/en/cloud-environments.md)
- Codex: container cache up to 12 hours, maintenance script on resume. — [Codex cloud environment](https://learn.chatgpt.com/docs/environments/cloud-environment)
- Devin: sessions "sleep" after inactivity and can be woken; the organization snapshot is refreshed roughly every 24 hours so new sessions start near the latest code. (sleep claim is a snippet) — [Cognition September 2024 update](https://cognition.ai/blog/sept-24-product-update); [Devin blueprints](https://docs.devin.ai/onboard-devin/environment/blueprints)
- Copilot: Actions-based session data is retained 28 days; cloud sandbox session data "for the life of the account". — [About Copilot cloud agent](https://docs.github.com/en/copilot/concepts/agents/coding-agent/about-coding-agent)
- Sprites: running to warm "within seconds" of no activity, warm to cold "can take much longer"; an incoming request to the Sprite's URL wakes it; compute is billed only while running, at $0.0385 per CPU-hour and $0.021875 per GB-hour of memory; cold storage is about $0.02 per GB-month. The idle timer is reset by in-flight HTTP requests, process output, open TCP connections or an active task. — [Sprites](https://fly.io/sprites/)
- Worktree garbage collection, Codex app: "By default, Codex keeps your most recent 15 Codex-managed worktrees"; worktrees are deleted when the thread is archived or when the limit is exceeded. (snippet) — [Codex worktrees](https://learn.chatgpt.com/docs/environments/git-worktrees.md)
- Worktree garbage collection, Claude Code: a clean worktree is removed with its branch at exit; one with changes prompts; background and subagent worktrees are swept after `cleanupPeriodDays` unless they hold changed or untracked files or unpushed commits. "Your gitignored files, such as `.env`, don't count, so you can lose them at exit." — [Claude Code worktrees](https://code.claude.com/docs/en/worktrees.md)
- Vibe Kanban: archive keeps the worktree on disk, delete removes it; "automatically cleans up 'orphaned' worktrees on startup". — [Vibe Kanban managing workspaces](https://vibekanban.com/docs/workspaces/managing-workspaces.md)
- Teardown hooks exist for resources outside the directory: Conductor's Archive script, Paradev's `teardown`, Vibe Kanban's Cleanup script. — [Conductor scripts](https://www.conductor.build/docs/reference/scripts); [Paradev setup and teardown scripts](https://docs.paradev.com/setup-teardown-scripts); [Vibe Kanban projects and repositories](https://vibekanban.com/docs/settings/projects-repositories.md)
- Previews, Sprites: each Sprite has its own HTTPS URL; binding to port 8080 routes traffic with no configuration; the URL can be private to the org or public. — [Sprites](https://fly.io/sprites/)
- Previews, exe.dev: `https://vmname.exe.xyz/` proxies to the VM with TLS handled; private by default with browser login; ports 3000 to 9999 are forwarded but only one port can be public; sharing with one person by email is supported. — [exe.dev docs](https://exe.dev/docs/all)
- Previews, local tools: Vibe Kanban detects the dev server URL from stdout for its preview panel; Cursor offers port forwarding as a UI feature only. — [Vibe Kanban projects and repositories](https://vibekanban.com/docs/settings/projects-repositories.md); [Cloud agent setup](https://docs.grok.com/build/agents-window/cloud-agent/setup.md)
- Phone use: Claude cloud sessions keep running "after you close your laptop, and you can check on it or steer it from any device"; Projects group threads into Ready for review, Waiting on you, Working, Landing, Idle and Resolved. — [Claude Code cloud sessions](https://code.claude.com/docs/en/claude-code-on-the-web); [Claude Code Projects](https://code.claude.com/docs/en/claude-projects.md)

### Inferences

- A simple, defensible rule set: push after every meaningful step; pause the workspace after minutes of idleness; delete it once the PR is merged or closed or after N days idle, but only if nothing is uncommitted or unpushed; keep the branch and transcript indefinitely.
- "Resume days later" should be designed as a rebuild (snapshot plus `git fetch` plus checkout of the task branch plus start script), since every vendor documents that paused machines are eventually reclaimed. Pause and resume is an optimisation on top.
- Keep the warm per-project checkout fresh with a scheduled fetch and dependency refresh (Devin's 24-hour rebuild, devcontainer `updateContentCommand`, Codex maintenance script) so a new task starts close to the latest default branch.
- Garbage collection must check for unpushed work and must warn that gitignored files are not counted; both Claude Code and Vibe Kanban document data loss here.
- For phone review, a private-by-default HTTPS URL per workspace with an auth gate, waking the VM on request, is the pattern at both persistent-VM providers; it needs the project record to name a preview command and port.

### Gaps

- Exact idle and reclaim timeouts for Claude Code cloud ("a few minutes", "a period of inactivity") are not stated numerically.
- Preview URL features for Devin, Cursor cloud, Jules and Daytona were not confirmed from primary sources.
- Current Devin sleep behaviour is supported only by a 2024 post via a search snippet.
- Cost comparisons across providers for an idle workspace were found only for Sprites.

## 7. Portability: one project definition for the owner's sandbox or an external harness

### Takeaway

An external harness needs only a repo URL, a ref, a prompt and its own access to the repo; everything else (setup, secrets, network) lives in the harness's own environment record or in files committed to the repo. A portable project definition therefore puts as much as possible in the repo and keeps the per-harness part to a thin mapping.

### Cited Findings

- What travels with the repo into Claude cloud threads: "The `CLAUDE.md` in each of the project's repositories, but not the repositories' `.mcp.json` servers or `.claude/settings.json` hooks, permission rules, and `env`"; "Cloud threads don't pick up anything from the Claude Code setup on your own machine." — [Claude Code Projects](https://code.claude.com/docs/en/claude-projects.md)
- Claude's documented way to make setup portable across local and cloud is a repo-committed SessionStart hook that checks `CLAUDE_CODE_REMOTE`; hooks "run in both local and cloud sessions". It does not run in multi-repo sessions or in project threads. — [Cloud environments](https://code.claude.com/docs/en/cloud-environments.md)
- Handing off from local to cloud needs the ref on the remote: "push first if you have local commits"; if the branch is missing the session starts "from a pushed commit from your branch's history, or the repository's default branch." — [Claude Code cloud sessions](https://code.claude.com/docs/en/claude-code-on-the-web)
- Handing back is by branch: teleport needs the same repository (not a fork), a clean git state and the pushed branch; "The terminal gets its own copy of the session". — [Claude Code cloud sessions](https://code.claude.com/docs/en/claude-code-on-the-web)
- Repo-committed definitions accepted by harnesses: `.github/workflows/copilot-setup-steps.yml` (Copilot), `.cursor/environment.json` (Cursor), `.devin/blueprint.yaml` (Devin), `.codex/` (Codex app), `.paradev/config.json`, `.devcontainer/devcontainer.json` (Ona and devcontainer tools), AGENTS.md or README hints (Codex, Jules). — [Copilot](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/coding-agent/customize-the-agent-environment); [Cursor](https://docs.grok.com/build/agents-window/cloud-agent/setup.md); [Devin](https://docs.devin.ai/onboard-devin/environment/blueprints); [Paradev](https://docs.paradev.com/setup-teardown-scripts); [devcontainer reference](https://containers.dev/implementors/json_reference/); [Jules](https://jules.google/docs/environment/)
- Secrets do not port: each harness has its own store (Claude network secrets per environment, Cursor dashboard secrets, Devin Secrets tab, Codex environment secrets), and Devin states it "cannot discover your credentials". — [Cloud environments](https://code.claude.com/docs/en/cloud-environments.md); [Cloud agent docs](https://docs.grok.com/build/agents-window/cloud-agent); [Devin repo setup](https://docs.devin.ai/onboard-devin/repo-setup)
- Self-hosting is offered as the same product on the owner's infrastructure: Claude Code cloud sessions can run on "your organization's self-hosted environment", where "isolation and network egress are your deployment's responsibility" and there are no network secrets; Copilot supports self-hosted runners but its integrated firewall does not work there. — [Claude Code cloud sessions](https://code.claude.com/docs/en/claude-code-on-the-web); [Copilot](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/coding-agent/customize-the-agent-environment)
- Vibe Kanban shows the harness-agnostic layer in practice: one workspace model drives Claude Code, Codex, Gemini CLI, OpenCode, Amp, Cursor CLI and others. — [Vibe Kanban docs index](https://vibekanban.com/docs/llms.txt)

### Inferences

- Split the project definition in two. Portable part, in the repo: AGENTS.md with build, test and lint commands; a single idempotent setup script (for example `scripts/agent-setup.sh`) that every harness's config file calls in one line; a start/dev command and port. Owner-side part, in the project record: repo URL, default branch, aliases, secret names with the hosts they apply to, network allowlist, and per-harness bindings (environment id, GitHub App installation).
- The hand-off contract to any external harness is then `{repo URL, base ref, task branch name, prompt}` plus a pointer to the harness's environment. The return contract is `{branch, PR URL, status}`. Using the branch as the exchange format is what every teleport or handoff feature found here does.
- Because secrets and network policy cannot be exported, a task that needs a secret is only portable to harnesses where that secret has been registered; the project record should say which harnesses are "ready" for the project.
- Keeping setup in a script the repo owns, and not in vendor-specific fields, avoids the drift documented at Conductor (settings moved out of `conductor.json`) and Superset (renamed to Paradev).
- The same definition should drive the owner's sandbox: the owner-side runner reads the same setup script and AGENTS.md, so "runs in my VM" and "runs at a third party" differ only in who mints the git credential and who enforces egress.

### Gaps

- No cross-vendor standard for agent environment definitions was found; devcontainer.json is the closest and only Ona was confirmed to consume it.
- Amp, T3 Code and Nimbalyst portability or config files were not confirmed from primary sources.
- Whether any harness exposes an API that accepts repo URL, ref and prompt in one call was not researched here (Devin and Cursor APIs are mentioned in their docs but were not read).
