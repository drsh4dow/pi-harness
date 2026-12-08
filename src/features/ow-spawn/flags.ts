import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Rec from "effect/Record";
import * as Result from "effect/Result";
import * as Str from "effect/String";
import type { Static } from "typebox";
import { Check, Errors } from "typebox/value";

import { BriefSources } from "#src/client/brief-sources/index.ts";
import { childRoles, delegateParams, modelTable, type Self } from "#src/features/owned-work/index.ts";

type Params = Static<ReturnType<typeof delegateParams>>;

const valued = [
	"role",
	"model",
	"goal",
	"message",
	"cwd",
	"reviews",
	"instructionsFile",
	"design",
	"state",
	"group",
] as const satisfies ReadonlyArray<keyof Params>;

const switches = ["allowPublish"] as const satisfies ReadonlyArray<keyof Params>;

const flagOf = (key: string) => `--${Str.kebabCase(key)}`;

const keyed = (keys: ReadonlyArray<string>) => new Map(Arr.map(keys, (key) => [flagOf(key), key] as const));

const valuedFlags = keyed([...valued, "messageFile"]);

const switchFlags = keyed(switches);

export const usage =
	'usage: hc run --bg --name <name> -- ow-spawn --role leaf|owner --model <alias> --goal "<one sentence>" (--message "<brief>" | --message-file <path>) [--cwd <dir>] [--reviews <pr number or URL>] [--allow-publish] [--instructions-file <path>] [--design yours|<sketch path>] [--state <dir>] [--group "<words>"]';

export const asksForHelp = (argv: ReadonlyArray<string>) =>
	Arr.some(argv, (word) => word === "--help" || word === "-h");

interface Flags {
	readonly values: Readonly<Record<string, string>>;
	readonly switched: Readonly<Record<string, true>>;
}

const noFlags: Flags = { values: {}, switched: {} };

const flagsIn = (argv: ReadonlyArray<string>, found = noFlags): Result.Result<Flags, string> => {
	const [flag, value, ...rest] = argv;

	if (flag === undefined) {
		return Result.succeed(found);
	}

	const switchKey = switchFlags.get(flag);
	const key = switchKey ?? valuedFlags.get(flag);

	if (key !== undefined && (key in found.values || key in found.switched)) {
		return Result.fail(`${flag} is given twice`);
	}

	if (switchKey !== undefined) {
		return flagsIn(Arr.drop(argv, 1), { ...found, switched: { ...found.switched, [switchKey]: true } });
	}

	if (key === undefined) {
		return Result.fail(`${flag} is not a flag`);
	}

	return value === undefined
		? Result.fail(`${flag} needs a value`)
		: flagsIn(rest, { ...found, values: { ...found.values, [key]: value } });
};

const briefOf = Effect.fn("briefOf")(function* (cwd: string, values: Flags["values"]) {
	const message = Rec.get(values, "message");
	const file = Rec.get(values, "messageFile");

	if (Option.isSome(message)) {
		return Option.isSome(file)
			? yield* Effect.fail("give the brief with --message or --message-file, not both")
			: message.value;
	}

	if (Option.isNone(file)) {
		return yield* Effect.fail("give the brief with --message or --message-file");
	}

	const sources = yield* BriefSources;
	const path = yield* Path.Path;

	return yield* Effect.mapError(
		sources.read(path.resolve(cwd, file.value)),
		({ why }) => `cannot read --message-file ${file.value}: ${why}`,
	);
});

export const callOf = Effect.fn("callOf")(function* ({
	argv,
	cwd,
	parent,
}: {
	readonly argv: ReadonlyArray<string>;
	readonly cwd: string;
	readonly parent: Self;
}) {
	const { values, switched } = yield* Effect.fromResult(flagsIn(argv));
	const message = yield* briefOf(cwd, values);
	const call = { ...Rec.remove(values, "messageFile"), ...switched, message };
	const params = delegateParams({ table: modelTable, roles: childRoles(parent), inheritsGoal: false });

	if (Check(params, call)) {
		return { ...call, message };
	}

	const problems = Arr.map(
		Errors(params, call),
		({ instancePath, message: problem }) => `${flagOf(Str.slice(1)(instancePath))} ${problem}`,
	);

	return yield* Effect.fail(Arr.join(problems, ", "));
});
