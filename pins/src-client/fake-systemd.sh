#!/bin/sh
# A fake systemctl and systemd-run: logs each call to $SYSTEMD_CALLS and exits with the code its env names.
printf '%s %s\n' "${0##*/}" "$*" >> "$SYSTEMD_CALLS"
case "${0##*/} $*" in
*is-active*) exit "${IS_ACTIVE:-3}" ;;
systemd-run*) [ -z "$RUN_FAILS" ] || { echo "Failed to connect to bus: No medium found" >&2; exit 1; } ;;
*stop*) exit "${STOP_CODE:-0}" ;;
esac
