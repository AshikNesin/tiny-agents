# ADR 0072: A provider's machine lives in the sandbox SDK

- Status: **accepted** (amends [0071](0071-where-the-sandbox-runs-is-a-plugin.md))
- Date: 2026-12-08
- Issue: #732

## Context

ADR 0071 made each sandbox provider an installable package, and Instabox
shipped as `@tiny-agents/instabox`. Then the sandbox SDK
(`@tiny-agents/sandbox-sdk`) came, to be used from the owner's other
projects as well as the app. A project that wanted an Instabox machine for the
SDK had to install a second package, whose root also exported the app's
plugin, Settings fields and plugin contract. Every provider would add one more
package to publish and version, for one maintainer.

Most of a provider is not about the app: an HTTP client and a
`SandboxMachine` that finds, wakes and dials the machine. Only its Settings
fields and plugin registration are.

## Decision

- **A provider's machine code is an SDK subpath.** Instabox's API client and
  `instaboxMachine` live in `packages/sandbox-sdk/src/instabox/`, exported as
  `@tiny-agents/sandbox-sdk/instabox`. Another project uses it with
  `createSandbox(instaboxMachine(...))` and installs nothing else.
- **A provider's app glue is a plugin folder in the app**, as the MicroVM's
  already was: `apps/web/src/core-plugins/instabox-sandbox/` holds its place
  (Settings fields, note, `target()`) and its plugin. `packages/instabox` is
  gone.
- **Everything else in ADR 0071 stands.** The core knows no provider; a place
  is offered through `sandboxPlace`; turning one on is a line in `plugins.ts`
  and a choice in Settings. A package that exports a plugin still fits the
  contract; the built-in providers just do not need one.
- **Lint R11 keeps each library with its plugin.** In `apps/web`, only
  `instabox-sandbox/` imports `@tiny-agents/sandbox-sdk/instabox`, as only
  `microvm-sandbox/` imports the MicroVM's library.

## Consequences

- One package to publish for every project, with a subpath per provider, as
  [sandbox-sdk.app](https://sandbox-sdk.app) does. A provider with a heavy
  dependency makes it optional and loads it only from its subpath.
- The MicroVM's library moved into the SDK the same way, as
  `@tiny-agents/sandbox-sdk/microvm`.
- The SDK depends on no other `@tiny-agents` package, so a provider subpath
  cannot use app helpers such as `@tiny-agents/std`.

## Alternatives considered

- **A package per provider, as ADR 0071 built.** It keeps each provider apart,
  at the cost of a package, a version and a publish per provider, and its root
  mixed the reusable machine with app-only glue.
- **The same package, split into a reusable root and an app-only `/plugin`
  subpath.** Still one package per provider for other projects to install.
