#!/bin/bash
set -euo pipefail

pnpm -r publish --access public --no-git-checks "$@"
