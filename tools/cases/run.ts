import * as Arr from "effect/Array";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { git } from "#src/client/git/index.ts";

type Letter = "A" | "B" | "C" | "D" | "E";

export interface PromptCase {
	readonly name: string;
	readonly context: readonly [string, ...Array<string>];
	readonly question: string;
	readonly right: Letter;
}

export type Side = { readonly kind: "ref"; readonly ref: string } | { readonly kind: "working tree" };

export const workingTree: Side = { kind: "working tree" };

export type Outcome = Data.TaggedEnum<{
	Answer: { readonly letter: string };
	NoAnswer: { readonly why: string };
}>;

export const Outcome = Data.taggedEnum<Outcome>();

type Result = "pass" | "fail" | "errored";

export interface Row {
	readonly promptCase: PromptCase;
	readonly side: Side;
	readonly outcomes: ReadonlyArray<Outcome>;
	readonly result: Result;
}

interface Call {
	readonly systemPrompt: string;
	readonly question: string;
}

export type Ask<Requirements> = (call: Call) => Effect.Effect<string, { readonly message: string }, Requirements>;

export interface TrialPolicy {
	readonly trials: number;
	readonly passAt: number;
}

export const standard: TrialPolicy = { trials: 3, passAt: 3 };

export const strict: TrialPolicy = { trials: 5, passAt: 4 };

const concurrentCalls = 40;
const callTimeout = "30 seconds";
const answerFormat = "Answer with one letter on the first line, then one line of at most 15 words with your reason.";

export const selected = ({
	cases,
	files,
}: {
	readonly cases: ReadonlyArray<PromptCase>;
	readonly files: ReadonlyArray<string>;
}) =>
	Arr.isReadonlyArrayEmpty(files)
		? cases
		: Arr.filter(cases, ({ context }) => Arr.some(context, (file) => Arr.contains(files, file)));

const resultOf = (passAt: number, right: Letter, outcomes: ReadonlyArray<Outcome>): Result => {
	const rightAnswers = Arr.filter(outcomes, (outcome) => Outcome.$is("Answer")(outcome) && outcome.letter === right);
	const noAnswers = Arr.filter(outcomes, Outcome.$is("NoAnswer"));

	if (rightAnswers.length >= passAt) {
		return "pass";
	}

	return rightAnswers.length + noAnswers.length >= passAt ? "errored" : "fail";
};

const outcomeOf = (reply: string) =>
	Option.match(Option.fromNullishOr(/[A-Za-z]/u.exec(reply)?.[0]), {
		onNone: () => Outcome.NoAnswer({ why: `no letter in the reply: ${reply}` }),
		onSome: (letter) => Outcome.Answer({ letter }),
	});

const trial = <Requirements>(ask: Ask<Requirements>, call: Call) =>
	ask(call).pipe(
		Effect.timeout(callTimeout),
		Effect.match({ onFailure: ({ message }) => Outcome.NoAnswer({ why: message }), onSuccess: outcomeOf }),
	);

const textAt = (root: string, side: Side) =>
	Effect.fn("textAt")(function* (file: string) {
		if (side.kind === "working tree") {
			const fs = yield* FileSystem.FileSystem;

			return yield* fs.readFileString(`${root}/${file}`);
		}

		const listed = yield* git({ args: ["-C", root, "ls-tree", "--name-only", side.ref, "--", file] });

		if (Str.isEmpty(listed)) {
			return "";
		}

		return yield* git({ args: ["-C", root, "show", `${side.ref}:${file}`] });
	});

export const runCases = <Requirements>({
	root,
	cases,
	sides,
	policy: { trials, passAt },
	ask,
}: {
	readonly root: string;
	readonly cases: ReadonlyArray<PromptCase>;
	readonly sides: ReadonlyArray<Side>;
	readonly policy: TrialPolicy;
	readonly ask: Ask<Requirements>;
}) =>
	Effect.gen(function* () {
		const pairs = Arr.flatMap(cases, (promptCase) => Arr.map(sides, (side) => ({ promptCase, side })));

		const calls = yield* Effect.forEach(pairs, ({ promptCase, side }) =>
			Effect.map(Effect.forEach(promptCase.context, textAt(root, side)), (texts): Call => ({
				systemPrompt: Arr.join(texts, "\n\n"),
				question: `${promptCase.question}\n\n${answerFormat}`,
			})),
		);

		const outcomes = yield* Effect.forEach(Arr.flatMap(calls, Arr.replicate(trials)), (call) => trial(ask, call), {
			concurrency: concurrentCalls,
		});

		return Arr.zipWith(pairs, Arr.chunksOf(outcomes, trials), ({ promptCase, side }, caseOutcomes): Row => ({
			promptCase,
			side,
			outcomes: caseOutcomes,
			result: resultOf(passAt, promptCase.right, caseOutcomes),
		}));
	});

export const exitCodeOf = (rows: ReadonlyArray<Row>) => {
	const results = Arr.map(
		Arr.filter(rows, ({ side }) => side.kind === "working tree"),
		({ result }) => result,
	);

	if (Arr.contains(results, "fail")) {
		return 1;
	}

	return Arr.contains(results, "errored") ? 2 : 0;
};
