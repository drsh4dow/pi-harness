import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { UsageError } from "#devtools/harness/index.ts";
import { type Selection, type Side, type TrialPolicy, standard, strict, workingTree } from "./run.ts";

const models = ["opus", "neon", "astra"] as const;

type Model = (typeof models)[number];

const usage = `usage: bun run cases [--strict] [--fresh] [--model ${Arr.join(models, "|")}|both] [--base <git-ref>] [--all | <prompt-file>...]`;

const decodeModelChoice = Schema.decodeUnknownOption(Schema.Literals([...models, "both"]));

const modelsOf = (choice: Model | "both"): ReadonlyArray<Model> => (choice === "both" ? ["opus", "neon"] : [choice]);

interface Request {
	readonly policy: TrialPolicy;
	readonly fresh: boolean;
	readonly models: ReadonlyArray<Model>;
	readonly sides: ReadonlyArray<Side>;
	readonly selection: Selection;
}

const flags = ["--strict", "--fresh", "--all"] as const;

type Flag = (typeof flags)[number];

interface Parsed {
	readonly flags: ReadonlyArray<Flag>;
	readonly base: Option.Option<string>;
	readonly models: Option.Option<ReadonlyArray<Model>>;
	readonly files: ReadonlyArray<string>;
}

const isFlag = (arg: string): arg is Flag => Arr.some(flags, (flag) => flag === arg);

const misused = (why: string) => UsageError.make({ message: `${why}\n${usage}` });

const parsedOf = (args: ReadonlyArray<string>, parsed: Parsed): Effect.Effect<Parsed, UsageError> => {
	const [arg, ...rest] = args;

	if (arg === undefined) {
		return Effect.succeed(parsed);
	}

	if (arg === "--base") {
		const [ref, ...after] = rest;

		return ref === undefined || Str.startsWith("-")(ref)
			? misused("--base takes a git ref")
			: parsedOf(after, { ...parsed, base: Option.some(ref) });
	}

	if (arg === "--model") {
		const [value, ...after] = rest;

		if (Option.isSome(parsed.models)) {
			return misused("--model is given twice");
		}

		return Option.match(decodeModelChoice(value), {
			onNone: () => misused(`--model takes ${Arr.join(models, ", ")} or both (opus and neon)`),
			onSome: (choice) => parsedOf(after, { ...parsed, models: Option.some(modelsOf(choice)) }),
		});
	}

	if (isFlag(arg)) {
		return parsedOf(rest, { ...parsed, flags: Arr.append(parsed.flags, arg) });
	}

	return Str.startsWith("-")(arg)
		? misused(`unknown option ${arg}`)
		: parsedOf(rest, { ...parsed, files: Arr.append(parsed.files, arg) });
};

const selectionOf = ({ flags: given, base, files }: Parsed): Effect.Effect<Selection, UsageError> => {
	const all = Arr.contains(given, "--all");

	if (Arr.isReadonlyArrayNonEmpty(files)) {
		return all ? misused("--all runs every case, so it takes no files") : Effect.succeed({ kind: "files", files });
	}

	return Effect.succeed(all ? { kind: "all" } : { kind: "changed", base: Option.getOrElse(base, () => "main") });
};

export const requestOf = Effect.fn("requestOf")(function* (argv: ReadonlyArray<string>) {
	const parsed = yield* parsedOf(argv, { flags: [], base: Option.none(), models: Option.none(), files: [] });
	const selection = yield* selectionOf(parsed);

	return {
		policy: Arr.contains(parsed.flags, "--strict") ? strict : standard,
		fresh: Arr.contains(parsed.flags, "--fresh"),
		models: Option.getOrElse(parsed.models, (): ReadonlyArray<Model> => ["opus"]),
		sides: Option.match(parsed.base, {
			onNone: (): ReadonlyArray<Side> => [workingTree],
			onSome: (ref): ReadonlyArray<Side> => [{ kind: "ref", ref }, workingTree],
		}),
		selection,
	} satisfies Request;
});
