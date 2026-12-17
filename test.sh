#!/bin/bash
# Run unit tests (src/tests). Exit code 0 = all passed.
#   ./test.sh          → in Docker (reuses the running dev container if any)
#   ./test.sh --local  → local node (22.13+), no packages: tools/ts-register.mjs runs the TS sources
set -e
cd "$(dirname "$0")"

if [ "$1" != "--local" ] && command -v docker >/dev/null 2>&1; then
    CID=$(docker compose ps -q compiler 2>/dev/null || true)
    if [ -n "$CID" ] && [ "$(docker inspect -f '{{.State.Running}}' "$CID" 2>/dev/null)" = "true" ]; then
        exec docker compose exec -T compiler npm test
    else
        exec docker compose run --rm -T compiler npm test
    fi
fi

node gen-code.js
exec node --no-warnings=ExperimentalWarning --import ./tools/ts-register.mjs src/tests/node-runner.ts
