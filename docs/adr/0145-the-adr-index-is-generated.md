# ADR 0145: The ADR index is generated

- Status: **accepted** (builds on [0059](0059-agent-instructions-live-in-checks.md))
- Date: 2026-12-23

## Context

The table in `docs/adr/README.md` repeated by hand what each ADR's title and
status line already say. The copies drifted: 0077 had no row, 0101 and 0113
did not show that 0114 amends them, and the index knew of changes that the
files of 0006, 0031 and 0089 did not record. Nothing stopped two branches from
taking one number, and three numbers are in use twice.

## Decision

**`scripts/adr-index.mjs` writes everything under `## Index`.** Each row comes
from the file's heading and its `Status` line. `pnpm gen:adr-index` writes the
table; the `ADR index` gate fails when the committed one differs.

**A status in the index is one word, plus the later ADRs the line cites.** Some
status lines run to a paragraph, and a table pads every row to the longest. An
older record can only be changed by a newer one, so a cited number above the
ADR's own marks a change, and a lower one is background.

**Two files with one number fail the gate**, which names the next free number:
one above the highest in use. Gaps are not offered, because they belong to
deleted ADRs that other records still cite.

**The three files numbered by groot are named in the script and exempt.** They
are synced from the boilerplate, so renaming them here would undo itself at the
next sync, and tiny-agents' own 0004, 0005 and 0006 are cited across the docs.

## Consequences

- Adding an ADR is one new file and one command. Two branches that each add one
  still conflict in the table, and running the command settles it.
- The file's status line is the only place to record a change, so it was
  brought up to date in 0006, 0031 and 0089. The index's notes that 0126, 0127
  and 0128 amend 0060 are gone: none of those records says so.
- The list of three never grows. A groot ADR that arrives with a used number
  fails the gate: exclude that file from the sync
  (`additional_exclusions` in `.groot/boilerplate-sync.json`), and keep it here
  under a free number if this app needs it.

## Alternatives considered

- **Keep the full status text in the table.** The longest would pad every row
  to most of a thousand characters.
- **Do not commit the index.** Readers on GitHub and agents reading the folder
  would lose the one page that lists every decision.
- **Rename the three duplicates.** Rejected for the reason above.
