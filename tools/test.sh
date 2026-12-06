#!/bin/sh
unset $(git rev-parse --local-env-vars)
[ $# -gt 0 ] || set -- ./src ./tools ./agent/bin ./agent/extensions
exec bun test --parallel --timeout=30000 "$@"
