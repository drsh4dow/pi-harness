#!/bin/sh
usage='usage: expiry.sh <file>...'
[ $# -ge 1 ] || { echo "$usage" >&2; exit 2; }
for file do
	[ -f "$file" ] || { echo "$file is not a file. $usage" >&2; exit 2; }
done
awk -v today="$(date +%F)" '
	match($0, /until [0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]/) {
		date = substr($0, RSTART + 6, 10)
		if (date < today) { print FILENAME ":" FNR " expired on " date ". Fix the cause and delete the exception, or renew it with the user'"'"'s approval as an architecture change."; bad = 1 }
	}
	END { exit bad }' "$@"
