#!/bin/bash
set -euo pipefail

# Publish all public ESM-only workspace packages (pnpm automatically applies
# each package's publishConfig and skips private packages such as @use-gpu/app).
pnpm -r publish --access public "$@"
