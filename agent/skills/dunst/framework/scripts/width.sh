#!/bin/sh
usage='usage: width.sh <limits file> <source root>...'
[ $# -ge 2 ] && [ -f "$1" ] && [ -r "$1" ] || { echo "$usage" >&2; exit 2; }
limits=$1
shift
fail() { echo "width: $*" >&2; exit 2; }
in_git=
if git rev-parse 2>/dev/null; then
	in_git=1
else
	[ "$?" -eq 128 ] || fail "git rev-parse failed in $PWD"
	dir=$PWD
	while [ -n "$dir" ]; do
		[ ! -e "$dir/.git" ] || fail "cannot open $dir/.git"
		dir=${dir%/*}
	done
fi
for root do
	[ -d "$root" ] || { echo "$root is not a folder. $usage" >&2; exit 2; }
	[ -z "$in_git" ] || { git check-ignore -q "$root" 2>/dev/null; [ $? -le 1 ]; } || { echo "$root is outside this git repo. $usage" >&2; exit 2; }
done
tmp=$(mktemp -d "${TMPDIR:-/tmp}/width.XXXXXXXX") && [ -d "$tmp" ] || fail "cannot create temporary directory"
trap 'rm -rf "$tmp"' EXIT
find "$@" -print >"$tmp/paths" || fail "find failed under $*"
if [ "$in_git" ]; then
	git check-ignore --stdin -nv <"$tmp/paths" >"$tmp/ignored" || [ "$?" -eq 1 ] || fail "git check-ignore failed under $*"
fi
awk -v limits="$limits" -v git="$in_git" -v ignored="$tmp/ignored" '
		BEGIN {
			while ((status = getline line < limits) > 0) { split(line, field, " "); max[field[1]] = field[2]; baseline[field[1]] = field[3] == "baseline" }
			if (status < 0) { print "width: cannot read", limits; exit 2 }
			for (i = 1; i < ARGC; i++) { roots[ARGV[i]]; root[i] = ARGV[i]; sub("/+$", "", root[i]) }
			ARGC = 1
		}
		{
			if ($0 in roots) seen[$0]
			if (git) {
				if ((getline result < ignored) != 1 || result !~ /\t/) { print "width: missing ignore result for", $0; exit 2 }
				if (result !~ /^::\t/) next
			}
			if ($0 in roots) next
			listed[$0] = 1
		}
		sub("/[^/]*$", "") { count[$0]++ }
		END {
			for (path in roots) if (!(path in seen)) { print "width: find did not list", path; exit 2 }
			for (path in baseline) for (i in root) if (baseline[path] && !(path in listed) && index(path "/", root[i] "/") == 1) count[path] += 0
			for (dir in count) {
				cap = dir in max ? max[dir] : 20
				if (count[dir] > cap) { print dir " holds " count[dir] " entries, over " cap ". Folder rule: move each concept into a folder named for it, with its edge file inside."; bad = 1 }
				else if (baseline[dir] && count[dir] < cap) { print dir " holds " count[dir] " entries. " (count[dir] > 20 ? "Lower its baseline line in " limits " to " count[dir] "." : "Delete its baseline line in " limits "."); bad = 1 }
			}
			if (bad) exit 1
		}' "$@" <"$tmp/paths"
