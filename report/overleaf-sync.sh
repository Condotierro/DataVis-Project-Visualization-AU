#!/bin/bash
# Copies the report as it is on our Overleaf (https://dataviztex.amella.it) into report/ on the `overleaf`
# branch, commits it and pushes. It never touches main or your checkout: it works in a temporary worktree.
# Merge `overleaf` into main by hand when you want the text there.
#   OVERLEAF_PASSWORD=... report/overleaf-sync.sh
# Files deleted on Overleaf are not deleted here; files only in git (original-template/, screenshots.py) stay.
# Overleaf is where the report is written now: a change pushed to report/ on main must also be uploaded there.
set -euo pipefail

SITE=https://dataviztex.amella.it
PROJECT=6b12cf7813b59fab63759e3b
EMAIL=${OVERLEAF_EMAIL:-admin@dataviztex.amella.it}
: "${OVERLEAF_PASSWORD:?set OVERLEAF_PASSWORD}"
BRANCH=overleaf

root=$(git rev-parse --show-toplevel)
tmp=$(mktemp -d)
cleanup() { git -C "$root" worktree remove --force "$tmp/wt" 2>/dev/null || true; rm -rf "$tmp"; }
trap cleanup EXIT

jar=$tmp/cookies
csrf() { curl -fsS -b "$jar" -c "$jar" "$1" | grep -oE 'name="ol-csrfToken" content="[^"]+"' | sed -E 's/.*content="([^"]+)"/\1/'; }
token=$(csrf "$SITE/login")
curl -fsS -b "$jar" -c "$jar" -o /dev/null -H 'Content-Type: application/json' -X POST "$SITE/login" \
  --data "$(printf '{"email":"%s","password":"%s","_csrf":"%s"}' "$EMAIL" "$OVERLEAF_PASSWORD" "$token")"
curl -fsS -b "$jar" -o "$tmp/project.zip" "$SITE/project/$PROJECT/download/zip"

# With OVERLEAF_SYNC_STATE set (the cron job), stop quietly when the content is the same as last run.
# (Overleaf shuffles the entry order in the zip, so hash the files in sorted order.)
mkdir "$tmp/now" && unzip -q "$tmp/project.zip" -d "$tmp/now"
hash=$(cd "$tmp/now" && find . -type f -print0 | sort -z | xargs -0 sha256sum | sha256sum | cut -d' ' -f1)
if [ -n "${OVERLEAF_SYNC_STATE:-}" ] && [ "$(cat "$OVERLEAF_SYNC_STATE" 2>/dev/null)" = "$hash" ]; then
  exit 0
fi

git -C "$root" fetch -q origin
if git -C "$root" ls-remote --exit-code --heads origin "$BRANCH" >/dev/null; then
  # Changes to Overleaf's files pushed to main after the last sync are not on Overleaf: syncing now would
  # revert them. (Files only in git, like this script, don't count.)
  mapfile -t files < <(unzip -Z1 "$tmp/project.zip" | grep -v '/$' | sed 's|^|report/|')
  missed=$(git -C "$root" log --oneline "origin/$BRANCH..origin/main" -- "${files[@]}")
  if [ -n "$missed" ] && [ "${FORCE:-}" != 1 ]; then
    echo "$(date '+%F %T') main changed files that are on Overleaf; copy the changes there first (or FORCE=1):"
    echo "$missed"
    exit 1
  fi
  git -C "$root" worktree add -q -B "$BRANCH" "$tmp/wt" "origin/$BRANCH"
else
  git -C "$root" worktree add -q -B "$BRANCH" "$tmp/wt" origin/main
fi

unzip -q -o "$tmp/project.zip" -d "$tmp/wt/report"
cd "$tmp/wt"
git add -A report
if git diff --cached --quiet; then
  echo "Nothing changed on Overleaf since the last sync."
else
  git commit -q -m "docs(report): sync from Overleaf ($(date '+%Y-%m-%d %H:%M'))"
  git push -q origin "$BRANCH"
  echo "$(date '+%F %T') pushed to $BRANCH:"
  git show --stat --format='%h %s' HEAD | head -20
fi
[ -z "${OVERLEAF_SYNC_STATE:-}" ] || echo "$hash" > "$OVERLEAF_SYNC_STATE"
