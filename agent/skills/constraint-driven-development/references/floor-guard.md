# Floor guard

The floor has no de facto tool, so this file is the reference guard for the five moves in Step 6 of [../SKILL.md](../SKILL.md). Adapt its patterns to the stack and keep its contract, so every run and every stack gets the same guard.

## Contract

- Input is the diff from the merge base to the working tree, added and removed lines, plus untracked files. `git diff` alone misses new files.
- It flags the five Step 6 moves, and a deleted test file or a removed rule counts as loosening.
- A rule in `CONSTRAINTS.md` is a floor bullet, keyed by its text before the first colon, or a table row, keyed by its first cell. Each number takes a direction from the words around it. A minimum loosens by going down, a maximum by going up, and a number with no readable direction is reported on any change.
- Exit `0` is clean, `1` is at least one floor violation and blocks the change, `2` means the guard could not run, such as no merge base or no git repo. A `2` never reads as a `0`.
- It reports the rule and the location, never a matched secret value.
- It reports only moves that lower the bar.

Run it from anywhere in the repo as `node floor-guard.mjs [--base <ref>]`. The base defaults to `origin/main`.

## Reference

```js
#!/usr/bin/env node
import { execFileSync } from "node:child_process";

const base = (() => {
	const i = process.argv.indexOf("--base");
	return i > -1 ? process.argv[i + 1] : "origin/main";
})();

const git = (args, { diffExit = false } = {}) => {
	try {
		return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
	} catch (e) {
		return diffExit && e.status === 1 && typeof e.stdout === "string" ? e.stdout : null;
	}
};
const bail = (msg) => {
	console.error("floor-guard: " + msg);
	process.exit(2);
};

const top = git(["rev-parse", "--show-toplevel"])?.trim();
if (!top) bail("not inside a git work tree");
process.chdir(top);

const mergeBase = git(["merge-base", base, "HEAD"])?.trim();
if (!mergeBase) bail("no merge base against " + base);

const tracked = git(["diff", "--unified=0", mergeBase, "--"]);
if (tracked === null) bail("could not diff against " + mergeBase);
const untrackedFiles = git(["ls-files", "--others", "--exclude-standard"]);
if (untrackedFiles === null) bail("could not list untracked files");
const untracked = untrackedFiles
	.split("\n")
	.filter(Boolean)
	.map((f) => {
		const d = git(["diff", "--no-index", "--unified=0", "/dev/null", f], { diffExit: true });
		if (d === null) bail("could not diff untracked file " + f);
		return d;
	})
	.join("\n");
const diff = tracked + "\n" + untracked;

const added = [],
	removed = [],
	deleted = [];
const pathOf = (s) => s.replace(/^[ab]\//, "");
let file = "",
	oldFile = "",
	inHeader = false;
for (const line of diff.split("\n")) {
	if (line.startsWith("diff ")) inHeader = true;
	else if (line.startsWith("@@")) inHeader = false;
	else if (inHeader) {
		if (line.startsWith("--- ")) oldFile = pathOf(line.slice(4));
		else if (line.startsWith("+++ ")) {
			const newFile = pathOf(line.slice(4));
			file = newFile === "/dev/null" ? oldFile : newFile;
			if (newFile === "/dev/null") deleted.push(file);
		}
	} else if (line.startsWith("+")) added.push({ file, text: line.slice(1) });
	else if (line.startsWith("-")) removed.push({ file, text: line.slice(1) });
}

const findings = [];
const flag = (rule, f, text) => findings.push({ rule, file: f, text: text.trim().slice(0, 120) });
const isTest = (f) => /\.(test|spec)\.|_test\.|test_/.test(f);
const isConstraints = (f) => /CONSTRAINTS\.md$/.test(f);

const SUPPRESSIONS =
	/@ts-ignore|@ts-nocheck|eslint-disable|biome-ignore|# *noqa|# *type: *ignore|istanbul ignore|nosemgrep|gitleaks:allow|Stryker disable/;
const STUBS =
	/throw new (Error|NotImplemented).*[Nn]ot implemented|catch\s*\(\w*\)\s*\{\s*\}|catch\s*\{\s*\}|\bTODO\b|\bpass\s*# *stub/;
const SKIPS = /\.(skip|todo)\b|\bxit\(|\bxdescribe\(|@pytest\.mark\.skip|t\.Skip\(/;

for (const { file, text } of added) {
	if (SUPPRESSIONS.test(text)) flag("silenced-checker", file, text);
	if (STUBS.test(text)) flag("unfinished-work", file, text);
	if (SKIPS.test(text)) flag("test-made-easier", file, text);
	if (isConstraints(file) && /^\| *(W|E)\d+ *\|/.test(text)) flag("new-exception", file, text);
}

for (const f of deleted) if (isTest(f)) flag("test-deleted", f, "file deleted");
for (const { file, text } of removed) {
	if (isTest(file) && !deleted.includes(file) && /\b(expect|assert|should)\b/.test(text)) {
		flag("assertion-removed", file, text);
	}
}

const ruleKey = (t) => {
	const s = t.trim();
	if (s.startsWith("|"))
		return (
			s
				.split("|")
				.map((c) => c.trim())
				.filter(Boolean)[0] ?? ""
		);
	if (/^[-*] /.test(s)) return s.slice(2).split(":")[0].trim();
	return null;
};
const isException = (t) => /^\| *(W|E)\d+ *\|/.test(t.trim());
const MIN_BEFORE = /(>=|>|≥|at least|minimum|\bmin\b|no less than|not fall|not drop)\s*$/;
const MAX_BEFORE = /(<=|<|≤|at most|maximum|\bmax\b|no more than|under|below|not grow|not exceed)\s*$/;
const MIN_AFTER = /^\s*\S*\s*(?:\|\s*)?(or more|or higher|must not fall|must not drop)/;
const MAX_AFTER = /^\s*\S*\s*(?:\|\s*)?(or less|or lower|must not grow|must not exceed)/;
const thresholds = (t) => {
	const out = [],
		re = /\d+(?:\.\d+)?/g;
	let m;
	while ((m = re.exec(t))) {
		const before = t.slice(Math.max(0, m.index - 24), m.index).toLowerCase();
		const after = t.slice(m.index + m[0].length, m.index + m[0].length + 40).toLowerCase();
		const dir =
			MIN_BEFORE.test(before) || MIN_AFTER.test(after)
				? "min"
				: MAX_BEFORE.test(before) || MAX_AFTER.test(after)
					? "max"
					: null;
		out.push({ n: Number(m[0]), dir });
	}
	return out;
};
const removedRules = removed.filter((l) => isConstraints(l.file) && ruleKey(l.text) !== null);
const addedRules = added.filter((l) => isConstraints(l.file) && ruleKey(l.text) !== null);
for (const r of removedRules) {
	const a = addedRules.find((x) => ruleKey(x.text) === ruleKey(r.text));
	if (!a) {
		if (!isException(r.text)) flag("rule-removed", r.file, r.text);
		continue;
	}
	const before = thresholds(r.text),
		after = thresholds(a.text);
	let verdict = null;
	for (const dir of ["min", "max", null]) {
		const was = before.filter((x) => x.dir === dir),
			now = after.filter((x) => x.dir === dir);
		was.forEach((b, i) => {
			const n = now[i];
			if (verdict) return;
			if (!n) verdict = "threshold-removed";
			else if (n.n === b.n) return;
			else if (dir === "min" ? n.n < b.n : dir === "max" ? n.n > b.n : true) {
				verdict = dir ? "threshold-loosened" : "threshold-changed";
			}
		});
	}
	if (verdict) flag(verdict, r.file, r.text + "  ->  " + a.text);
}

if (findings.length === 0) {
	console.log("floor-guard: clean");
	process.exit(0);
}
console.error("floor-guard: " + findings.length + " floor violation(s):");
for (const f of findings) console.error(`  [${f.rule}] ${f.file}: ${f.text}`);
if (findings.some((f) => f.rule === "rule-removed")) {
	console.error(
		"\nA rule-removed finding can also mean the rule's label changed: rename a rule in one commit and change its thresholds in another.",
	);
}
if (findings.some((f) => f.rule === "threshold-removed")) {
	console.error(
		'\nA threshold-removed finding can also mean a number gained or lost its direction words (">= 80%" becoming "80%", or the reverse): compare the two lines before assuming a threshold was deleted.',
	);
}
console.error(
	"\nEach is a move that lowers the bar. Fix the code, or route it through a tracked exception, such as a deleted test that could not catch a regression.",
);
process.exit(1);
```

## Adapting it

- Add your language's suppression, stub and skip forms to `SUPPRESSIONS`, `STUBS` and `SKIPS`. Keep the diff plumbing, the `CONSTRAINTS.md` checks and the exit codes as they are.
- To exempt a path, add a `.constraintsignore` with one glob per line and check each added line's file against it before flagging. The exception is then a tracked file, not a loosened rule.
- The patterns are regexes on purpose. They catch the cheap moves agents make on every diff, not a human hiding a change. Past that, move to a dedicated runner, level 3 of Escalation in [../SKILL.md](../SKILL.md).
