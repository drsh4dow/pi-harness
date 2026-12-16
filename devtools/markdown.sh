#!/bin/sh
usage='usage: markdown.sh <paths file>'
[ $# -eq 1 ] && [ -f "$1" ] || { echo "$usage" >&2; exit 2; }
git rev-parse 2>/dev/null || { echo "run inside a git repo. $usage" >&2; exit 2; }
paths=$1
bad=0
listing=$(mktemp "${TMPDIR:-/tmp}/markdown.XXXXXXXX") || exit 2
trap 'rm -f "$listing"' EXIT
git ls-files -co --exclude-standard '*.md' >"$listing" || exit 2
while IFS= read -r file; do
	allowed=
	while IFS= read -r pattern; do
		[ -n "$pattern" ] || continue
		case $file in $pattern) allowed=1 ;; esac
	done <"$paths"
	[ "$allowed" ] || { echo "$file is markdown outside $paths. Say it in a name, a type, an assertion, a test or a commit message, or list the path in $paths as an architecture change."; bad=1; }
done <"$listing" || exit 2
exit $bad
