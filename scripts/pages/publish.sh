#!/usr/bin/env bash
set -euo pipefail
remote=https://github.com/rexx/Cozy-Pocket.git
git init -q -b pages-state state
git -C state remote add origin "$remote"

if [[ "$ACTION" != bootstrap ]]; then
  git -C state fetch --depth=1 origin refs/heads/pages-state
  git -C state switch --detach FETCH_HEAD
  previous=$(cat state/run)
  [[ "$previous" =~ ^[0-9]+$ ]]
  # An interrupted Pages deployment must not slip into an unrelated update.
  if [[ "$ACTION" == recover ]]; then
    [[ "$VALUE" == "$previous" ]]
  else
    [[ "$(gh api "repos/rexx/Cozy-Pocket/actions/runs/$previous" --jq .conclusion)" == success ]]
  fi
else
  [[ -z "$(git ls-remote --heads origin pages-state)" ]]
fi

if [[ "$ACTION" != recover ]]; then
  # Check PR state and immutable SHA again after the build.
  bash scripts/pages/resolve.sh > resolved
  grep -Fx "sha=$SOURCE" resolved
  grep -Fx "channel=$CHANNEL" resolved
  node scripts/pages/compose.mjs "$ACTION" "$CHANNEL" "$SOURCE"
fi
echo "$GITHUB_RUN_ID" > state/run
git -C state config user.name github-actions[bot]
git -C state config user.email '41898282+github-actions[bot]@users.noreply.github.com'
git -C state add --all
git -C state commit -m "$ACTION $CHANNEL $SOURCE (run $GITHUB_RUN_ID)"
gh auth setup-git
git -C state push origin HEAD:refs/heads/pages-state
echo "revision=$(git -C state rev-parse HEAD)" >> "$GITHUB_OUTPUT"
