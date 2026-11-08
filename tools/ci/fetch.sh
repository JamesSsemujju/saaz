#!/bin/bash
# fetch.sh <url> <sha256> <out file>: download a pinned tool for CI, retrying when GitHub or a mirror is slow (a 504 on
# 8 Nov 2026 stopped the first CI run), and refuse it if its checksum is wrong. Every download CI makes goes through here.
set -euo pipefail
url="$1"; want="$2"; out="$3"
curl -fsSL --retry 6 --retry-delay 5 --retry-all-errors --connect-timeout 20 --max-time 300 -o "$out" "$url"
got="$(sha256sum "$out" | cut -d' ' -f1)"
[ "$got" = "$want" ] || { echo "Checksum mismatch for $url (got $got). Not using it."; rm -f "$out"; exit 1; }
