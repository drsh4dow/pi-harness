#!/bin/sh
set -eu

checkout=$(realpath "${PHI_ROUTER_CHECKOUT:?a built phi-router checkout}")
scenario=$(realpath "$(dirname "$0")/openrouter-login.scenario.ts")
human=$(mktemp -d /tmp/phi-human-XXXXXX)
trap 'rm -rf "$human"' EXIT

mkdir -p "$human/.pi/agent"
chmod 700 "$human/.pi" "$human/.pi/agent"
printf '{"defaultTools":["+codemode"]}\n' >"$human/.pi/agent/settings.json"
printf '{"openrouter":{"type":"api_key","key":"fake-openrouter-key"}}\n' >"$human/.pi/agent/auth.json"
chmod 600 "$human/.pi/agent/auth.json"

env -i \
	HOME="$human" \
	PATH="${PATH:?a PATH with bun and pi on it}" \
	XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:?}" \
	TMPDIR=/tmp \
	PI_DRIVER_SERVICE=1 \
	PHI_ROUTER_CHECKOUT="$checkout" \
	bun "$scenario"
