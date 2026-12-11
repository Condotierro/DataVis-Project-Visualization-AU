#!/bin/bash
# Copies the report as it is on our Overleaf (https://dataviztex.amella.it) into report/ on the `overleaf`
# branch, commits it and pushes. It never touches main or your checkout: it works in a temporary worktree.
# Merge `overleaf` into main by hand when you want the text there.
#   OVERLEAF_PASSWORD=... [GITHUB_TOKEN=...] report/overleaf-sync.sh
# With GITHUB_TOKEN it also publishes Overleaf's compiled PDF to the site (see the end of the script).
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
  # A commit to main that changed Overleaf's files must be copied to Overleaf before a sync, or the sync
  # would revert it. (Files only in git, like this script, don't count.) Only commits after the last sync
  # are checked: each sync commit names the main commit it had seen ("Main-Seen:"); older sync commits
  # without it fall back to their date. A commit counts as copied when applying its change to Overleaf's
  # copy of a file leaves that copy as it is.
  mapfile -t files < <(unzip -Z1 "$tmp/project.zip" | grep -v '/$' | sed 's|^|report/|')
  seen=$(git -C "$root" log -1 --format='%(trailers:key=Main-Seen,valueonly)' "origin/$BRANCH" | head -1)
  if [ -n "$seen" ] && git -C "$root" cat-file -e "$seen^{commit}" 2>/dev/null; then
    range=("$seen..origin/main")
  else
    range=(--since="$(git -C "$root" log -1 --format=%cI "origin/$BRANCH")" origin/main)
  fi
  missed=
  for c in $(git -C "$root" rev-list "${range[@]}" -- "${files[@]}"); do
    for f in $(git -C "$root" diff-tree --no-commit-id --name-only -r "$c" -- "${files[@]}"); do
      now=$tmp/now/${f#report/}
      [ -f "$now" ] || continue
      git -C "$root" show "$c^:$f" > "$tmp/base" 2>/dev/null || : > "$tmp/base"
      git -C "$root" show "$c:$f" > "$tmp/main" 2>/dev/null || : > "$tmp/main"
      if ! git merge-file -p "$now" "$tmp/base" "$tmp/main" 2>/dev/null | cmp -s - "$now"; then
        missed+="$(git -C "$root" log -1 --format='%h %s' "$c") ($f)"$'\n'
      fi
    done
  done
  if [ -n "$missed" ] && [ "${FORCE:-}" != 1 ]; then
    echo "$(date '+%F %T') main changed files that are on Overleaf; copy the changes there first (or FORCE=1):"
    printf %s "$missed"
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
  git commit -q -m "docs(report): sync from Overleaf ($(date '+%Y-%m-%d %H:%M'))" \
    -m "Main-Seen: $(git -C "$root" rev-parse origin/main)"
  git push -q origin "$BRANCH"
  echo "$(date '+%F %T') pushed to $BRANCH:"
  git show --stat --format='%h %s' HEAD | head -20
fi

# With GITHUB_TOKEN set (the cron job), also publish the PDF exactly as Overleaf compiles it: it replaces
# chessviz-report.pdf on the rolling "report-latest" release, then the Pages deploy is started, which puts
# that file behind the site's Report link. If the compile fails, the last good PDF stays up.
if [ -n "${GITHUB_TOKEN:-}" ]; then
  REPO=Condotierro/DataVis-Project-Visualization-AU
  API=https://api.github.com/repos/$REPO
  gh_api() { curl -fsS -H "Authorization: Bearer $GITHUB_TOKEN" -H 'Accept: application/vnd.github+json' "$@"; }
  json() { python3 -c "import json,sys; d=json.load(sys.stdin); print($1)"; }

  token=$(csrf "$SITE/project/$PROJECT")
  curl -fsS -b "$jar" -c "$jar" -o "$tmp/compile.json" -H 'Content-Type: application/json' \
    -X POST "$SITE/project/$PROJECT/compile?auto_compile=false" \
    --data "$(printf '{"draft":false,"check":"silent","incrementalCompilesEnabled":true,"stopOnFirstError":false,"_csrf":"%s"}' "$token")"
  pdf=$(json "next((f['url'] for f in d.get('outputFiles', []) if f['path'] == 'output.pdf'), '') if d['status'] == 'success' else ''" < "$tmp/compile.json")
  if [ -z "$pdf" ]; then
    echo "$(date '+%F %T') Overleaf compile failed ($(json "d['status']" < "$tmp/compile.json")); the site keeps the last PDF."
  else
    curl -fsS -b "$jar" -o "$tmp/report.pdf" "$SITE$pdf"
    release=$(gh_api "$API/releases/tags/report-latest" 2>/dev/null || gh_api -X POST "$API/releases" \
      --data '{"tag_name":"report-latest","target_commitish":"overleaf","name":"Report (latest draft)","prerelease":true}')
    id=$(json "d['id']" <<<"$release")
    for asset in $(json "' '.join(str(a['id']) for a in d['assets'] if a['name'] == 'chessviz-report.pdf')" <<<"$release"); do
      gh_api -X DELETE "$API/releases/assets/$asset"
    done
    gh_api -o /dev/null -H 'Content-Type: application/pdf' --data-binary "@$tmp/report.pdf" \
      "https://uploads.github.com/repos/$REPO/releases/$id/assets?name=chessviz-report.pdf"
    gh_api -o /dev/null -X PATCH "$API/releases/$id" \
      --data "{\"body\":\"Compiled on Overleaf ($SITE) on $(date -u +'%Y-%m-%d %H:%M UTC').\"}"
    gh_api -X POST "$API/actions/workflows/deploy.yml/dispatches" --data '{"ref":"main"}'
    echo "$(date '+%F %T') published Overleaf's PDF to report-latest and started the Pages deploy."
  fi
fi
[ -z "${OVERLEAF_SYNC_STATE:-}" ] || echo "$hash" > "$OVERLEAF_SYNC_STATE"
