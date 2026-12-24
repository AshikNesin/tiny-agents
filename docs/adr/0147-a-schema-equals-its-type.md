# ADR 0147: A schema equals its type, both ways

- Status: **accepted** (builds on [0059](0059-agent-instructions-live-in-checks.md))
- Date: 2026-12-24

## Context

A stored or received value is described twice: a TypeScript type, and the zod
schema that reads it. The two were tied by annotating the schema as
`z.ZodType<T>`, which only asks that what the schema returns fits `T`. A schema
missing an enum value compiled and then refused the value at run time. A schema
missing an optional field compiled and dropped the field. A loose one returned
fields its type did not name.

## Decision

**`schemaFor<T>()(schema)` in `@tiny-agents/std` declares a schema for a type.**
It compiles only when the schema's output and `T` are the same type, and gives
the schema back unchanged. The check is type identity, not assignability in both
directions: TypeScript calls `{ a }` and `{ a; b? }` assignable to each other, so
the second would miss a dropped optional field.

**A function that takes a schema is generic over the schema**:
`<S extends z.ZodType>(schema: S): z.infer<S>`. With `<T>(schema: z.ZodType<T>)` a
caller could write `durableMemo<Plan>(key, schema)` and get the old one-way check
back. Now that call does not compile.

**When the data really is open, the type comes from the schema.** An OAuth
provider's client record and tokens carry fields we do not list and the MCP SDK
reads back, so `OAuthState` is `z.infer` of its schema instead of a second
declaration.

**Lint rule R35 refuses `ZodType<…>` with a type argument**, through any import
name or alias in the file, and in an annotation, `satisfies`, a cast, a type
alias or `extends`. Its exemptions are the files synced from groot, which has no
`@tiny-agents/std`, and the research prototype. A test fails when an exempt
file no longer needs it.

## Consequences

- Adding a value to a union, or a field to an interface, fails the typecheck at
  every schema that lists it.
- Identity is strict about form. A `readonly` field needs `.readonly()`, and
  `A & B` is not equal to the flat object with the same fields: write
  `interface C extends A`, or build the schema with `.and()`.
- The compile error shows both types but not which field differs.
- Not caught: a zod type one of our own files re-exports under another name,
  `z.custom<T>()`, a cast of the schema to `any` or `never`, and a schema that
  names no type. In `packages/ai`, `generateObject<T>` still checks one way.

## Alternatives considered

- **Derive every type with `z.infer`.** The wire types are shared with the page
  and the packages, which would then carry zod for a type.
- **Assignability both ways, plus a second pass with optional fields made
  required.** It ran into TypeScript's depth limit on a JSON value.
- **Allow `z.ZodType<T>` where `T` is a type parameter.** It keeps the
  explicit type argument hole above.
