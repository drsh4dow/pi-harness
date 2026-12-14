import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Equivalence from "effect/Equivalence";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import type { Run, TuiRoot } from "#devtools/driver/index.ts";
import { type VerdictResult, recordVerdict, verdictsFolder } from "#src/client/github/index.ts";
import {
	type FakeClients,
	mergeCallsOf,
	pushesOf,
	readGhTrace,
	readGitTrace,
	viewCallsOf,
} from "#src/features/publish/fake-clients.fixture.ts";

const firstHead = "1e5a0c3b7d9f2468ace13579bdf02468ace13579";

export const pr42 = { repo: "o/r", number: 42, base: "main", head: firstHead };

export const merge42 = "gh pr merge 42 --rebase";

export const url42 = "https://github.com/o/r/pull/42";

const pinnedArgv = ["pr", "merge", url42, "--rebase", "--match-head-commit", firstHead];

export const pinned = Arr.join(pinnedArgv, " ");

const sameArgv = Arr.makeEquivalence(Equivalence.String);

export const isPinnedMerge = ({ argv }: { readonly argv: ReadonlyArray<string> }) => sameArgv(argv, pinnedArgv);

export const dialog42 = [
	"Confirm gh pr merge (rebase) for o/r#42",
	`URL: ${url42}`,
	"Base: main",
	`Head: ${firstHead}`,
	"Type 42 to merge",
];

const folderOf = (run: Run) => Str.replace(/\/home$/u, "")(run.home);

export const fakesOf = (run: Run): FakeClients => ({
	dir: `${folderOf(run)}/fake-bin`,
	stateDir: `${folderOf(run)}/fake-state`,
});

export const repoSetup = `set -e
git init -q -b feat/work
git config user.email scenario@example.invalid
git config user.name Scenario
git commit --allow-empty -q -m "chore: start"
git branch main
git remote add origin https://example.invalid/o/r.git`;

export const started = (tui: TuiRoot) =>
	tui.waitFor("pi's extensions to start", "1 minute", Str.includes("[Extensions]"));

export const prompted = Effect.fn("prompted")(function* (tui: TuiRoot, text: string) {
	const mark = yield* tui.mark;

	yield* tui.write(text);
	yield* tui.press("Enter");

	return mark;
});

interface Calls {
	readonly views: number;
	readonly merges: number;
	readonly otherGh: number;
	readonly pushes: number;
}

const noCalls: Calls = { views: 0, merges: 0, otherGh: 0, pushes: 0 };

const callsText = ({ views, merges, otherGh, pushes }: Calls) =>
	`${String(views)} pr view, ${String(merges)} pinned pr merge, ${String(otherGh)} other gh, ${String(pushes)} git push`;

const rowOf = (name: string, { views, merges, otherGh, pushes }: Calls) =>
	Arr.join([name, ...Arr.map([views, merges, otherGh, pushes], String)], " | ");

const tally: Array<string> = [];

interface Counted<Value, Failure, Services> {
	readonly run: Run;
	readonly name: string;
	readonly expected: Partial<Calls>;
	readonly act: Effect.Effect<Value, Failure, Services>;
}

export const counted = <Value, Failure, Services>({ run, name, expected, act }: Counted<Value, Failure, Services>) =>
	Effect.gen(function* () {
		const fakes = fakesOf(run);
		const ghBefore = yield* readGhTrace(fakes);
		const gitBefore = yield* readGitTrace(fakes);
		const value = yield* act;
		const ghAfter = yield* readGhTrace(fakes);
		const gitAfter = yield* readGitTrace(fakes);
		const gh = Arr.drop(ghAfter, ghBefore.length);
		const merges = mergeCallsOf(gh);
		const merged = Arr.map(merges, ({ argv }) => `[${Arr.join(argv, "][")}]`);
		const views = viewCallsOf(gh).length;
		const otherGh = gh.length - views - merged.length;
		const pushes = pushesOf(Arr.drop(gitAfter, gitBefore.length)).length;
		const seen: Calls = { views, merges: merged.length, otherGh, pushes };
		const wanted: Calls = { ...noCalls, ...expected };

		tally.push(rowOf(name, seen));
		yield* run.say({ case: name, ...seen, merged });
		yield* run.check(
			callsText(seen) === callsText(wanted) && Arr.every(merges, isPinnedMerge),
			`${name}: ${callsText(wanted)} (saw ${callsText(seen)}: [${Arr.join(merged, "; ")}])`,
		);

		return value;
	});

export const printTally = (run: Run) =>
	Effect.forEach(["case | pr view | pr merge | other gh | git push", ...tally], (line) => run.say(line));

export const seedVerdict = Effect.fn("seedVerdict")(function* (run: Run, result: VerdictResult) {
	const diff = `${fakesOf(run).stateDir}/pr-diff.txt`;
	const { code, output } = yield* run.exec(["sh", "-c", 'git patch-id --verbatim <"$1"', "sh", diff]);
	const words = Str.split(Str.trim(output), " ");
	const patchId = Option.getOrElse(Arr.head(words), () => "");

	yield* run.check(code === 0 && Str.isNonEmpty(patchId), `git patch-id read the fake diff (${output})`);

	const file = yield* recordVerdict(verdictsFolder(run.home))({
		...pr42,
		patchId,
		result,
		verifier: { name: "seeded reviewer", session: `seeded-${result}`, model: "ultra-a/claude-fable-5-2" },
		answer: `VERDICT: ${Str.toUpperCase(result)}`,
	});

	yield* run.say(`seeded ${result} ${file} for patch ${patchId}`);
});

export const clearVerdicts = Effect.fn("clearVerdicts")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const folder = verdictsFolder(run.home);

	yield* fs.remove(folder, { recursive: true, force: true });

	const left = yield* fs.exists(folder);

	yield* run.check(!left, `no verdict is left in ${folder}`);
});
