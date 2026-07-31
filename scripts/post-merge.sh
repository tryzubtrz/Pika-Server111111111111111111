#!/bin/bash
set -e

pnpm install --frozen-lockfile

# Apply any new schema changes to the dev database (non-interactive)
pnpm --filter @workspace/db run push --force

# Rebuild compiled DB types so dependent packages see the new schema
cd lib/db && npx tsc --build && cd -
