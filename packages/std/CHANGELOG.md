# @tiny-agents/std

## 0.1.1

### Patch Changes

- [#1002](https://github.com/AshikNesin/tiny-agents/pull/1002) [`6ea5dee`](https://github.com/AshikNesin/tiny-agents/commit/6ea5dee567cf7893ca24c97c753744f82d4ab451) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A schema that reads stored or received data must now equal the type it is for, or the code does not compile: `schemaFor<T>()` in `@tiny-agents/std` replaces the `z.ZodType<T>` annotation. This found one dropped field: the record of a planned vault use now keeps whether the request only reads. `parseJson`, `parseEach` and the other readers take the schema's type instead of the value's, so an owner plugin that calls `parseJson<Foo>(...)` drops the type argument.
