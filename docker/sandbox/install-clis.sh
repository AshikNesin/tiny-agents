#!/bin/sh
# Install the command-line tool bots and the owner expect on the sandbox,
# skipping it when it is already there: gh, GitHub's CLI
# (https://cli.github.com), from GitHub's signed apt repository.
#
#   install-clis.sh
#
# Runs as root. The Dockerfile runs this at build time; the entrypoint runs it
# again on every start, in the background, so an image built without network
# still gets gh on its first start. A gh the owner installed in ~/.local/bin
# counts as installed.
#
# Exits non-zero when gh is still missing afterwards.
set -u

USER_BIN=/home/exedev/.local/bin

have() {
  command -v "$1" >/dev/null 2>&1 || [ -x "$USER_BIN/$1" ]
}

install_gh() {
  KEYRING=/etc/apt/keyrings/githubcli-archive-keyring.gpg
  mkdir -p -m 755 /etc/apt/keyrings \
    && curl -fsSL --retry 3 -o "$KEYRING.new" https://cli.github.com/packages/githubcli-archive-keyring.gpg \
    && mv -f "$KEYRING.new" "$KEYRING" \
    && chmod 644 "$KEYRING" \
    && echo "deb [arch=$(dpkg --print-architecture) signed-by=$KEYRING] https://cli.github.com/packages stable main" \
      >/etc/apt/sources.list.d/github-cli.list \
    && apt-get update -qq \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends gh \
    || { rm -rf /var/lib/apt/lists/*; return 1; }
  rm -rf /var/lib/apt/lists/*
  gh --version | head -n 1
}

if have gh; then
  echo "gh: already installed"
  exit 0
fi
echo "gh: installing"
if ! install_gh || ! have gh; then
  echo "gh: install failed" >&2
  exit 1
fi
