# ADR 0075: Docker image runs on a pointer-compression Node build

- Status: **accepted**
- Date: 2026-12-09
- PR: #752

## Context

Self-hosters run the app on small machines. Official Node builds store each
V8 heap pointer in 8 bytes. A Node built with V8 pointer compression stores it
in 4 bytes, so the same objects take less heap
([Platformatic post](https://blog.platformatic.dev/we-cut-nodejs-memory-in-half)).
Official Node does not ship this build. Platformatic publishes one as
`platformatic/node-caged` (Node 26, Debian trixie, amd64 and arm64).

Measured idle in Docker on 9 Dec 2026, against `node:24-bookworm-slim`: V8 heap
42 MB to 27 MB, process RSS 131 MB to 124 MB, container memory 75 MB to 60 MB.
All server tests pass on it.

## Decision

- **The `Dockerfile` defaults `NODE_IMAGE` to `platformatic/node-caged:26-slim`.**
  `--build-arg NODE_IMAGE=node:24-bookworm-slim` builds on official Node.
- **The `Dockerfile` adds corepack and the `node` user only when the base image
  lacks them.** node-caged has neither.
- **Development and CI stay on official Node 24** (`engines` in
  `package.json`, `.github/actions/setup/action.yml`).

## Consequences

- Each V8 heap is capped at 4 GB.
- Native addons built on NAN break. Ours use Node-API (better-sqlite3, koffi);
  `cpu-features` (NAN, optional for ssh2) is never built because the image
  installs with `--ignore-scripts`. A new native dependency must use Node-API.
- The image runs a newer Node major than CI tests. Move CI when the image moves
  to a Node line that official builds also cover in CI.
- The base image is a third-party build, not an official Node release.
