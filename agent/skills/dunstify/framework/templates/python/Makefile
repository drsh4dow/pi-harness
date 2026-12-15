.PHONY: check gates native-gates

check gates:
	node tools/workspace.ts $@

native-gates:
	sh tools/width.sh size-limits.txt src
	sh tools/file-size.sh size-limits.txt
	sh tools/expiry.sh size-limits.txt pyproject.toml
	sh tools/markdown.sh markdown-paths.txt
	find src -name __pycache__ -prune -o \( -path '*/features/*/*' -o -path '*/client/*/*' -o -path '*/primitives/*/*' \) \( -type d -o -name '*.py' \) ! -name '_*' -print | awk '{ print $$0 " is importable past its edge file. Rename it with a leading underscore." } END { exit NR > 0 }'
	uv run ruff format --check .
	uv run python tools/registry.py --check
	uv run ast-grep scan --rule rules/no-comments.yml src tests tools
	uv run ruff check .
	uv run lint-imports
	uv run vulture src --min-confidence 100
	uv run basedpyright
