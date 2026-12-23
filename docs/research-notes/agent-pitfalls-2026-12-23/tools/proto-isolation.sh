#!/bin/bash
# Prototype: does sharing one module registry across server test files (isolate:false) cost reliability,
# and what does isolating every file cost in time? Run from a checkout with deps installed.
out=${1:?out dir}
for i in 1 2 3; do
  s=$(date +%s); pnpm test > $out/shared-$i.log 2>&1; echo "shared run $i exit=$? secs=$(( $(date +%s)-s ))" >> $out/summary.txt
done
sed -i 's/isolate: false,/isolate: true,/' vitest.config.server.ts
for i in 1 2; do
  s=$(date +%s); pnpm test > $out/isolated-$i.log 2>&1; echo "isolated run $i exit=$? secs=$(( $(date +%s)-s ))" >> $out/summary.txt
done
git checkout -q vitest.config.server.ts
