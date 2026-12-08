import * as Arr from "effect/Array";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { PI_OWNED_WORK_SOCK } from "#src/client/agy/index.ts";
import { request } from "#src/client/pi/index.ts";
import { asksForHelp, bothBriefs, briefFile, delegateFlags, flagsIn, flagTable } from "./flags.ts";

const Tool = Schema.Literals(["watch", "serve", "delegate", "group", "cancel", "wait", "ls"]);

type Tool = typeof Tool.Type;

type Params = Readonly<Record<string, Schema.Json>>;

type Asked = Data.TaggedEnum<{
	Help: { readonly usage: string };
	Call: { readonly tool: Tool; readonly params: Params; readonly messageFile: Option.Option<string> };
}>;

export const Asked = Data.taggedEnum<Asked>();

export const owUsage = `usage: ow <command> [flags]
  ow watch --name <name> [--deadline <seconds>] -- <command...>
  ow serve --name <name> [--ready <text>] -- <command...>
  ow delegate --name <name> --role leaf|owner --model <alias> --goal "<one sentence>" (--message "<brief>" | --message-file <path>) [--cwd <dir>] [--reviews <pr number or URL>] [--allow-publish] [--instructions-file <path>] [--design yours|<sketch path>] [--state <dir>] [--group "<words>"]
  ow delegate --continues <ref> [--message "<brief>" | --message-file <path>] [--group "<words>"]
  ow group --name <name> <ref>...
  ow cancel <ref>...
  ow wait [--timeout <seconds>] [<ref>...]
  ow ls
Each command asks pi's owned-work ledger over the socket in PI_OWNED_WORK_SOCK and prints the reply's details as JSON.
Exit 1 when pi answers with an error or cannot be reached, 2 on a usage error.`;

const call = (tool: Tool, params: Params, messageFile = Option.none<string>()) =>
	Asked.Call({ tool, params, messageFile });

const plainWord = /^[\w@%+=:,./-]+$/u;

const shellWord = (word: string) => (plainWord.test(word) ? word : `'${Str.replaceAll("'", String.raw`'\''`)(word)}'`);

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

const nameIn = (values: Readonly<Record<string, string>>) =>
	Result.fromOption(Rec.get(values, "name"), () => "give a --name");

const secondsIn = (values: Readonly<Record<string, string>>, key: string): Result.Result<Params, string> =>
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

const groupFlags = flagTable({ valued: ["name"], takesWords: true });

const waitFlags = flagTable({ valued: ["timeout"], takesWords: true });

const refsOnly = flagTable({ valued: [], takesWords: true });

const none = flagTable({ valued: [] });

const parsers: Record<Tool, (argv: ReadonlyArray<string>) => Result.Result<Asked, string>> = {
	watch: (argv) =>
		Result.gen(function* () {
			const { flags, command } = yield* commandIn(argv);
			const { values } = yield* flagsIn({ table: watchFlags, argv: flags });

			yield* nameIn(values);

			return call("watch", { ...values, command, ...(yield* secondsIn(values, "deadline")) });
		}),
	serve: (argv) =>
		Result.gen(function* () {
			const { flags, command } = yield* commandIn(argv);
			const { values } = yield* flagsIn({ table: serveFlags, argv: flags });

			yield* nameIn(values);

			return call("serve", { ...values, command });
		}),
	delegate: (argv) =>
		Result.gen(function* () {
			const { values, switched } = yield* flagsIn({ table: delegateFlags, argv });
			const messageFile = Rec.get(values, "messageFile");

			if (Rec.has(values, "message") && Option.isSome(messageFile)) {
				return yield* Result.fail(bothBriefs);
			}

			return call("delegate", { ...Rec.remove(values, "messageFile"), ...switched }, messageFile);
		}),
	group: (argv) =>
		Result.gen(function* () {
			const { values, words } = yield* flagsIn({ table: groupFlags, argv });
			const name = yield* nameIn(values);

			return call("group", { name, of: yield* someRefs(words) });
		}),
	cancel: (argv) =>
		Result.gen(function* () {
			const { words } = yield* flagsIn({ table: refsOnly, argv });

			return call("cancel", { of: yield* someRefs(words) });
		}),
	wait: (argv) =>
		Result.gen(function* () {
			const { values, words } = yield* flagsIn({ table: waitFlags, argv });
			const of = Arr.isReadonlyArrayNonEmpty(words) ? { of: refsOf(words) } : {};

			return call("wait", { ...of, ...(yield* secondsIn(values, "timeout")) });
		}),
	ls: (argv) => Result.map(flagsIn({ table: none, argv }), () => call("ls", {})),
};

