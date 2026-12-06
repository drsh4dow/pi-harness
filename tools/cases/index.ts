import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Predicate from "effect/Predicate";
import * as ChildProcess from "effect/process/ChildProcess";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type * as Runtime from "effect/Runtime";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { stdoutOf } from "#src/client/child-process/index.ts";
import { aliases } from "#src/features/owned-work/index.ts";
import { cases } from "./cases/index.ts";
import {
	type Ask,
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
const model = `${aliases.mechanical.provider}/${aliases.mechanical.id}`;
const usage = "usage: bun run cases [--strict] [--base <git-ref>] [<prompt-file>...]";

class UsageError extends Schema.TaggedError<UsageError, { readonly brand: unique symbol }>()("UsageError", {
	message: Schema.String,
}) {}

const askPi: Ask<ChildProcessSpawner.ChildProcessSpawner> = ({ systemPrompt, question }) =>
	stdoutOf({
		command: ChildProcess.make(
			"pi",
			[
				"-p",
				"--no-tools",
				"--no-session",
				"--no-extensions",
				"-e",
				`${root}/agent/extensions/claude-accounts/index.ts`,
				"--no-skills",
				"--no-context-files",
				"--thinking",
				"off",
				"--model",
				model,
				"--system-prompt",
				systemPrompt,
				question,
			],
			{ cwd: root, stdin: "ignore" },
		),
		failed: (why) => ({ message: `pi: ${why}` }),
	});

interface Request {
	readonly policy: TrialPolicy;
	readonly sides: ReadonlyArray<Side>;
	readonly files: ReadonlyArray<string>;
}

const requestOf = (argv: ReadonlyArray<string>): Effect.Effect<Request, UsageError> => {
	const policy = Arr.contains(argv, "--strict") ? strict : standard;
	const args = Arr.filter(argv, (arg) => arg !== "--strict");

	return Option.match(
		Arr.findFirstIndex(args, (arg) => arg === "--base"),
		{
			onNone: () => Effect.succeed({ policy, sides: [workingTree], files: args }),
			onSome: (at) => {
				const [before, [, ref, ...after]] = Arr.splitAt(args, at);

				return ref === undefined
					? UsageError.make({ message: usage })
					: Effect.succeed({ policy, sides: [{ kind: "ref", ref }, workingTree], files: [...before, ...after] });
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

	return Arr.join([...lines, `wall time ${(millis / 1000).toFixed(1)} s`], "\n");
};

const program = Effect.gen(function* () {
	const path = yield* Path.Path;
	const started = yield* Clock.currentTimeMillis;

	const { policy, sides, files } = yield* requestOf(Arr.drop(process.argv, 2));
	const chosen = selected({ cases, files: Arr.map(files, (file) => path.relative(root, path.resolve(file))) });

	if (Arr.isReadonlyArrayEmpty(chosen)) {
		yield* Console.log(`no prompt case has ${Arr.join(files, ", ")} in its context; nothing to run`);

		return 0;
	}

	const rows = yield* runCases({ root, cases: chosen, sides, policy, ask: askPi });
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
		}),
		Effect.provide(NodeServices.layer),
	),
	{ teardown: exitCode },
);
