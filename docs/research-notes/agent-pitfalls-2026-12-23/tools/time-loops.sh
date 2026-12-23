#!/usr/bin/env bash
# Usage: time-loops.sh <clone-of-repo> <log-dir>. Times the repo's own checks, one after another.
set -u
repo=$1; out=$2; mkdir -p "$out"; cd "$repo"
step() { # name, limit-seconds, command...
  local name=$1 limit=$2; shift 2
  local load; load=$(cut -d' ' -f1 /proc/loadavg)
  local s=$(date +%s)
  timeout -k 10 "$limit" "$@" > "$out/$name.log" 2>&1
  local code=$?
  echo "$name exit=$code seconds=$(( $(date +%s) - s )) load_before=$load load_after=$(cut -d' ' -f1 /proc/loadavg)" | tee -a "$out/times.txt"
}
rm -f "$out/times.txt"
step static-cold 1500 pnpm verify:static
step static-warm 1500 pnpm verify:static
step test-server 900 pnpm test
step test-client 900 pnpm test:client
echo done >> "$out/times.txt"
