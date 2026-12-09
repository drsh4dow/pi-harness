#!/bin/sh
# A fake agy: logs each call to $AGY_CALLS and installs a plugin the way agy does.
printf '%s\n' "$*" >> "$AGY_CALLS"
case "$1 $2" in
"plugin validate") [ -z "$AGY_REFUSE" ] || { echo "plugin.json: refused" >&2; exit 1; } ;;
"plugin install")
	rm -rf "$HOME/.gemini/config/plugins/pi-harness"
	mkdir -p "$HOME/.gemini/config/plugins"
	cp -R "$3" "$HOME/.gemini/config/plugins/pi-harness"
	;;
*) exit 2 ;;
esac
