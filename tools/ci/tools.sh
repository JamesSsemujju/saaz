#!/bin/bash
# tools.sh: the command-line tools CI needs that don't come from pip or npm, pinned with checksums (fetch.sh).
#   deno 2.1.4 (Edge Functions: lint, types, tests), actionlint 1.7.12 (workflow lint).
# 8 Nov 2026: actionlint used to come from the pip package actionlint-py, which has no ready-made build and downloads
# actionlint while installing. A GitHub time-out there failed the whole first CI run. Now it is one checked download.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; BIN="${TOOLS_BIN:-/usr/local/bin}"; T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
SUDO=""; [ -w "$BIN" ] || SUDO="sudo"
if ! command -v deno > /dev/null; then
  bash "$HERE/fetch.sh" https://github.com/denoland/deno/releases/download/v2.1.4/deno-x86_64-unknown-linux-gnu.zip \
    54a81939cccb2af114c4d0a68a554cf4a04b1f08728e70f663f83781de19d785 "$T/deno.zip"
  $SUDO unzip -oq "$T/deno.zip" -d "$BIN"
fi
if ! command -v actionlint > /dev/null; then
  bash "$HERE/fetch.sh" https://github.com/rhysd/actionlint/releases/download/v1.7.12/actionlint_1.7.12_linux_amd64.tar.gz \
    8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8 "$T/al.tgz"
  tar -xzf "$T/al.tgz" -C "$T" actionlint && $SUDO install -m 755 "$T/actionlint" "$BIN/actionlint"
fi
echo "Tools: $(deno --version | head -1), actionlint $(actionlint -version | head -1)"
