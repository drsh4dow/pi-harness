import * as Arr from "effect/Array";
import * as Data from "effect/Data";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { ControlTool } from "#src/client/control-socket/wire.ts";
import { shellWord } from "#src/primitives/text.ts";

type Params = Readonly<Record<string, Schema.Json>>;

type Asked = Data.TaggedEnum<{
	Help: { readonly usage: string };
	Call: { readonly tool: ControlTool; readonly params: Params; readonly messageFile: Option.Option<string> };
}>;

export const Asked = Data.taggedEnum<Asked>();

export type Call = Data.TaggedEnum.Value<Asked, "Call">;

export const owUsage = `usage: ow <command> [flags]
  ow watch --name <n> [--deadline <s>] -- <cmd...>
  ow serve --name <n> [--ready <text>] -- <cmd...>
  ow delegate --name <n> [--model <alias|provider/id>] [--thinking <level>] [--fast true|false] (--message <text> | --message-file <path|->) [--cwd <dir>] [--instructions-file <path>] [--group <name>]
  ow delegate --continues <ref> [--message <text> | --message-file <path|->] [--group <name>]
  ow select_work --folder <project/work> --mode <start|resume>
  ow group --name <n> <ref>...
  ow cancel <ref>...
  ow wait [--timeout <s>] [<ref>...]
  ow ls
Each command asks the pi in PI_OWNED_WORK_SOCK and prints the reply's details as JSON.
--message-file - reads the message from stdin. ow wait takes no result and gives up after 5 s by default.
Exit 1 when pi answers with an error or cannot be reached, 2 on a usage error.`;

const waitSeconds = 5;

const delegateValued = [
	"name",
	"continues",
	"model",
	"thinking",
	"fast",
	"message",
	"cwd",
	"instructionsFile",
	"group",
];

export const owFlagOf = (key: string) => `--${Str.kebabCase(key)}`;

const keyed = (keys: ReadonlyArray<string>) => new Map(Arr.map(keys, (key) => [owFlagOf(key), key] as const));

interface FlagTable {
	readonly valued: ReadonlyMap<string, string>;
	readonly takesWords: boolean;
}

const flagTable = ({
	valued,
	takesWords = false,
}: {
	readonly valued: ReadonlyArray<string>;
	readonly takesWords?: boolean;
}): FlagTable => ({ valued: keyed(valued), takesWords });

interface Flags {
	readonly values: Readonly<Record<string, string>>;
	readonly words: ReadonlyArray<string>;
}

