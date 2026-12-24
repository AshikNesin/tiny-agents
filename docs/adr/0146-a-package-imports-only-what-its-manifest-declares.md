# ADR 0146: A package imports only what its manifest declares

- Status: **accepted** (builds on [0047](0047-sandbox-and-models-are-their-own-packages.md))
- Date: 2026-12-23

## Context

Which package may import which was a set of lint patterns (R11) that named
packages by hand. The pattern for `packages/computer-sdk` named four packages
that no longer exist and left out `std`, `t3code` and `cli`, so a file there
could import `@tiny-agents/std` and pass lint, although the rule said it could
import only `@tiny-agents/sandbox-sdk`. Most packages, and every new one, had
no such pattern at all.

The import also type-checks: the root `tsconfig.json` maps each package name to
its source, so a missing dependency is not noticed there.

## Decision

**A file in `packages/<x>` or `apps/<x>` may import a workspace package only if
that folder's own `package.json` declares it**, as a dependency, a dev
dependency or a peer dependency. Lint R34 in `scripts/lint/boundaries.ts` reads
the manifests, so it holds no list of packages and has no exceptions.

**It imports the package by its name.** A path that leaves the folder is refused
wherever it leads: another package's `src/`, a folder like `packages/ui/vendor`,
or a repo file outside `packages/`. Such a path would not show in the manifest.
The rule resolves the path from the file it is written in, so another
forward-slash spelling of the same path is refused too. A path written with
backslashes is not read. A name followed by a `..` segment is refused without
being resolved, so `@/../x` in `apps/web` is refused although the `@/` alias
would keep it inside the folder.

**R11 keeps what a manifest cannot say**: that `packages/ai` and
`packages/sandbox` may never declare `@tiny-agents/agent`, that the SDKs may
never declare more than `@tiny-agents/sandbox-sdk`, that only one folder of a
package may use a dependency the package declares, and that `pi-durable`, which
is not a workspace package, stays out. The two R11 patterns that listed
packages now refuse every `@tiny-agents` package except the one they allow.

## Consequences

- A new package is covered the day it is created.
- A new edge between packages is a line in a `package.json` diff, where a
  reviewer sees it. Lint does not judge that line, except where R11 does.
- An import that breaks both rules gets both messages. R34 names the manifest,
  and R11 says that adding the dependency there is not allowed.
- R34 reads `import` and `export` statements, `import()`, an inline type
  (`import("@tiny-agents/std").Name`), `import x = require()` and `require()`,
  each with a fixed string. It does not read a name built at run time, a
  string wrapped in a cast (`import("x" as string)`, `import("x"!)`), a
  `require` function called by another name (as `createRequire(url)("x")` is),
  `require.resolve()`, a path given to any other call, such as `vi.mock()`, or a
  CSS `@import`.
- R34 judges workspace packages only. An npm package that a folder uses but
  only the root `package.json` declares still passes.
- R11 does not read an inline type, a `require()` call or an `import()` of a
  template literal. R34 refuses those unless the manifest declares the package.

## Alternatives considered

- **Add the missing names to the lists.** The next package would be missing
  again.
- **Delete R11 for the SDKs and trust the manifest.** Adding one line to
  `package.json` would then be enough to tie an SDK that other projects use to
  the agent.
