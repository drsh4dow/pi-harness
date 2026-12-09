#!/bin/sh
usage='usage: file-size.sh <limits file> [<path>...]'
[ $# -ge 1 ] && [ -f "$1" ] && [ -r "$1" ] || { echo "$usage" >&2; exit 2; }
limits=$1
shift
git rev-parse 2>/dev/null || { echo "$PWD is outside a git repo. $usage" >&2; exit 2; }
g() { git --literal-pathspecs -c core.quotePath=false "$@"; }
files=$(g ls-files -co --exclude-standard -- "$@")
{ [ -z "$files" ] || {
	printf '%s\n' "$files" | g check-attr --stdin linguist-generated
	g grep --untracked --no-recurse-submodules -I -l -e '' -- "$@" | sed 's/^/text /'
	printf '%s\n' "$files" | sed 's|^|./|' | tr '\n' '\0' | xargs -0 wc -c 2>/dev/null
}; } | awk -v limits="$limits" '
	function under(path, i) {
		for (i = 1; i in root; i++) if (root[i] == "." || index(path "/", root[i] "/") == 1) return 1
		return !(1 in root)
	}
	function folder(path, file) {
		for (file in size) if (index(file, path "/") == 1) return 1
		return 0
	}
	BEGIN {
		while ((getline line < limits) > 0) { split(line, field, " "); max[field[1]] = field[2]; baseline[field[1]] = field[3] == "baseline" }
		split("package-lock.json bun.lock bun.lockb yarn.lock pnpm-lock.yaml Cargo.lock uv.lock poetry.lock go.sum Gemfile.lock composer.lock", name, " ")
		for (i in name) lockfile[name[i]]
		for (i = 1; i < ARGC; i++) { root[i] = ARGV[i]; sub("/+$", "", root[i]); while (sub(/^\.\/+/, "", root[i])); if (root[i] == "") root[i] = "." }
		ARGC = 1
	}
	/: linguist-generated: [^:]*$/ { if (sub(/: linguist-generated: (set|true)$/, "")) generated[$0]; next }
	sub(/^text /, "") { text[$0]; next }
	match($0, /^ *[0-9]+ \.\//) { size[substr($0, RLENGTH + 1)] = $1 }
	END {
		for (file in size) {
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
		exit bad
	}' "$@"
