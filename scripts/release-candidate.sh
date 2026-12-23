#!/bin/bash
set -euo pipefail

if [ $# -eq 0 ]; then
  echo "Usage: $0 <version>" >&2
  exit 1
fi

VERSION="$1"
BASE_BRANCH="${BASE_BRANCH:-master}"
REMOTE="${REMOTE:-gitlab}"

git checkout "$BASE_BRANCH"
git checkout -B rc
pnpm version "$VERSION"
git push "$REMOTE" rc --force
git checkout "$BASE_BRANCH"
