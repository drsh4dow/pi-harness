#!/bin/sh
set -u
link=$2/home/.pi/agent
[ -d "$1" ] || { echo "$1 is not an agent folder." >&2; exit 2; }
[ "$link" -ef "$1" ] || { mkdir -p "$2/home/.pi" && ln -sT "$1" "$link"; } || { echo "$link is not $1. Start a fresh run folder." >&2; exit 2; }
