#!/usr/bin/env bash
set -euo pipefail
if [[ $1 == verify ]]; then
	: "${PI_BOUNDARY_INPUTS:?run bun run gates or bun run check}"
	code=0
	output=$(bun run boundaries) || code=$?
	printf '%s\n' "$output"
	if (( code != 0 )); then exit "$code"; fi
	if [[ $output == *missing-swc-transpiler* || ! $output =~ \([1-9][0-9]*\ modules,\ [1-9][0-9]*\ dependencies\ cruised\) ]]; then
		echo 'boundaries: expected a nonempty SWC dependency graph. Check the install and .dependency-cruiser.json.' >&2
		exit 1
	fi
	if [[ $PI_BOUNDARY_INPUTS != uncached ]]; then
		after=$(bun run boundary-inputs)
		if [[ $after != "${PI_BOUNDARY_INPUTS%%:*}" ]]; then
			echo 'boundary inputs changed during validation. Run the check again.' >&2
			exit 1
		fi
	fi
	exit 0
fi

[[ $1 == inputs ]] || exit 2
shift
export LC_ALL=C
unset TAR_OPTIONS

for key in NODE_OPTIONS NODE_PATH BUN_OPTIONS LD_PRELOAD LD_LIBRARY_PATH SWC_BINARY_PATH BASH_ENV; do
	if [[ -n ${!key:-} ]]; then
		echo "$key can load code outside this install" >&2
		exit 1
	fi
done

if [[ ! -x node_modules/.bin/depcruise ]]; then
	echo 'missing local depcruise executable' >&2
	exit 1
fi

set -- "$@" node_modules patches bun.lock bunfig.toml package.json tsconfig.json .dependency-cruiser.json
for path in agent/node_modules agent/package.json; do
	if [[ -e $path ]]; then set -- "$@" "$path"; fi
done
find "$@" -type l -print0 | while IFS= read -r -d '' link; do
	if [[ $link != node_modules/*/.bin/* && $link != node_modules/.bin/* ]] ||
		[[ $(realpath -e -- "$link") != "$PWD"/node_modules/* ]]; then
		echo "untracked link target: $link" >&2
		exit 1
	fi
done

{
	uname -srm
	node --version
	bun --version
	sha256sum < "$(command -v node)"
	sha256sum < "$(command -v bun)"
	tar --sort=name --format=gnu --hard-dereference --mtime=@0 --owner=0 --group=0 --numeric-owner \
		--anchored --exclude=node_modules/.cache -cf - -- "$@"
} | sha256sum | cut -d ' ' -f1
