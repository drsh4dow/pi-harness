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
import { type Self, childRoles, delegateParams, modelTable } from "#src/features/owned-work/index.ts";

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

interface FlagTable {
	readonly valued: ReadonlyMap<string, string>;
	readonly switches: ReadonlyMap<string, string>;
	readonly takesWords: boolean;
}

export const flagTable = ({
	valued: valuedKeys,
	switches: switchKeys = [],
	takesWords = false,
}: {
	readonly valued: ReadonlyArray<string>;
	readonly switches?: ReadonlyArray<string>;
	readonly takesWords?: boolean;
}): FlagTable => ({ valued: keyed(valuedKeys), switches: keyed(switchKeys), takesWords });

const spawnFlags = flagTable({ valued: [...valued, "messageFile"], switches });

export const delegateFlags = flagTable({ valued: [...valued, "messageFile", "name", "continues"], switches });

export const usage =
	'usage: hc run --bg --name <name> -- ow-spawn --role leaf|owner --model <alias> --goal "<one sentence>" (--message "<brief>" | --message-file <path>) [--cwd <dir>] [--reviews <pr number or URL>] [--allow-publish] [--instructions-file <path>] [--design yours|<sketch path>] [--state <dir>] [--group "<words>"]';

export const asksForHelp = (argv: ReadonlyArray<string>) =>
	Arr.some(argv, (word) => word === "--help" || word === "-h");

interface Flags {
	readonly values: Readonly<Record<string, string>>;
	readonly switched: Readonly<Record<string, true>>;
	readonly words: ReadonlyArray<string>;
}

const noFlags: Flags = { values: {}, switched: {}, words: [] };

const flagsFrom = (table: FlagTable, argv: ReadonlyArray<string>, found: Flags): Result.Result<Flags, string> => {
	const [flag, value, ...rest] = argv;

	if (flag === undefined) {
		return Result.succeed(found);
	}

	const switchKey = table.switches.get(flag);
	const key = switchKey ?? table.valued.get(flag);

	if (key !== undefined && (key in found.values || key in found.switched)) {
		return Result.fail(`${flag} is given twice`);
	}

	if (switchKey !== undefined) {
		return flagsFrom(table, Arr.drop(argv, 1), { ...found, switched: { ...found.switched, [switchKey]: true } });
	}

	if (key === undefined) {
		return table.takesWords && !Str.startsWith("-")(flag)
			? flagsFrom(table, Arr.drop(argv, 1), { ...found, words: [...found.words, flag] })
			: Result.fail(`${flag} is not a flag`);
	}

	return value === undefined
		? Result.fail(`${flag} needs a value`)
		: flagsFrom(table, rest, { ...found, values: { ...found.values, [key]: value } });
};

export const flagsIn = ({ table, argv }: { readonly table: FlagTable; readonly argv: ReadonlyArray<string> }) =>
	flagsFrom(table, argv, noFlags);

export const bothBriefs = "give the brief with --message or --message-file, not both";

export const briefFile = Effect.fn("briefFile")(function* (cwd: string, file: string) {
	const sources = yield* BriefSources;
	const path = yield* Path.Path;

	return yield* Effect.mapError(
		sources.read(path.resolve(cwd, file)),
		({ why }) => `cannot read --message-file ${file}: ${why}`,
	);
});

const briefOf = Effect.fn("briefOf")(function* (cwd: string, values: Flags["values"]) {
	const message = Rec.get(values, "message");
	const file = Rec.get(values, "messageFile");

	if (Option.isSome(message)) {
		return Option.isSome(file) ? yield* Effect.fail(bothBriefs) : message.value;
	}

	if (Option.isNone(file)) {
		return yield* Effect.fail("give the brief with --message or --message-file");
	}

	return yield* briefFile(cwd, file.value);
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
	const { values, switched } = yield* Effect.fromResult(flagsIn({ table: spawnFlags, argv }));
	const message = yield* briefOf(cwd, values);
	const call = { ...Rec.remove(values, "messageFile"), ...switched, message };
	const params = delegateParams({ table: modelTable, roles: childRoles(parent), inheritsGoal: false });

	if (Check(params, call)) {
		return call;
	}

	const problems = Arr.map(
		Errors(params, call),
		({ instancePath, message: problem }) => `${flagOf(Str.slice(1)(instancePath))} ${problem}`,
	);

	return yield* Effect.fail(Arr.join(problems, ", "));
});
