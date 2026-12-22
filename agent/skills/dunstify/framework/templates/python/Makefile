.PHONY: dev check gates check\:cold native-gates native-analysis

dev check gates check\:cold:
	node tools/workspace.ts $@

native-gates:
	sh tools/width.sh size-limits.txt src
	sh tools/file-size.sh size-limits.txt
	sh tools/expiry.sh size-limits.txt pyproject.toml
	sh tools/markdown.sh markdown-paths.txt
	found=$$(find src -name __pycache__ -prune -o \( -path '*/features/*/*' -o -path '*/client/*/*' -o -path '*/primitives/*/*' \) \( -type d -o -name '*.py' \) ! -name '_*' -print) || exit 1; [ -z "$$found" ] || printf '%s\n' "$$found" | awk '{ print $$0 " is importable past its edge file. Rename it with a leading underscore." } END { exit NR > 0 }'
	uv run ruff format --check .
	uv run python tools/registry.py --check
	$(MAKE) native-analysis

native-analysis:
	uv run ast-grep scan --rule rules/no-comments.yml src tests tools
	uv run ruff check .
	uv run lint-imports
	uv run vulture src --min-confidence 100
	uv run basedpyright
