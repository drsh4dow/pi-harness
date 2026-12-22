#!/bin/sh
usage='usage: file-size.sh <limits file> [<path>...]'
[ $# -ge 1 ] && [ -f "$1" ] && [ -r "$1" ] || { echo "$usage" >&2; exit 2; }
limits=$1
shift
git rev-parse 2>/dev/null || { echo "$PWD is outside a git repo. $usage" >&2; exit 2; }
g() { git --literal-pathspecs -c core.quotePath=false "$@"; }
fail() { echo "file-size: $*" >&2; exit 2; }
tmp=$(mktemp -d "${TMPDIR:-/tmp}/file-size.XXXXXXXX") && [ -d "$tmp" ] || fail "cannot create temporary directory"
trap 'rm -rf "$tmp"' EXIT
if ! g ls-files -co --exclude-standard --error-unmatch -- "$@" >"$tmp/listed" 2>"$tmp/errors" || [ -s "$tmp/errors" ]; then
	cat "$tmp/errors" >&2
	fail "git ls-files did not complete in $PWD"
fi
g ls-files --deleted -- "$@" >"$tmp/deleted" || fail "git cannot distinguish deleted files"
awk 'FILENAME == ARGV[1] { gone[$0]; next } !($0 in gone)' "$tmp/deleted" "$tmp/listed" >"$tmp/files" || fail "cannot reconcile deleted files"
[ -s "$tmp/files" ] || fail "git listed no files under ${*:-$PWD}"
g check-attr --stdin linguist-generated <"$tmp/files" >"$tmp/attrs" || fail "git check-attr failed"
if g grep --untracked --no-recurse-submodules -I -l -e '' -- "$@" >"$tmp/text"; then
	[ -s "$tmp/text" ] || fail "git grep reported a match but listed no files"
else
	[ "$?" -eq 1 ] && [ ! -s "$tmp/text" ] || fail "git grep failed"
fi
sed 's|^|./|' "$tmp/files" >"$tmp/relative" || fail "cannot prepare paths"
tr '\n' '\0' <"$tmp/relative" >"$tmp/args" || fail "cannot delimit paths"
xargs -0 wc -c <"$tmp/args" >"$tmp/sizes" || fail "cannot count bytes"
awk -v limits="$limits" -v tmp="$tmp" '
	function under(path, i) {
		for (i = 1; i in root; i++) if (root[i] == "." || index(path "/", root[i] "/") == 1) return 1
		return !(1 in root)
	}
	function folder(path, file) {
		for (file in size) if (index(file, path "/") == 1) return 1
		return 0
	}
	BEGIN {
		while ((status = getline line < limits) > 0) { split(line, field, " "); max[field[1]] = field[2]; baseline[field[1]] = field[3] == "baseline" }
		if (status < 0) { print "file-size: cannot read", limits; exit 2 }
		split("package-lock.json bun.lock bun.lockb yarn.lock pnpm-lock.yaml Cargo.lock uv.lock poetry.lock go.sum Gemfile.lock composer.lock", name, " ")
		for (i in name) lockfile[name[i]]
		for (i = 1; i < ARGC; i++) { root[i] = ARGV[i]; sub("/+$", "", root[i]); while (sub(/^\.\/+/, "", root[i])); if (root[i] == "") root[i] = "." }
		ARGV[1] = tmp "/files"; ARGV[2] = tmp "/attrs"; ARGV[3] = tmp "/text"; ARGV[4] = tmp "/sizes"; ARGC = 5
	}
	FILENAME == ARGV[1] { expected[$0]; next }
	FILENAME == ARGV[2] {
		if (sub(/: linguist-generated: (set|true)$/, "")) generated[$0]
		else sub(/: linguist-generated: .*/, "")
		attrs[$0]; next
	}
	FILENAME == ARGV[3] { text[$0]; next }
	match($0, /^ *[0-9]+ \.\//) { size[substr($0, RLENGTH + 1)] = $1 }
	END {
		for (file in expected) {
			if (!(file in attrs) || !(file in size)) { print "file-size: incomplete scan for", file; exit 2 }
			base = file
			sub(/.*\//, "", base)
			if (!((base in lockfile) || (file in generated) || size[file] > 0 && !(file in text))) tokens[file] = int((size[file] + 3) / 4)
		}
		for (path in baseline) if (baseline[path] && !(path in size) && under(path) && !folder(path)) tokens[path] = 0
		for (file in tokens) {
			cap = file in max ? max[file] : 5000
			if (tokens[file] > cap) { print file " is " tokens[file] " tokens, over the cap of " cap ". Apply the folder rule: make it a folder named for its concept, put what callers use in its edge file, and place each part by the placement order."; bad = 1 }
			else if (baseline[file] && tokens[file] < cap) { print file " is " tokens[file] " tokens. " (tokens[file] > 5000 ? "Lower its baseline line in " limits " to " tokens[file] "." : "Delete its baseline line in " limits "."); bad = 1 }
		}
		if (bad) exit 1
	}' "$@"
