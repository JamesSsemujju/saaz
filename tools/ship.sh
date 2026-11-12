#!/bin/bash
# ship.sh: put the newest Saaz zip into the repo (folders mirrored: removed files go too), build, check, and push.
# 8 Nov 2026 (engineering standard): a quick gate runs before anything is committed (build, links, weight budgets, secrets,
# vendored versions; needs only python3). Pushing starts CI on GitHub; the live site changes only after CI passes
# (.github/workflows/deploy.yml). Watch it under the repo's Actions tab.
# Working folder: /Users/james/Desktop/Saaz (zips go here, the repo is saaz/ inside it).
# Usage (from anywhere):  bash ~/Desktop/Saaz/saaz/tools/ship.sh
# Optional: SAAZ_REPO=/path/to/saaz  SAAZ_ZIP=/path/to/file.zip
set -euo pipefail

WORK="$HOME/Desktop/Saaz"
if [ -n "${SAAZ_REPO:-}" ]; then REPO="$SAAZ_REPO"
elif [ -d "$WORK/.git" ]; then REPO="$WORK"
else REPO="$WORK/saaz"; fi
ZIP="${SAAZ_ZIP:-$(ls -t "$WORK"/Saaz_Platform_*.zip "$HOME"/Downloads/Saaz_Platform_*.zip 2>/dev/null | head -1 || true)}"

[ -d "$REPO/.git" ] || { echo "No repo at $REPO. Clone it first (see README, Shipping)."; exit 1; }
[ -n "$ZIP" ] && [ -f "$ZIP" ] || { echo "No Saaz_Platform_*.zip in $WORK or Downloads."; exit 1; }

cd "$REPO"
echo "Zip:  $(basename "$ZIP")"
git pull --ff-only origin main
# The zip holds the whole project. Mirror its folders, so files removed in the zip are removed here too
# (unzipping on top kept old files, e.g. src/pages/admin.html, which then broke the build).
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
unzip -oq "$ZIP" -d "$TMP"
# 9 Nov 2026: a zip made from the folder above the project has everything inside one saaz/ folder. Use that folder.
if [ ! -f "$TMP/build.py" ] && [ -f "$TMP/saaz/build.py" ]; then TMP="$TMP/saaz"; fi
# 30 Oct 2026: a zip of only the changed files would wipe the rest of each folder. Refuse it before anything is touched.
for need in build.py src/data/site.json src/scripts/app-core.js supabase/marketplace_1_tables.sql tests/README.md; do
  [ -f "$TMP/$need" ] || { echo "This zip is not the whole project ($need is missing). Nothing was changed. Ask for a full zip."; exit 1; }
done
for d in src supabase tools tests project-docs brand .github; do
  if [ -d "$TMP/$d" ]; then rm -rf "${REPO:?}/$d"; cp -R "$TMP/$d" "$REPO/$d"; fi
done
for f in build.py README.md CLAUDE.md ruff.toml .gitignore; do if [ -f "$TMP/$f" ]; then cp "$TMP/$f" "$REPO/$f"; fi; done
# 11 Nov 2026: project skills for coding agents (only .claude/skills; anything else of yours in .claude stays untouched)
if [ -d "$TMP/.claude/skills" ]; then mkdir -p "$REPO/.claude"; rm -rf "$REPO/.claude/skills"; cp -R "$TMP/.claude/skills" "$REPO/.claude/skills"; fi
python3 build.py
# Quick gate: refuse to commit anything that fails it. CI on GitHub runs the full gate and every test suite after the push.
gate_ok=1
python3 tools/ci/budgets.py || gate_ok=0
python3 tools/ci/secret_scan.py || gate_ok=0
python3 tools/ci/vendor_check.py || gate_ok=0
if [ $gate_ok = 0 ]; then
  git reset -q; echo "Quick gate failed (lines above). Nothing was committed or pushed. Send the message above to Claude."; exit 1
fi
git add -A docs src supabase tools tests project-docs brand .github build.py README.md $( [ -d .claude/skills ] && echo .claude/skills ) $(for f in CLAUDE.md ruff.toml .gitignore; do [ -f "$f" ] && echo "$f"; done)

if git diff --cached --quiet; then
  ahead=$(git rev-list --count origin/main..HEAD 2>/dev/null || echo 0)
  if [ "$ahead" -gt 0 ]; then
    echo "$ahead saved update(s) not on GitHub yet. Pushing now."
    git push origin main && echo "Pushed. CI is checking it now. With Pages set to GitHub Actions, the site updates only when CI passes (about 15 minutes, Actions tab)."
  else
    echo "Nothing changed. Nothing to push."
  fi
  exit 0
fi
git diff --cached --stat | tail -1
read -r -p "Push to the live site? (y/n) " answer
case "$answer" in [yY]|[yY][eE][sS]) answer=y;; esac
if [ "$answer" = "y" ]; then
  git commit -q -m "Update from $(basename "$ZIP")"
  git push origin main
  echo "Pushed. CI is checking it now. With Pages set to GitHub Actions, the site updates only when CI passes (about 15 minutes, Actions tab)."
else
  git reset -q
  echo "Not pushed. Files are unpacked in $REPO but not committed."
fi
