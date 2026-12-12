# 0083: A custom endpoint is connected by its URL and key

- Status: **accepted** (amends [0016](0016-models-are-owner-data.md))
- Date: 2026-12-14

## Context

Connecting an LLM gateway (LiteLLM, a company proxy, any OpenAI- or
Anthropic-compatible endpoint) took three things the owner had to know: the
API kind, which of the listed models to keep, and, for a model the catalog
did not know, its limits. Connect stayed disabled until at least one model
was ticked. A refresh only marked missing models; one the gateway added later
had to be added by hand. A gateway's model ids carry its own prefix
(`team/claude-haiku-4-5`), so the catalog missed them, and the fields a
gateway puts in its `/models` answer (`context_length`, `architecture`,
`supported_parameters`) were ignored, leaving 128k context, no images and no
reasoning.

## Decision

- **The kind can be `auto`** on discover and create.
  `detectEndpoint` (`packages/models/src/discovery.ts`) tries an
  OpenAI-compatible `/models` at the URL, then under `/v1`, then Anthropic's
  `/v1/models`. The first list that answers sets the kind and the base URL
  that are stored. `auto` is never stored. When no list answers, the most
  telling refusal is reported: a rejected key before a 404.
- **An account can follow its endpoint** (`discovery: "follow"`). It takes
  every model the endpoint lists when created. Each refresh or connection
  edit adds new models and marks dropped ones missing, as `auto` already did.
  `auto` still means "the models the owner picked".
- **The listing describes its models.** An OpenAI-shaped entry's context
  window, output limit, image input and reasoning win over defaults and over
  the catalog. An id the catalog lacks is looked up again without its
  gateway prefix, for limits only (no `compat`, keeping the gateway's id as
  its name).
- The Add models dialog opens on "Detect automatically". A blank (custom)
  endpoint follows its list by default. A template or an aggregator still
  starts with a checklist.

## Consequences

- A gateway that lists hundreds of models adds them all when it follows.
  Unticking "Add every model it lists" gives the checklist back.
- There is no background refresh: new models arrive when the owner presses
  refresh or edits the connection.
- Gemini and the Cloudflare AI Gateway are never detected. They keep their
  own kinds.
