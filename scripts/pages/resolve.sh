#!/usr/bin/env bash
set -euo pipefail

# Only run from the trusted main checkout. Never interpolate dispatch input into shell.
sha=$GITHUB_SHA
case "$ACTION" in
  recover|rollback) [[ "$VALUE" =~ ^[0-9]+$ ]]; channel="" ;;
  staging)
    [[ -z "$VALUE" && "$sha" =~ ^[a-f0-9]{40}$ ]]
    main_sha=$(git ls-remote --exit-code origin refs/heads/main | cut -f1)
    [[ "$main_sha" =~ ^[a-f0-9]{40}$ ]]
    if [[ "$sha" != "$main_sha" ]]; then
      # A newer automatic main push supersedes this candidate, before any state write.
      [[ "${GITHUB_EVENT_NAME:-}" == push ]]
      message="Skipped superseded staging build: main advanced from $sha to $main_sha. No deployment."
      echo "$message" >&2
      if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then echo "$message" >> "$GITHUB_STEP_SUMMARY"; fi
      echo 'skip=true'
      exit 0
    fi
    channel=staging ;;
  preview|remove)
    [[ "$VALUE" =~ ^[1-9][0-9]{0,8}$ ]]
    pr=$(gh api "repos/rexx/Cozy-Pocket/pulls/$VALUE")
    jq -e '.base.ref == "main" and .head.repo.full_name == "rexx/Cozy-Pocket"' <<<"$pr" >/dev/null
    if [[ "$ACTION" == preview ]]; then
      jq -e '.state == "open"' <<<"$pr" >/dev/null
      sha=$(jq -r .head.sha <<<"$pr")
    else
      jq -e '.state == "closed"' <<<"$pr" >/dev/null
    fi
    channel=pr-$VALUE ;;
  production|bootstrap)
    [[ "$VALUE" =~ ^[a-f0-9]{40}$ ]]
    git rev-list --first-parent "$GITHUB_SHA" | grep -Fx "$VALUE" >/dev/null
    sha=$VALUE
    channel='' ;;
  *) exit 1 ;;
esac
[[ "$sha" =~ ^[a-f0-9]{40}$ ]]
printf 'sha=%s\nchannel=%s\n' "$sha" "$channel"
