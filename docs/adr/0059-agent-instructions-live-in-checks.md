# 0059: Agent instructions live in checks, not prose

- Status: **accepted**
- Date: 2026-12-06

## Context

Agents working here were given about 1.6 MB of markdown: a 21.8 KB
`AGENTS.md` (a 55-row rule table and testing advice), 20 skills, about 30
feature docs, contributor guides, reference tables and a glossary. Most of the
rule table restated checks whose failure messages already name the fix, and
several docs taught shapes the lints now reject. Nobody had measured whether
any of it changed what an agent produced.

## Decision

Rules live in lints, types, tests and gates whose failure message names the
fix. `AGENTS.md` keeps only judgment no check can catch, and
`scripts/check-agent-text.ts` holds it to a byte budget. The rule-to-enforcer
index is `docs/reference/rules.md`, for review, not for loading.

Text is kept only when a measured run shows it helps. The measurement:

- Two real tasks were reverse-applied onto one base commit: the Settings backup
  download (#684, full stack) and the jobs runner's hung-handler timeout
  (834d09a).
- Three conditions differed only in agent-facing text:
  - A: everything.
  - B: domain text only, with no third-party skills.
  - C: a 1.6 KB `AGENTS.md`, no skills, and no agent-facing docs.
- Every run was a fresh `claude -p` session in its own single-commit repo, with
  no history, three runs per condition per task.
- Each run was scored out of 20: hidden probe tests (10), ten gates (5), and a
  separate model judging the blinded diff (5).
- Pre-registered rule: keep the smallest condition that no larger one beats by
  2 points or more, on the mean of the per-task medians.

| Condition | Backup median (runs)        | Hung jobs median (runs)     | Mean  |
| --------- | --------------------------- | --------------------------- | ----- |
| A full    | 16.89 (16.89, 16.89, 17.64) | 18.75 (18.75, 18.75, 19.0)  | 17.82 |
| B domain  | 17.14 (17.14, 17.14, 17.39) | 18.75 (18.75, 18.75, 18.75) | 17.95 |
| C minimal | 16.89 (15.53, 16.89, 17.39) | 18.25 (17.5, 18.25, 19.0)   | 17.57 |

Three runs per cell can only show a large effect. This is a null within that
resolution: the text did not buy 2 points, not proof that it buys nothing. C
spread widest, so a smaller gain from the deleted text cannot be ruled out.

No condition beat C by 2 points, so the text only A and B had was deleted:
every skill but the `verify-tiny-agents` scripts and fixtures, the agent
guides (architecture, development, testing, migrations, sync), the reference
tables except `config.md`, `api-requests.md`, `rules.md` and `threat-model.md`, the feature docs
except `code.md` and `vault.md`, `docs/README.md`, the bot-to-bot contract, the
refactor notes and `GLOSSARY.md`. The kept docs are the ones the product itself
points users or operators to, or that only people read. Each deleted path is in
`additional_exclusions` in `.groot/boilerplate-sync.json`, so a sync does not
bring it back.

Two failures repeated across all three conditions, so prose was not
preventing them:

- Only 4 of 9 backup runs added a changeset. `check:changesets` now treats
  `apps/web/src` as release surface.
- Feature docs restated code, and `check:doc-refs` skipped every doc synced
  from groot. It now scans them, through `docRefs.checkSyncedDocs` in
  `package.json`.

## Consequences

- Deleting a doc takes its mentions with it. The first pass left
  `CONTRIBUTING.md` and `SECURITY.md` linking to deleted docs, because
  `check:doc-refs` read only five root docs; it now checks the links of every
  root doc. A bare name left where a link was is still for review to catch.
- A new rule is a check first. Prose goes in `AGENTS.md` only when no check
  can catch the rule.
- Run the same ablation before adding a skill or guide back. Restore a deleted
  file with `git checkout 259a552 -- <path>` and remove its exclusion.
- The tasks did not exercise browser verification, design-system work or groot
  syncs. A task in one of those areas that measurably needs a deleted text is
  the case for restoring it.
- No run in any condition called a skill. Agents read `AGENTS.md`, then the
  code, then ADRs. C runs found the ADRs on their own.
