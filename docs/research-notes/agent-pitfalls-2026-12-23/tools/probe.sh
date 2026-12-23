#!/usr/bin/env bash
# Usage: probe.sh <throwaway-clone> <name> <file> <perl-substitution> [test paths...]
# Makes one small, locally correct edit, then says which of the repo's checks notice. Restores the file after.
set -u
cd "$1"; name=$2; file=$3; sub=$4; shift 4
git checkout -q -- . ; perl -0pi -e "$sub" "$file"
echo "=== $name"; git diff --stat | head -1; git diff -U0 | grep -E '^[+-][^+-]' | head -4
[ -n "$(git diff --name-only)" ] || { echo "NO EDIT MADE"; exit 1; }
for p in "server:." "client:apps/web"; do
  o=$(pnpm exec tsc --noEmit -p ${p#*:} --incremental --tsBuildInfoFile node_modules/.cache/tsc/${p%%:*}.tsbuildinfo 2>&1)
  n=$(grep -c "error TS" <<<"$o"); echo "tsc ${p%%:*}: $n errors"; grep "error TS" <<<"$o" | cut -c1-190 | head -6
done
if [ $# -gt 0 ]; then NODE_ENV=test pnpm exec vp test run --config vitest.config.server.ts "$@" 2>&1 | grep -E "FAIL|Tests |Test Files" | cut -c1-200 | sort -u | head -12; fi
git checkout -q -- .
