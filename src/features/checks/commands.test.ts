import { expect, test } from "bun:test";

import { throughCheck, wrapChecks } from "./commands.ts";

const wrap = throughCheck("C ");

const rows: ReadonlyArray<readonly [string, string]> = [
	["bun run check", "C bun run check"],
	["bun test src/a.test.ts", "C bun test src/a.test.ts"],
	["npm run test:unit -- --watch=false", "C npm run test:unit -- --watch=false"],
	[
		"just check && just test-cov && just test-integration",
		"C just check && C just test-cov && C just test-integration",
	],
	["make -C api test", "C make -C api test"],
	["uv run pytest -x tests/unit", "C uv run pytest -x tests/unit"],
	["python -m pytest", "C python -m pytest"],
	["cargo test --all", "C cargo test --all"],
	["npx vitest run", "C npx vitest run"],
	["cd /w && bun run check 2>&1 | tail -5", "cd /w && C bun run check 2>&1 | tail -5"],
	["bun run check > /tmp/check.log 2>&1; echo $?", "C bun run check > /tmp/check.log 2>&1; echo $?"],
	["CI=1 FOO='a b' bun test", "C env CI=1 FOO='a b' bun test"],
	["timeout 600 just test", "C timeout 600 just test"],
	["env CI=1 bun test", "C env CI=1 bun test"],
	['nice env -i PATH="$PATH" pytest', 'C nice env -i PATH="$PATH" pytest'],
	["nice time bun test", "C nice time bun test"],
	["bun --cwd sub test", "C bun --cwd sub test"],
	["pnpm -C api run lint", "C pnpm -C api run lint"],
	["yarn --cwd=web test:unit", "C yarn --cwd=web test:unit"],
	["npm run --prefix web check", "C npm run --prefix web check"],
	["if bun test; then echo ok; fi", "if C bun test; then echo ok; fi"],
	["(cd sub && pytest)", "(cd sub && C pytest)"],
	["git log\nbun run lint", "git log\nC bun run lint"],
	["bun run types", "C bun run types"],
	["bun run boundaries", "C bun run boundaries"],
	["bun run sg", "C bun run sg"],
	["bun run width", "C bun run width"],
	["bun run knip", "C bun run knip"],
	["bun run fmt:check", "C bun run fmt:check"],
	["oxfmt --check", "C oxfmt --check"],
	["bunx oxfmt src --check", "C bunx oxfmt src --check"],
	["tsc --noEmit -p .", "C tsc --noEmit -p ."],
	["bunx oxlint src", "C bunx oxlint src"],
	["bun tests/run.ts", "bun tests/run.ts"],
	["bun run fmt", "bun run fmt"],
	["oxfmt src && echo --check", "oxfmt src && echo --check"],
	["bun run build", "bun run build"],
	["bun --cwd sub build", "bun --cwd sub build"],
	["env | grep test", "env | grep test"],
	["just fmt", "just fmt"],
	["make build && echo test", "make build && echo test"],
	["git commit -m 'bun test passes'", "git commit -m 'bun test passes'"],
	['echo "just check; bun test"', 'echo "just check; bun test"'],
	['echo "a; bun test x"', 'echo "a; bun test x"'],
	["echo 'a; bun test x'", "echo 'a; bun test x'"],
	["# bun test\ngit status", "# bun test\ngit status"],
	["# a; bun test x\ngit status", "# a; bun test x\ngit status"],
	["cat > run.sh <<'EOF'\nbun test\nEOF\nbash run.sh", "cat > run.sh <<'EOF'\nbun test\nEOF\nbash run.sh"],
	["cat <<EOF > a\nbun test\nEOF\nbun test", "cat <<EOF > a\nbun test\nEOF\nC bun test"],
	["grep -c x <<< 'bun test'", "grep -c x <<< 'bun test'"],
];

test.each(rows)("%p runs its checks through the prefix", (line, expected) => {
	expect(wrap(line)).toBe(expected);
});

test("wrapChecks quotes the check bin and lowers a leaf's priority, and leaves other commands alone", () => {
	const bin = "/a b/agent/bin/check";

	expect([
		wrapChecks({ bin, env: {} })("bun test"),
		wrapChecks({ bin, env: { PI_OWNED_WORK_ROLE: "owner" } })("cd x && bun run check"),
		wrapChecks({ bin, env: { PI_OWNED_WORK_ROLE: "leaf" } })("bun test"),
		wrapChecks({ bin, env: { PI_OWNED_WORK_ROLE: "leaf" } })("git status"),
	]).toEqual([
		`'${bin}' -- bun test`,
		`cd x && '${bin}' -- bun run check`,
		`'${bin}' --nice -- bun test`,
		"git status",
	]);
});
