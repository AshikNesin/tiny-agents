#!/bin/sh
# Prints the path of the pinned gitleaks (scripts/gitleaks-pin.sh): one on PATH
# only at that version, else the copy in the user cache dir, downloaded and
# sha256-checked there the first time. With none of those it exits 1 naming
# the fix, so the pre-commit secret scan never skips.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
. "$here/gitleaks-pin.sh"

cache="${XDG_CACHE_HOME:-$HOME/.cache}/tiny-agents/gitleaks-$GITLEAKS_VERSION"
bin="$cache/gitleaks"

fail() {
  echo "Secret scan: $1" >&2
  echo "Fix: reconnect and commit again (the hook downloads gitleaks $GITLEAKS_VERSION once, to $cache), or put gitleaks $GITLEAKS_VERSION on PATH." >&2
  exit 1
}

if command -v gitleaks >/dev/null 2>&1 && [ "$(gitleaks version 2>/dev/null)" = "$GITLEAKS_VERSION" ]; then
  command -v gitleaks
  exit 0
fi
if [ -x "$bin" ]; then
  echo "$bin"
  exit 0
fi

case "$(uname -s)" in
  Linux) os=linux ;;
  Darwin) os=darwin ;;
  *) fail "no pinned gitleaks build for $(uname -s)." ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) arch=x64 ;;
  arm64 | aarch64) arch=arm64 ;;
  *) fail "no pinned gitleaks build for $(uname -m)." ;;
esac
eval "sha=\$GITLEAKS_SHA256_${os}_${arch}"

asset="gitleaks_${GITLEAKS_VERSION}_${os}_${arch}.tar.gz"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
echo "Secret scan: downloading gitleaks $GITLEAKS_VERSION to $cache" >&2
curl -fsSL --retry 2 --connect-timeout 10 --max-time 120 -o "$tmp/$asset" \
  "https://github.com/gitleaks/gitleaks/releases/download/v$GITLEAKS_VERSION/$asset" 2>/dev/null ||
  { command -v gh >/dev/null 2>&1 &&
    gh release download "v$GITLEAKS_VERSION" -R gitleaks/gitleaks -p "$asset" -O "$tmp/$asset" >/dev/null 2>&1; } ||
  fail "gitleaks $GITLEAKS_VERSION is not installed and could not be downloaded."

actual=$( (sha256sum "$tmp/$asset" 2>/dev/null || shasum -a 256 "$tmp/$asset") | cut -d' ' -f1)
[ "$actual" = "$sha" ] || fail "the downloaded $asset does not match its pinned sha256."

tar -xzf "$tmp/$asset" -C "$tmp" gitleaks
mkdir -p "$cache"
mv "$tmp/gitleaks" "$bin.$$"
chmod +x "$bin.$$"
mv "$bin.$$" "$bin"
echo "$bin"
