---
"tiny-agents": patch
---

The AWS Lambda MicroVM's machine, AWS client and bridge moved from `@tiny-agents/sandbox/microvm` into the sandbox SDK as `@tiny-agents/sandbox-sdk/microvm` (ADR 0072), so other projects can run a box on a MicroVM. The SDK lists the AWS client, `@aws-sdk/client-lambda-microvms`, as an optional peer dependency, so projects that don't use MicroVMs don't install it.