const flagsFrom = (table: FlagTable, argv: ReadonlyArray<string>, found: Flags): Result.Result<Flags, string> => {
	const [flag, value, ...rest] = argv;

	if (flag === undefined) {
		return Result.succeed(found);
	}

	const key = table.valued.get(flag);

	if (key !== undefined && key in found.values) {
		return Result.fail(`${flag} is given twice`);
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

const flagsIn = (table: FlagTable, argv: ReadonlyArray<string>) => flagsFrom(table, argv, { values: {}, words: [] });

const call = (tool: ControlTool, params: Params, messageFile = Option.none<string>()) =>
	Asked.Call({ tool, params, messageFile });

const commandIn = (argv: ReadonlyArray<string>) =>
	Result.gen(function* () {
		const [flags, rest] = Arr.span(argv, (word) => word !== "--");
		const words = Arr.drop(rest, 1);

		if (!Arr.isReadonlyArrayNonEmpty(words)) {
			return yield* Result.fail("give the command after --");
		}

		const command = words.length === 1 ? words[0] : Arr.join(Arr.map(words, shellWord), " ");

		return { flags, command };
	});

const nameIn = (values: Flags["values"]) => Result.fromOption(Rec.get(values, "name"), () => "give a --name");

const secondsIn = (values: Flags["values"], key: string): Result.Result<Params, string> =>
	Option.match(Rec.get(values, key), {
		onNone: () => Result.succeed({}),
		onSome: (value) => {
			const seconds = Number(value);

			return Str.isNonEmpty(Str.trim(value)) && Number.isFinite(seconds)
				? Result.succeed({ [key]: seconds })
				: Result.fail(`--${key} takes a number of seconds, not ${value}`);
		},
	});

const refsOf = (words: ReadonlyArray<string>) => Arr.map(words, (ref) => ({ ref }));

const someRefs = (words: ReadonlyArray<string>) =>
	Arr.isReadonlyArrayNonEmpty(words) ? Result.succeed(refsOf(words)) : Result.fail("give at least one ref");

const watchFlags = flagTable({ valued: ["name", "deadline"] });

const serveFlags = flagTable({ valued: ["name", "ready"] });

const delegateFlags = flagTable({ valued: [...delegateValued, "messageFile"] });

const groupFlags = flagTable({ valued: ["name"], takesWords: true });

const waitFlags = flagTable({ valued: ["timeout"], takesWords: true });

const refsOnly = flagTable({ valued: [], takesWords: true });

const none = flagTable({ valued: [] });

const parsers: Record<ControlTool, (argv: ReadonlyArray<string>) => Result.Result<Asked, string>> = {
	select_work: (argv) =>
		Result.gen(function* () {
			const { values } = yield* flagsIn(flagTable({ valued: ["folder", "mode"] }), argv);
			const { folder, mode } = values;

			if (folder === undefined || Str.isEmpty(Str.trim(folder))) {
				return yield* Result.fail("give a --folder");
			}

			if (mode !== "start" && mode !== "resume") {
				return yield* Result.fail("give --mode start or resume");
			}

			return call("select_work", { folder, mode });
		}),
	watch: (argv) =>
		Result.gen(function* () {
			const { flags, command } = yield* commandIn(argv);
			const { values } = yield* flagsIn(watchFlags, flags);
			const name = yield* nameIn(values);
			const deadline = yield* secondsIn(values, "deadline");

			return call("watch", { name, command, ...deadline });
		}),
	serve: (argv) =>
		Result.gen(function* () {
			const { flags, command } = yield* commandIn(argv);
			const { values } = yield* flagsIn(serveFlags, flags);

			yield* nameIn(values);

			return call("serve", { ...values, command });
		}),
	delegate: (argv) =>
		Result.gen(function* () {
			const { values } = yield* flagsIn(delegateFlags, argv);
			const messageFile = Rec.get(values, "messageFile");

			if (Rec.has(values, "message") && Option.isSome(messageFile)) {
				return yield* Result.fail("give the message with --message or --message-file, not both");
			}

			const params = Rec.remove(values, "messageFile");
			const { fast } = values;

			if (fast === undefined) {
				return call("delegate", params, messageFile);
			}

			if (fast !== "true" && fast !== "false") {
				return yield* Result.fail("--fast takes true or false");
			}

			return call("delegate", { ...params, fast: fast === "true" }, messageFile);
		}),
	group: (argv) =>
		Result.gen(function* () {
			const { values, words } = yield* flagsIn(groupFlags, argv);
			const name = yield* nameIn(values);

			return call("group", { name, of: yield* someRefs(words) });
		}),
	cancel: (argv) =>
		Result.gen(function* () {
			const { words } = yield* flagsIn(refsOnly, argv);

			return call("cancel", { of: yield* someRefs(words) });
		}),
	wait: (argv) =>
		Result.gen(function* () {
			const { values, words } = yield* flagsIn(waitFlags, argv);
			const timeout = yield* secondsIn(values, "timeout");
			const of = Arr.isReadonlyArrayNonEmpty(words) ? { of: refsOf(words) } : {};

			return call("wait", { ...of, timeout: waitSeconds, ...timeout });
		}),
	ls: (argv) => Result.map(flagsIn(none, argv), () => call("ls", {})),
};

const isTool = Schema.is(ControlTool);

const asksForHelp = (argv: ReadonlyArray<string>) => Arr.some(argv, (word) => word === "--help" || word === "-h");

export const askedOf = (argv: ReadonlyArray<string>): Result.Result<Asked, string> => {
	const [command, ...rest] = argv;

	if (command === undefined) {
		return Result.fail("give a command");
	}

	if (command === "--help" || command === "-h") {
		return Result.succeed(Asked.Help({ usage: owUsage }));
	}

	if (!isTool(command)) {
		return Result.fail(`${command} is not an ow command`);
	}

	return asksForHelp(Arr.takeWhile(rest, (word) => word !== "--"))
		? Result.succeed(Asked.Help({ usage: owUsage }))
		: parsers[command](rest);
};
