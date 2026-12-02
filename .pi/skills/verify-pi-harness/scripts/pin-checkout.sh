#!/bin/sh
set -eu
[ $# -eq 3 ] || { echo "usage: pin-checkout.sh <repo> <commit> <dir>" >&2; exit 2; }
unset $(git rev-parse --local-env-vars)
repo=$(realpath "$1")
dir=$3
[ ! -e "$dir" ] || { echo "$dir exists. Pin into a new folder." >&2; exit 2; }
commit=$(git -C "$repo" rev-parse --verify "$2^{commit}")
# A fetch copies the objects, so the pin shares no ref, object, hook or config with $repo and has no remote to push to.
git init -q "$dir"
git -C "$dir" fetch -q --no-tags "$repo" "$commit"
git -C "$dir" checkout -q --detach "$commit"
git -C "$dir" log -1 --format='pinned %h %s'
