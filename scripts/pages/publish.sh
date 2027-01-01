#!/usr/bin/env bash
set -euo pipefail
remote=https://github.com/rexx/Cozy-Pocket.git
[[ ! -e state && ! -L state ]]
git init -q -b pages-state state
git -C state remote add origin "$remote"

conclusion() {
  [[ "$1" =~ ^[0-9]+$ ]]
  gh api "repos/rexx/Cozy-Pocket/actions/runs/$1/attempts/1" |
    jq -er --arg id "$1" 'select((.id|tostring) == $id and .status == "completed" and .path == ".github/workflows/deploy.yml") | .conclusion'
}

if [[ "$ACTION" == bootstrap ]]; then
  heads=$(git ls-remote --heads origin pages-state)
  [[ -z "$heads" ]]
else
  git -C state fetch --no-tags origin refs/heads/pages-state
  node scripts/pages/tree.mjs FETCH_HEAD
  git -C state switch --detach FETCH_HEAD
  node scripts/pages/compose.mjs check
  previous=$(cat state/run)
  [[ "$previous" =~ ^[0-9]+$ ]]
  result=$(conclusion "$previous")
  if [[ "$ACTION" == recover || "$ACTION" == rollback ]]; then
    [[ "$VALUE" == "$previous" && "$result" == failure ]]
    if [[ "$ACTION" == rollback ]]; then
      good=$(cat state/last-good)
      [[ "$good" =~ ^[0-9a-f]{40}$ ]]
      git -C state merge-base --is-ancestor "$good" HEAD
      node scripts/pages/tree.mjs "$good"
      good_run=$(git -C state show "$good:run")
      [[ "$good_run" =~ ^[0-9]+$ && "$(conclusion "$good_run")" == success ]]
      git -C state restore --source="$good" --staged --worktree -- .
      echo "$good" > state/last-good
    fi
  else
    [[ "$result" == success ]]
    # Record only a confirmed deployment, never a pending candidate.
    git -C state rev-parse HEAD > state/last-good
  fi
fi

if [[ "$ACTION" != recover && "$ACTION" != rollback ]]; then
  node scripts/pages/compose.mjs "$ACTION" "$CHANNEL" "$SOURCE"
fi
case "$ACTION" in
  recover) ;; # Keep the failed candidate's source checks.
  preview|remove) echo "$ACTION $VALUE $SOURCE" > state/live ;;
  staging) echo "staging $SOURCE" > state/live ;;
  *) echo static > state/live ;;
esac
echo "$GITHUB_RUN_ID" > state/run
node scripts/pages/compose.mjs check
git -C state config user.name 'github-actions[bot]'
git -C state config user.email '41898282+github-actions[bot]@users.noreply.github.com'
git -C state add --all
tree=$(git -C state write-tree)
node scripts/pages/tree.mjs "$tree" "$ACTION" "$CHANNEL"
if [[ "$ACTION" == rollback ]]; then
  git -C state diff --exit-code "$good" "$tree" -- site staged-sha
fi
git -C state commit -m "$ACTION $CHANNEL $SOURCE (run $GITHUB_RUN_ID)"
gh auth setup-git
verify_source() {
  bash scripts/pages/resolve.sh > resolved
  if [[ "$(cat resolved)" == 'skip=true' ]]; then
    # Resolve emits skip only for a confirmed superseding push. Never make the
    # pages-state commit visible or upload an artifact for a skipped candidate.
    [[ "$ACTION" == staging && "$CHANNEL" == staging && -z "$VALUE" &&
       "$SOURCE" == "$GITHUB_SHA" && "${GITHUB_EVENT_NAME:-}" == push ]]
    echo 'skip=true' >> "$GITHUB_OUTPUT"
    exit 0
  fi
  grep -Fx "sha=$SOURCE" resolved
  grep -Fx "channel=$CHANNEL" resolved
}
verify_source
read -ra live < state/live
if [[ "$ACTION" == staging && "${GITHUB_EVENT_NAME:-}" == push ]]; then
  [[ "${live[*]}" == "staging $SOURCE" ]]
  # Repeat the same trusted main comparison immediately before the push.
  verify_source
else
  bash scripts/pages/check-live.sh "${live[@]}"
fi
echo "live=${live[*]}" >> "$GITHUB_OUTPUT"
git -C state push origin HEAD:refs/heads/pages-state
echo "revision=$(git -C state rev-parse HEAD)" >> "$GITHUB_OUTPUT"
