#!/bin/sh
# A test's git commands must not reach a repository git exported to this run.
unset $(git rev-parse --local-env-vars)
# Bun's discovery skips hidden folders, so with no paths given, name .pi/skills too.
[ $# -gt 0 ] || set -- . ./.pi/skills
exec bun test --parallel --timeout=30000 "$@"