const isTool = Schema.is(Tool);

export const askedOf = (argv: ReadonlyArray<string>): Result.Result<Asked, string> => {
	const [command, ...rest] = argv;

	if (command === "--help" || command === "-h") {
		return Result.succeed(Asked.Help({ usage: owUsage }));
	}

	if (command === undefined) {
		return Result.fail("give a command");
	}

	if (!isTool(command)) {
		return Result.fail(`${command} is not an ow command`);
	}

	return asksForHelp(Arr.takeWhile(rest, (word) => word !== "--"))
		? Result.succeed(Asked.Help({ usage: owUsage }))
		: parsers[command](rest);
};

type Env = Readonly<Record<string, string | undefined>>;

interface Report {
	readonly stdout: ReadonlyArray<string>;
	readonly stderr: ReadonlyArray<string>;
	readonly exitCode: 0 | 1 | 2;
}

const Sent = Schema.fromJsonString(
	Schema.Struct({ tool: Tool, params: Schema.Record(Schema.String, Schema.Json), cwd: Schema.String }),
);

const Reply = Schema.fromJsonString(Schema.Struct({ isError: Schema.Boolean, details: Schema.Json }));

const Details = Schema.fromJsonString(Schema.Json);

const noSocket = `${PI_OWNED_WORK_SOCK} is unset: ow works only inside pi, and agy outside pi starts delegates with ow-spawn`;

const sent = Effect.fn("sent")(function* (
	{ env, cwd }: { readonly env: Env; readonly cwd: string },
	{ tool, params, messageFile }: Data.TaggedEnum.Value<Asked, "Call">,
) {
	const path = yield* Effect.fromOption(
		Option.filter(Option.fromNullishOr(env[PI_OWNED_WORK_SOCK]), Str.isNonEmpty),
		() => noSocket,
	);

	const brief = yield* Option.match(messageFile, {
		onNone: () => Effect.succeed({}),
		onSome: (file) => Effect.map(briefFile(cwd, file), (message) => ({ message })),
	});

	const line = yield* Effect.orDie(Schema.encodeEffect(Sent)({ tool, params: { ...params, ...brief }, cwd }));

	const replied = yield* Effect.mapError(request({ path, line }), ({ why }) => `cannot reach pi at ${path}: ${why}`);

	const { isError, details } = yield* Effect.mapError(
		Schema.decodeEffect(Reply)(replied),
		({ message }) => `pi's reply is not one ow reads: ${message}`,
	);

	const shown = yield* Effect.orDie(Schema.encodeEffect(Details)(details));

	return { stdout: [shown], stderr: [], exitCode: isError ? 1 : 0 } satisfies Report;
});

export const ow = (run: { readonly argv: ReadonlyArray<string>; readonly env: Env; readonly cwd: string }) =>
	Result.match(askedOf(run.argv), {
		onFailure: (why) => Effect.succeed<Report>({ stdout: [], stderr: [owUsage, `ow: ${why}`], exitCode: 2 }),
		onSuccess: Asked.$match({
			Help: ({ usage }) => Effect.succeed<Report>({ stdout: [usage], stderr: [], exitCode: 0 }),
			Call: (asked) =>
				Effect.match(sent(run, asked), {
					onFailure: (why): Report => ({ stdout: [], stderr: [`ow: ${why}`], exitCode: 1 }),
					onSuccess: (report) => report,
				}),
		}),
	});
