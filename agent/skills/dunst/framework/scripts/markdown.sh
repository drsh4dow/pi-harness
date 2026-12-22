#!/bin/sh
usage='usage: markdown.sh <paths file>'
[ $# -eq 1 ] && [ -f "$1" ] && [ -r "$1" ] || { echo "$usage" >&2; exit 2; }
git rev-parse 2>/dev/null || { echo "run inside a git repo. $usage" >&2; exit 2; }
paths=$1
fail() { echo "markdown: $*" >&2; exit 2; }
tmp=$(mktemp -d "${TMPDIR:-/tmp}/markdown.XXXXXXXX") && [ -d "$tmp" ] || fail "cannot create temporary directory"
trap 'rm -rf "$tmp"' EXIT
files=$tmp/files
patterns=$(cat <"$paths") || fail "cannot read $paths"
if ! git ls-files -co --exclude-standard >"$files" 2>"$tmp/errors" || [ -s "$tmp/errors" ]; then
	cat "$tmp/errors" >&2
	fail "git ls-files did not complete in $PWD"
fi
[ -s "$files" ] || git check-ignore -q -- "$paths" || fail "git listed no files, not even $paths"
bad=0
while IFS= read -r file; do
	case $file in *.md|*.md\") ;; *) continue ;; esac
	allowed=
	while IFS= read -r pattern; do
		[ -n "$pattern" ] || continue
		case $file in $pattern) allowed=1 ;; esac
	done <<EOF
$patterns
EOF
	[ "$allowed" ] || { echo "$file is markdown outside $paths. Say it in a name, a type, an assertion, a test or a commit message, or list the path in $paths as an architecture change."; bad=1; }
done <"$files" || fail "cannot read $files"
exit $bad
