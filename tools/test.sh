#!/bin/sh
unset $(git rev-parse --local-env-vars)
[ $# -gt 0 ] || set -- . ./.pi/skills
exec bun test --parallel --timeout=30000 "$@"
