---
"tiny-agents": patch
"@groot/web": patch
"@tiny-agents/agent": patch
"@tiny-agents/sandbox-sdk": patch
"@tiny-agents/std": patch
"@tiny-agents/t3code": patch
---

A schema that reads stored or received data must now equal the type it is for, or the code does not compile: `schemaFor<T>()` in `@tiny-agents/std` replaces the `z.ZodType<T>` annotation. This found one dropped field: the record of a planned vault use now keeps whether the request only reads. `parseJson`, `parseEach` and the other readers take the schema's type instead of the value's, so an owner plugin that calls `parseJson<Foo>(...)` drops the type argument.
