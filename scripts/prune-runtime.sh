#!/bin/sh
set -eu
cd "${1:-.}"
store=node_modules/.pnpm
target="$(node -p 'process.platform + "-" + process.arch')"
for dir in "$store"/better-sqlite3@*/node_modules/better-sqlite3; do
  rm -rf "$dir/deps" "$dir/src"
  for prebuild in "$dir"/prebuilds/*.node; do
    [ "$(basename "$prebuild")" = "$target.node" ] || rm -f "$prebuild"
  done
done
rm -rf "$store"/sentry@* "$store"/@sentry+bundler-plugins@*
rm -f "$store"/@transcribe-cpp+*/node_modules/@transcribe-cpp/*/libggml-vulkan.so
