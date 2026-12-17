#!/bin/bash
# Dev run; Ctrl+C stops everything.
#   ./run.sh           → local, no Docker (Node 22.13+): gen-code --watch, tsc --watch if installed,
#                        dev server with live reload on http://127.0.0.1:8080 (src/ as native modules, no bundle)
#   ./run.sh --docker  → Docker, the CI toolchain (typescript 6.0.3, esbuild bundle), live-server on http://localhost:8080

set -e
BASEDIR=$(dirname "$0")
cd "$BASEDIR"
clear || true

if [ "$1" = "--docker" ]; then
    docker compose down
    exec docker compose up --build
fi

if ! node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 13) ? 0 : 1)'; then
    echo "The local run needs Node 22.13+ (found $(node -v)). Use ./run.sh --docker"
    exit 1
fi

# Background jobs of a script ignore Ctrl+C: stop them when the script ends
cleanup() { trap - EXIT; kill $(jobs -p) 2>/dev/null || true; }
trap cleanup EXIT
trap 'exit 130' INT TERM

node gen-code.js --watch &
if command -v tsc >/dev/null 2>&1; then
    echo "Type check: tsc $(tsc -v | cut -d' ' -f2) in watch mode (CI uses 6.0.3)"
    # Polling: fs.watch needs a descriptor per file where FSEvents is unavailable
    tsc --noEmit --watch --preserveWatchOutput --watchFile dynamicPriorityPolling --watchDirectory dynamicPriorityPolling &
else
    echo "tsc is not installed: no type check while running (./run.sh --docker has it)"
fi
node --no-warnings=ExperimentalWarning tools/dev-server.mjs 8080
