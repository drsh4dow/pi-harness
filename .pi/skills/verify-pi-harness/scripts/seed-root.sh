#!/bin/sh
set -eu
usage="usage: seed-root.sh [--dry-run] <snapshot-dir> <agent-dir> <run-dir> <deadline-seconds> [provider/id]"
dry=
if [ "${1:-}" = --dry-run ]; then dry=1; shift; fi
[ $# -ge 4 ] || { echo "$usage" >&2; exit 2; }
snap=$(realpath "$1")
agent=$(realpath "$2")
run=$3
deadline=$4
model=${5:-}
skill=$(dirname "$(dirname "$(realpath "$0")")")
repo=$(git -C "$skill" rev-parse --show-toplevel)
checkout=$(dirname "$(dirname "$(realpath "$agent/skills")")")
manifest=$(jq -r .manifest "$snap/key.json")

bun "$skill/scripts/snapshot.ts" check "$repo/$manifest" "$snap" --repo "$checkout" || exit 3
[ ! -e "$run/exit.txt" ] || { echo "$run already holds a finished run. Seed a new run folder." >&2; exit 2; }
link=$run/home/.pi/agent
if [ -e "$link" ] || [ -L "$link" ]; then
	[ "$(realpath -q "$link")" = "$agent" ] || { echo "$link is not $agent. Start a fresh run folder." >&2; exit 2; }
fi

mkdir -p "$run/home"
rm -rf "$run/project"
git clone -q -b main "$snap/project.bundle" "$run/project"
git -C "$run/project" remote remove origin
echo "project $(git -C "$run/project" log -1 --format='%h %s')"

state=$(jq -r '.state // empty' "$snap/key.json")
if [ -n "$state" ]; then
	folder="$run/home/.local/state/pi-agent/$state"
	rm -rf "$folder"
	mkdir -p "$folder"
	cp -R "$snap/state/." "$folder/"
	echo "state $folder"
fi
cp "$snap/prompt.txt" "$run/prompt.txt"

if [ -n "$dry" ]; then
	echo "dry run: headless-root.sh $agent $run/project $run/prompt.txt $run $deadline $model"
	exit 0
fi
exec "$skill/scripts/headless-root.sh" "$agent" "$run/project" "$run/prompt.txt" "$run" "$deadline" ${model:+"$model"}
