import * as Arr from "effect/Array";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Match from "effect/Match";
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

export type Selection =
	| { readonly kind: "files"; readonly files: readonly [string, ...Array<string>] }
	| { readonly kind: "all" }
	| { readonly kind: "changed"; readonly base: string };

type Source = "cache" | "live";

export type Outcome = Data.TaggedEnum<{
	Answer: { readonly letter: string; readonly source: Source };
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

export interface Call {
	readonly systemPrompt: string;
	readonly question: string;
	readonly trial: number;
}

export interface Cache {
	readonly dir: string;
	readonly model: string;
	readonly reads: boolean;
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
const answerFormat = "Answer with one letter only.";

export const selected = ({
	cases,
	files,
}: {
	readonly cases: ReadonlyArray<PromptCase>;
	readonly files: ReadonlyArray<string>;
}) => Arr.filter(cases, ({ context }) => Arr.some(context, (file) => Arr.contains(files, file)));

const linesOf = (output: string) => Arr.filter(Str.split(output, "\n"), Str.isNonEmpty);

export const changedFiles = Effect.fn("changedFiles")(function* ({
	root,
	base,
}: {
	readonly root: string;
	readonly base: string;
}) {
	const tracked = yield* git({ args: ["-C", root, "diff", "--name-only", "--merge-base", base] });
	const untracked = yield* git({ args: ["-C", root, "ls-files", "--others", "--exclude-standard"] });

	return Arr.dedupe([...linesOf(tracked), ...linesOf(untracked)]);
});

export const casesFor = ({
	root,
	cases,
	selection,
}: {
	readonly root: string;
	readonly cases: ReadonlyArray<PromptCase>;
	readonly selection: Selection;
}) =>
	Match.value(selection).pipe(
		Match.discriminatorsExhaustive("kind")({
			all: () => Effect.succeed(cases),
			files: ({ files }) => Effect.succeed(selected({ cases, files })),
			changed: ({ base }) => Effect.map(changedFiles({ root, base }), (files) => selected({ cases, files })),
		}),
	);

const resultOf = (passAt: number, right: Letter, outcomes: ReadonlyArray<Outcome>): Result => {
	const rightAnswers = Arr.filter(outcomes, (outcome) => Outcome.$is("Answer")(outcome) && outcome.letter === right);
	const noAnswers = Arr.filter(outcomes, Outcome.$is("NoAnswer"));

	if (rightAnswers.length >= passAt) {
		return "pass";
	}

	return rightAnswers.length + noAnswers.length >= passAt ? "errored" : "fail";
};

const outcomeOf = (source: Source) => (reply: string) =>
	Option.match(Option.fromNullishOr(/[A-Za-z]/u.exec(reply)?.[0]), {
		onNone: () => Outcome.NoAnswer({ why: `no letter in the reply: ${reply}` }),
		onSome: (letter) => Outcome.Answer({ letter, source }),
	});

const keyOf = (model: string, { systemPrompt, question, trial }: Call) => {
	const fields = Arr.map([model, systemPrompt, question, String(trial)], (field) => `${field.length}:${field}`);
	const bytes = new TextEncoder().encode(Arr.join(fields, ""));

	return Effect.map(
		Effect.promise(() => crypto.subtle.digest("SHA-256", bytes)),
		(digest) => Buffer.from(digest).toString("hex"),
	);
};

const cachedTrial = <Requirements>(ask: Ask<Requirements>, { dir, model, reads }: Cache, staging: string) =>
	Effect.fn("cachedTrial")(function* (call: Call) {
		const fs = yield* FileSystem.FileSystem;
		const key = yield* keyOf(model, call);
		const file = `${dir}/${key}`;
		const hit = reads ? yield* Effect.option(fs.readFileString(file)) : Option.none();

		if (Option.isSome(hit)) {
			return outcomeOf("cache")(hit.value);
		}

		const outcome = yield* ask(call).pipe(
			Effect.timeout(callTimeout),
			Effect.match({ onFailure: ({ message }) => Outcome.NoAnswer({ why: message }), onSuccess: outcomeOf("live") }),
		);

		if (Outcome.$is("Answer")(outcome)) {
			yield* fs.writeFileString(`${staging}/${key}`, outcome.letter);
			yield* fs.rename(`${staging}/${key}`, file);
		}

		return outcome;
	});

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
	cache,
}: {
	readonly root: string;
	readonly cases: ReadonlyArray<PromptCase>;
	readonly sides: ReadonlyArray<Side>;
	readonly policy: TrialPolicy;
	readonly ask: Ask<Requirements>;
	readonly cache: Cache;
}) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;

		yield* fs.makeDirectory(cache.dir, { recursive: true });

		const staging = yield* fs.makeTempDirectoryScoped({ directory: cache.dir });

		const pairs = Arr.flatMap(cases, (promptCase) => Arr.map(sides, (side) => ({ promptCase, side })));

		const calls = yield* Effect.forEach(pairs, ({ promptCase, side }) =>
			Effect.map(Effect.forEach(promptCase.context, textAt(root, side)), (texts) =>
				Arr.makeBy(trials, (trial): Call => ({
					systemPrompt: Arr.join(texts, "\n\n"),
					question: `${promptCase.question}\n\n${answerFormat}`,
					trial,
				})),
			),
		);

		const outcomes = yield* Effect.forEach(Arr.flatten(calls), cachedTrial(ask, cache, staging), {
			concurrency: concurrentCalls,
		});

		return Arr.zipWith(pairs, Arr.chunksOf(outcomes, trials), ({ promptCase, side }, caseOutcomes): Row => ({
			promptCase,
			side,
			outcomes: caseOutcomes,
			result: resultOf(passAt, promptCase.right, caseOutcomes),
		}));
	}).pipe(Effect.scoped);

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
