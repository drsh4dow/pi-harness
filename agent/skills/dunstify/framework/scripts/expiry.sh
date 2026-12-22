#!/bin/sh
usage='usage: expiry.sh <file>...'
[ $# -ge 1 ] || { echo "$usage" >&2; exit 2; }
for file do
	[ -f "$file" ] && [ -r "$file" ] || { echo "$file is not a file. $usage" >&2; exit 2; }
done
clock_error() { echo "expiry: cannot determine the 90-day window with date" >&2; exit 2; }
today=$(date +%F) || clock_error
latest=$(date -d '+90 days' +%F 2>/dev/null || date -v+90d +%F) || clock_error
awk -v today="$today" -v latest="$latest" '
	BEGIN {
		format = "^[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]$"
		if (today !~ format || latest !~ format || latest <= today) {
			print "expiry: invalid date window", today, latest
			exit 2
		}
	}
	match($0, /until [0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]/) {
		date = substr($0, RSTART + 6, 10)
		if (date < today) { print FILENAME ":" FNR " expired on " date ". Fix the cause and delete the exception, or renew it with the user'"'"'s approval as an architecture change."; bad = 1 }
		if (date > latest) { print FILENAME ":" FNR " runs until " date ", past " latest ". An exception lasts at most 90 days, so set its date to " latest " or earlier."; bad = 1 }
	}
	END { if (bad) exit 1 }' "$@"
