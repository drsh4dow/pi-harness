import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { BriefSources } from "#src/client/brief-sources/index.ts";
import { request } from "#src/client/control-socket/socket.ts";
import { ControlReply, ControlRequest, PI_OWNED_WORK_SOCK } from "#src/client/control-socket/wire.ts";
import { Asked, type Call, askedOf, owUsage } from "./argv.ts";

export { owFlagOf } from "./argv.ts";

type Env = Readonly<Record<string, string | undefined>>;

interface Report {
	readonly stdout: string;
	readonly stderr: string;
	readonly exitCode: 0 | 1 | 2;
}

const noSocket = `${PI_OWNED_WORK_SOCK} is unset; ow works only inside a pi root or owner running on antigravity`;

const messageFrom = Effect.fn("messageFrom")(function* (cwd: string, file: string) {
	if (file === "-") {
		const stdio = yield* Stdio.Stdio;

		return yield* stdio.stdin.pipe(
			Stream.decodeText,
			Stream.mkString,
			Effect.mapError(({ message }) => `cannot read the message from stdin: ${message}`),
		);
	}

	const sources = yield* BriefSources;
	const path = yield* Path.Path;

	return yield* Effect.mapError(
		sources.read(path.resolve(cwd, file)),
		({ why }) => `cannot read --message-file ${file}: ${why}`,
	);
});

const Details = Schema.fromJsonString(Schema.Json);

const sent = Effect.fn("sent")(function* (
	{ env, cwd }: { readonly env: Env; readonly cwd: string },
	{ tool, params, messageFile }: Call,
) {
	const path = yield* Effect.fromOption(
		Option.filter(Option.fromNullishOr(env[PI_OWNED_WORK_SOCK]), Str.isNonEmpty),
		() => noSocket,
	);

	const withMessage = yield* Option.match(messageFile, {
		onNone: () => Effect.succeed(params),
		onSome: (file) => Effect.map(messageFrom(cwd, file), (message) => ({ ...params, message })),
	});

	const line = yield* Effect.orDie(Schema.encodeEffect(ControlRequest)({ tool, params: withMessage, cwd }));
	const replied = yield* Effect.mapError(request({ path, line }), ({ why }) => `cannot reach pi at ${path}: ${why}`);

	const { isError, details } = yield* Effect.mapError(
		Schema.decodeEffect(ControlReply)(replied),
		({ message: why }) => `pi's reply is not one ow reads: ${why}`,
	);

	const shown = yield* Effect.orDie(Schema.encodeEffect(Details)(details));

	return { stdout: shown, stderr: "", exitCode: isError ? 1 : 0 } satisfies Report;
});

export const ow = (run: { readonly argv: ReadonlyArray<string>; readonly env: Env; readonly cwd: string }) =>
	Result.match(askedOf(run.argv), {
		onFailure: (why) => Effect.succeed<Report>({ stdout: "", stderr: `${owUsage}\now: ${why}`, exitCode: 2 }),
		onSuccess: Asked.$match({
			Help: ({ usage }) => Effect.succeed<Report>({ stdout: usage, stderr: "", exitCode: 0 }),
			Call: (asked) =>
				Effect.match(sent(run, asked), {
					onFailure: (why): Report => ({ stdout: "", stderr: `ow: ${why}`, exitCode: 1 }),
					onSuccess: (report) => report,
				}),
		}),
	});
