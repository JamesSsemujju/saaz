#!/bin/bash
# fetch.sh <url> <sha256> <out file>: download a pinned tool for CI, retrying when GitHub or a mirror is slow (a 504 on
# 8 Nov 2026 stopped the first CI run), and refuse it if its checksum is wrong. Every download CI makes goes through here.
# No fixed --retry-delay: curl then backs off exponentially (1 s, 2 s, 4 s... capped) and honours a server's Retry-After,
# so a rate-limited mirror is not hammered every 5 seconds.
set -euo pipefail
url="$1"; want="$2"; out="$3"
curl -fsSL --retry 7 --retry-all-errors --retry-max-time 240 --connect-timeout 20 --max-time 300 -o "$out" "$url"
got="$(sha256sum "$out" | cut -d' ' -f1)"
[ "$got" = "$want" ] || { echo "Checksum mismatch for $url (got $got). Not using it."; rm -f "$out"; exit 1; }
