import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Predicate from "effect/Predicate";
import type * as Runtime from "effect/Runtime";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { cases } from "./cases/index.ts";
import { askClaude, modelIdentity } from "./claude.ts";
import {
	exitCodeOf,
	Outcome,
	type Row,
	runCases,
	type Side,
	selected,
	standard,
	strict,
	type TrialPolicy,
	workingTree,
} from "./run.ts";

const root = Str.replace(/\/tools\/cases$/u, "")(import.meta.dirname);
const usage = "usage: bun run cases [--strict] [--fresh] [--base <git-ref>] [<prompt-file>...]";

const cacheDir = Config.NonEmptyString("XDG_CACHE_HOME").pipe(
	Config.orElse(() => Config.map(Config.NonEmptyString("HOME"), (home) => `${home}/.cache`)),
	Config.map((cache) => `${cache}/pi-cases`),
);

class UsageError extends Schema.TaggedError<UsageError, { readonly brand: unique symbol }>()("UsageError", {
	message: Schema.String,
}) {}

interface Request {
	readonly policy: TrialPolicy;
	readonly fresh: boolean;
	readonly sides: ReadonlyArray<Side>;
	readonly files: ReadonlyArray<string>;
}

const requestOf = (argv: ReadonlyArray<string>): Effect.Effect<Request, UsageError> => {
	const policy = Arr.contains(argv, "--strict") ? strict : standard;
	const fresh = Arr.contains(argv, "--fresh");
	const args = Arr.filter(argv, (arg) => arg !== "--strict" && arg !== "--fresh");

	return Option.match(
		Arr.findFirstIndex(args, (arg) => arg === "--base"),
		{
			onNone: () => Effect.succeed({ policy, fresh, sides: [workingTree], files: args }),
			onSome: (at) => {
				const [before, [, ref, ...after]] = Arr.splitAt(args, at);

				return ref === undefined
					? UsageError.make({ message: usage })
					: Effect.succeed({
							policy,
							fresh,
							sides: [{ kind: "ref", ref }, workingTree],
							files: [...before, ...after],
						});
			},
		},
	);
};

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

const reportOf = (rows: ReadonlyArray<Row>, millis: number) => {
	const nameWidth = Math.max(...Arr.map(rows, ({ promptCase }) => promptCase.name.length));
	const sideWidth = Math.max(...Arr.map(rows, ({ side }) => sideName(side).length));
	const lines = Arr.map(rows, lineOf(nameWidth, sideWidth));
	const caseCount = Arr.dedupe(Arr.map(rows, ({ promptCase }) => promptCase.name)).length;
	const outcomes = Arr.flatMap(rows, (row) => row.outcomes);
	const fromCache = Arr.filter(outcomes, (outcome) => Outcome.$is("Answer")(outcome) && outcome.source === "cache");
	const live = outcomes.length - fromCache.length;
	const seconds = (millis / 1000).toFixed(1);
	const summary = `${caseCount} cases, ${outcomes.length} trials: ${fromCache.length} from cache, ${live} live; wall time ${seconds} s`;

	return Arr.join([...lines, summary], "\n");
};

const program = Effect.gen(function* () {
	const path = yield* Path.Path;
	const started = yield* Clock.currentTimeMillis;

	const { policy, fresh, sides, files } = yield* requestOf(Arr.drop(process.argv, 2));
	const chosen = selected({ cases, files: Arr.map(files, (file) => path.relative(root, path.resolve(file))) });

	if (Arr.isReadonlyArrayEmpty(chosen)) {
		yield* Console.log(`no prompt case has ${Arr.join(files, ", ")} in its context; nothing to run`);

		return 0;
	}

	const dir = yield* cacheDir;
	const ask = yield* askClaude({});

	const rows = yield* runCases({
		root,
		cases: chosen,
		sides,
		policy,
		ask,
		cache: { dir, model: modelIdentity, reads: !fresh },
	});

	const finished = yield* Clock.currentTimeMillis;

	yield* Console.log(reportOf(rows, finished - started));

	return exitCodeOf(rows);
});

const stopped = (error: { readonly message: string }) => Effect.as(Console.error(error.message), 2);

const exitCode: Runtime.Teardown = (exit, onExit) => {
	if (Exit.isSuccess(exit)) {
		onExit(Predicate.isNumber(exit.value) ? exit.value : 2);
	} else {
		onExit(Cause.hasInterruptsOnly(exit.cause) ? 130 : 2);
	}
};

NodeRuntime.runMain(
	program.pipe(
		Effect.catchTags({
			UsageError: stopped,
			GitError: ({ args, why }) => stopped({ message: `${Arr.join(args, " ")}: ${why}` }),
			PlatformError: stopped,
			ConfigError: () => stopped({ message: "bun run cases has nowhere to cache: set HOME or XDG_CACHE_HOME" }),
		}),
		Effect.scoped,
		Effect.provide(NodeServices.layer),
	),
	{ teardown: exitCode },
);
