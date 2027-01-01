#!/usr/bin/env bash
# Called by test.mjs with disposable builds and a disposable Git server.
set -euo pipefail
base=$1
export GIT_CONFIG_GLOBAL="$base/gitconfig" GIT_CONFIG_NOSYSTEM=1
git config --global user.name Fixture
git config --global user.email fixture@example.invalid
git config --global url."$base/remote".insteadOf https://github.com/rexx/Cozy-Pocket.git
export GIT_ALLOW_PROTOCOL=file GITHUB_OUTPUT="$base/output"
git init -q --bare "$base/remote"
git init -q -b main "$base/trusted"
cp -r scripts "$base/trusted/"
cd "$base/trusted"
git add scripts
git commit -qm fixture
git remote add origin "$base/remote"
git push -q origin main
SOURCE=$(git rev-parse HEAD)
export SOURCE GITHUB_SHA=$SOURCE GITHUB_RUN_ID=100
cat > "$base/gh" <<'MOCK'
#!/bin/bash
[[ $1 == api ]] || exit 0
case $2 in
  */actions/*)
    id=${2%/attempts/1}; id=${id##*/}
    status=success
    if [[ "$id" == "${FAIL:-}" ]]; then status=failure; fi
    echo "{\"id\":$id,\"path\":\".github/workflows/deploy.yml\",\"status\":\"completed\",\"conclusion\":\"$status\"}" ;;
  *) echo "{\"base\":{\"ref\":\"main\"},\"head\":{\"repo\":{\"full_name\":\"${REPO:-rexx/Cozy-Pocket}\"},\"sha\":\"${PR_SHA:-$SOURCE}\"},\"state\":\"${STATUS:-open}\"}" ;;
esac
MOCK
chmod +x "$base/gh"
export PATH="$base:$PATH"
run() {
  export ACTION=$1 CHANNEL=$2 VALUE=$3 GITHUB_RUN_ID=$((GITHUB_RUN_ID+1))
  if [[ -d state ]]; then mv state "$base/old$GITHUB_RUN_ID"; fi
  if [[ -d incoming ]]; then mv incoming "$base/build$GITHUB_RUN_ID"; fi
  cp -r "$base/${CHANNEL:-prod}" incoming
  bash scripts/pages/publish.sh
}
head_state() { git --git-dir="$base/remote" rev-parse pages-state; }
deny() {
  local before
  before=$(head_state)
  if run "$@" > "$base/rejected" 2>&1; then echo "Unexpected acceptance: $*"; exit 1; fi
  [[ "$(head_state)" == "$before" ]]
}
run bootstrap '' "$SOURCE"
deny recover '' 101
deny rollback '' 101
run staging staging ''
REPO=fork/project deny preview pr-1 1
PR_SHA=deadbeef deny preview pr-1 1
run preview pr-1 1
run preview pr-2 2
deny remove pr-1 1
STATUS=closed run remove pr-1 1
diff -r "$base/pr-2" state/site/preview/pr-2
good=$(head_state)
echo 'bad candidate' >> "$base/prod/index.html"
run production '' "$SOURCE"
failed=$GITHUB_RUN_ID
FAIL=$failed deny staging staging ''
FAIL=$failed deny recover '' 101
FAIL=$failed run rollback '' "$failed"
git -C state diff --exit-code "$good" HEAD -- site staged-sha
git -C state merge-base --is-ancestor "$good" HEAD
run staging staging ''
FAIL=$GITHUB_RUN_ID run recover '' "$GITHUB_RUN_ID"
git -C state diff --exit-code HEAD^ HEAD -- site staged-sha
git commit -q --allow-empty -m advanced
git push -q origin main
deny staging staging ''
# An automatic staging push may be superseded before resolve or publish. Both
# paths must succeed without changing remote state or advertising an artifact.
export GITHUB_STEP_SUMMARY="$base/summary"
latest=$(git rev-parse HEAD)
resolved=$(GITHUB_SHA="$latest" GITHUB_EVENT_NAME=push ACTION=staging VALUE='' bash scripts/pages/resolve.sh)
grep -Fx "sha=$latest" <<<"$resolved"
[[ "$(GITHUB_EVENT_NAME=push ACTION=staging VALUE='' bash scripts/pages/resolve.sh)" == 'skip=true' ]]
grep -F 'Skipped superseded staging build' "$GITHUB_STEP_SUMMARY"
if GITHUB_EVENT_NAME=push ACTION=staging VALUE=unexpected bash scripts/pages/resolve.sh; then exit 1; fi
git remote set-url origin "$base/missing"
if GITHUB_EVENT_NAME=push ACTION=staging VALUE='' bash scripts/pages/resolve.sh; then exit 1; fi
git remote set-url origin "$base/remote"
: > "$GITHUB_OUTPUT"
before=$(head_state)
GITHUB_EVENT_NAME=push run staging staging ''
[[ "$(head_state)" == "$before" ]]
[[ "$(cat "$GITHUB_OUTPUT")" == 'skip=true' ]]
# After a candidate has been pushed, the deploy guard must still reject stale live state.
if GITHUB_EVENT_NAME=push bash scripts/pages/check-live.sh staging "$SOURCE"; then exit 1; fi
# A previous failed deployment is still a failure even for a stale push.
FAIL=$(git --git-dir="$base/remote" show pages-state:run) GITHUB_EVENT_NAME=push deny staging staging ''
# Poison remote state without allowing Git to materialize it in the next job.
git -C state update-index --add --cacheinfo "160000,$good,site/preview/pr-3"
git -C state commit -qm gitlink
git -C state push -q origin HEAD:pages-state
deny preview pr-1 1
[[ ! -e state/site ]]
git -C state fetch -q origin pages-state
git -C state switch -q --detach FETCH_HEAD
git -C state update-index --force-remove site/preview/pr-3
ln -s ../sibling state/site/staging-link
git -C state add site/staging-link
git -C state commit -qm link
git -C state push -q origin HEAD:pages-state
deny preview pr-1 1
[[ ! -e state/site ]]
