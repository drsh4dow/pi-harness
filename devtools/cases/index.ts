import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Str from "effect/String";

import { runMain, stopped } from "#devtools/harness/index.ts";
import { requestOf } from "./args.ts";
import { cases } from "./cases/index.ts";
import { askNeon, neonIdentity } from "./neon.ts";
import { askAstra, askClaude, astraIdentity, opusIdentity } from "./pi.ts";
import { type Ask, Outcome, type Row, type Selection, type Side, casesFor, exitCodeOf, runCases } from "./run.ts";

const root = Str.replace(/\/devtools\/cases$/u, "")(import.meta.dirname);

const cacheDir = Config.NonEmptyString("XDG_CACHE_HOME").pipe(
	Config.orElse(() => Config.map(Config.NonEmptyString("HOME"), (home) => `${home}/.cache`)),
	Config.map((cache) => `${cache}/pi-cases`),
);

const sideName = (side: Side) => (side.kind === "ref" ? side.ref : side.kind);

const lineOf = (nameWidth: number, sideWidth: number) => (row: Row) => {
	const answers = Arr.map(row.outcomes, Outcome.$match({ Answer: ({ letter }) => letter, NoAnswer: () => "-" }));
	const name = Str.padEnd(nameWidth, " ")(row.promptCase.name);
	const side = Str.padEnd(sideWidth, " ")(sideName(row.side));
	const line = `${name}  right ${row.promptCase.right}  ${side}  ${Arr.join(answers, "")}  ${row.result}`;

	return Option.match(Arr.findFirst(row.outcomes, Outcome.$is("NoAnswer")), {
		onNone: () => line,
		onSome: ({ why }) => `${line}\n  ${Arr.headNonEmpty(Str.split(why, "\n"))}`,
	});
};

const widest = (lengths: ReadonlyArray<number>) => Arr.reduce(lengths, 0, Num.max);

const reportOf = (rows: ReadonlyArray<Row>, millis: number) => {
	const nameWidth = widest(Arr.map(rows, ({ promptCase }) => promptCase.name.length));
	const sideWidth = widest(Arr.map(rows, ({ side }) => sideName(side).length));
	const lines = Arr.map(rows, lineOf(nameWidth, sideWidth));
	const caseCount = Arr.dedupe(Arr.map(rows, ({ promptCase }) => promptCase.name)).length;
	const outcomes = Arr.flatMap(rows, (row) => row.outcomes);
	const fromCache = Arr.filter(outcomes, (outcome) => Outcome.$is("Answer")(outcome) && outcome.source === "cache");
	const live = outcomes.length - fromCache.length;
	const seconds = (millis / 1000).toFixed(1);
	const summary = `${caseCount} cases, ${outcomes.length} trials: ${fromCache.length} from cache, ${live} live; wall time ${seconds} s`;

	return Arr.join([...lines, summary], "\n");
};

const noneSelected = Match.type<Selection>().pipe(
	Match.discriminatorsExhaustive("kind")({
		files: ({ files }) => `no prompt case has ${Arr.join(files, ", ")} in its context; nothing to run`,
		changed: ({ base }) => `no prompt case has a file changed since ${base} in its context; nothing to run`,
		all: () => "the core list holds no prompt case; nothing to run",
	}),
);

const program = Effect.gen(function* () {
	const path = yield* Path.Path;
	const started = yield* Clock.currentTimeMillis;

	const { policy, fresh, models, sides, selection: given } = yield* requestOf(Arr.drop(process.argv, 2));

	const selection: Selection =
		given.kind === "files"
			? { kind: "files", files: Arr.map(given.files, (file) => path.relative(root, path.resolve(file))) }
			: given;

	const chosen = yield* casesFor({ root, cases, selection });

	if (Arr.isReadonlyArrayEmpty(chosen)) {
		yield* Console.log(noneSelected(selection));

		return 0;
	}

	const dir = yield* cacheDir;

	const runOn = <Requirements>({
		ask,
		concurrency,
		model,
	}: {
		readonly ask: Ask<Requirements>;
		readonly concurrency: number;
		readonly model: string;
	}) => runCases({ root, cases: chosen, sides, policy, ask, concurrency, cache: { dir, model, reads: !fresh } });

	const runs = {
		astra: Effect.flatMap(askAstra({}), (ask) => runOn({ ask, concurrency: 6, model: astraIdentity })),
		opus: Effect.flatMap(askClaude({}), (ask) => runOn({ ask, concurrency: 40, model: opusIdentity })),
		neon: Effect.flatMap(askNeon({}), (ask) => runOn({ ask, concurrency: 6, model: neonIdentity })),
	};

	const reports = yield* Effect.forEach(
		models,
		(model) =>
			Effect.gen(function* () {
				const rows = yield* runs[model];
				const finished = yield* Clock.currentTimeMillis;

				return { model, rows, report: reportOf(rows, finished - started) };
			}),
		{ concurrency: "unbounded" },
	);

	yield* Console.log(
		Arr.join(
			Arr.map(reports, ({ model, report }) => `== ${model} ==\n${report}`),
			"\n\n",
		),
	);

	return exitCodeOf(Arr.flatMap(reports, ({ rows }) => rows));
});

runMain({
	program: program.pipe(
		Effect.catchTags({
			UsageError: stopped,
			GitError: ({ args, why }) => stopped({ message: `${Arr.join(args, " ")}: ${why}` }),
			PlatformError: stopped,
			ConfigError: () =>
				stopped({ message: "bun run cases needs HOME or XDG_CACHE_HOME to cache in, and PATH to run agy" }),
		}),
	),
	failure: 2,
});
