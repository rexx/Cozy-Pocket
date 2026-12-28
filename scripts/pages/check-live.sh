#!/usr/bin/env bash
set -euo pipefail
# Also checked after a delayed environment approval or explicit recovery.
case "$1" in
  static) exit 0 ;;
  staging)
    [[ "$2" =~ ^[a-f0-9]{40}$ && "$2" == "$(git ls-remote --exit-code origin refs/heads/main | cut -f1)" ]] ;;
  preview|remove)
    [[ "$2" =~ ^[1-9][0-9]{0,8}$ && "$3" =~ ^[a-f0-9]{40}$ ]]
    resolved=$(ACTION=$1 VALUE=$2 bash scripts/pages/resolve.sh)
    if [[ "$1" == preview ]]; then grep -Fx "sha=$3" <<<"$resolved"; fi ;;
  *) exit 1 ;;
esac
