# Skip current wrappers by this script and older layouts by $marker. Leave set -f and IFS=: on.
name=${self##*/}
path="$PATH:"
set -f
IFS=:
for dir in $path; do
	candidate=${dir:-.}/$name
	if [ -f "$candidate" ] && [ -x "$candidate" ] && real=$(readlink -f "$candidate") && [ ! -f "${real%/*}/cmd/find-real.sh" ] && [ ! -f "${real%/*}/$marker" ] && [ ! -f "${real%/*}/cmd/$marker" ]; then
		if [ "${real##*/}" = mise ] && ! "$real" which "$name" >/dev/null 2>&1; then
			continue
		fi
		return
	fi
done
echo "$name: no $name on PATH but $self" >&2
exit 127
