# ADR 0109: Outtrue lints the UI, with a shrink-only baseline

- Status: **accepted**
- Date: 2026-12-15

## Context

The repo lints imports, boundaries and comments, but nothing checked the UI
for accessibility, layout and design-system slips: a raw `<button>` beside
`Button`, a page restyling a primitive, a hardcoded length or color, an
unnamed status dot, a field under 16px that makes iOS Safari zoom.
[Outtrue](https://github.com/jakubkrehel/outtrue) is an Oxlint JS plugin with
those checks, and `vp lint` already runs Oxlint.

## Decision

- **`pnpm lint` runs Outtrue's `recommended` preset** on every `.tsx` file in
  `apps/` and `packages/` (`scripts/lint/outtrue.ts`, wired into the `lint`
  block of `vite.config.ts`). `packages/ui/vendor/` is vendored and skipped.
- **`@groot/ui` is the primitives folder.** The `outtrue` settings map the
  `@groot/ui/` import prefix to `packages/ui/src/`. Inside that folder the
  rules that guard the design system from outside (`layout-only-classname`,
  `no-rebuilt-primitives`, `no-duplicate-primitives`, `wrapped-libraries`,
  `one-way-imports`) are off, since the primitives are what they protect.
- **Findings that need a redesign are baselined, shrink-only.**
  `scripts/lint/outtrue-baseline.json` holds each file's allowed count per
  rule. A file over its count fails, and so does a file under it, so the
  count only goes down. After a fix, run `pnpm outtrue:baseline` and commit
  the smaller file. Never raise a count.
- **Pinned below the newest release.** pnpm's `minimumReleaseAge` refuses
  versions under a day old. Upgrade to 1.x later; it renames and removes
  some rules (see Outtrue's CHANGELOG).

## Consequences

New UI code meets the preset at once. The baselined findings (raw buttons,
primitive restyles, arbitrary lengths, `!important` in shadcn parts) are a
to-do list that the lint keeps from growing.
