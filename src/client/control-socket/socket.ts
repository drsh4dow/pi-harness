import * as NodeSocketServer from "@effect/platform-node/NodeSocketServer";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Socket from "effect/socket/Socket";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { exchange } from "#src/client/line-socket/index.ts";
import { ConfirmMergeReply, ConfirmMergeRequest, type ConfirmMergeTarget } from "./wire.ts";

export class ControlSocketError extends Schema.TaggedError<ControlSocketError, { readonly brand: unique symbol }>()(
	"ControlSocketError",
	{ path: Schema.String, why: Schema.String },
) {}

type Env = Readonly<Record<string, string | undefined>>;

export interface Owner {
	readonly pid: number;
	readonly uid: number;
}

export const ownProcess = (): Owner => ({ pid: process.pid, uid: process.getuid?.() ?? -1 });

export const controlSocketOf = ({ env, owner: { pid, uid } }: { readonly env: Env; readonly owner: Owner }): string => {
	const runtime = Option.filter(Option.fromUndefinedOr(env["XDG_RUNTIME_DIR"]), Str.isNonEmpty);
	const dir = Option.getOrElse(runtime, () => `/tmp/pi-ow-${String(uid)}`);

	return `${dir}/pi-ow-${String(pid)}.sock`;
};

type Pull = Effect.Effect<ReadonlyArray<string>, Socket.SocketError>;

const firstLine = (pull: Pull, read = ""): Effect.Effect<string, Socket.SocketError> =>
	Effect.flatMap(pull, (chunks) => {
		const [line, ...rest] = Str.split(read + Arr.join(chunks, ""), "\n");

		return Arr.isReadonlyArrayNonEmpty(rest) ? Effect.succeed(line) : firstLine(pull, line);
	});

type Handle<Services> = (line: string, peerGone: AbortSignal) => Effect.Effect<string, never, Services>;

const answer =
	<Services>(handle: Handle<Services>) =>
	(socket: Socket.Socket) =>
		Effect.gen(function* () {
			const pull = yield* Socket.readerString(socket);
			const { write } = yield* socket.writer;
			const line = yield* firstLine(pull);

			const handled = Effect.abortSignal.pipe(
				Effect.flatMap((peerGone) => handle(line, peerGone)),
				Effect.scoped,
			);

			const reply = yield* Effect.raceFirst(handled, Effect.forever(pull));

			yield* write(`${reply}\n`);
		}).pipe(Effect.scoped, Effect.ignore);

const ownerOnlyRefusal = (dir: string, { type, uid, mode }: FileSystem.File.Info): Option.Option<string> => {
	if (type !== "Directory") {
		return Option.some(`${dir} is a ${type}, not a folder`);
	}

	if (!Option.contains(uid, ownProcess().uid)) {
		return Option.some(`${dir} belongs to another user`);
	}

	if (mode % 0o100 !== 0) {
		return Option.some(`other users can reach ${dir}, mode ${(mode % 0o1000).toString(8)}`);
	}

	return Option.none();
};

export const listen = <Services>({ path, handle }: { readonly path: string; readonly handle: Handle<Services> }) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const dir = (yield* Path.Path).dirname(path);

		yield* fs.makeDirectory(dir, { recursive: true, mode: 0o700 });

		const folder = yield* fs.lstat(dir);

		yield* Option.match(ownerOnlyRefusal(dir, folder), {
			onNone: () => Effect.void,
			onSome: (why) => Effect.fail(ControlSocketError.make({ path, why })),
		});

		const unlink = fs.remove(path, { force: true });

		yield* Effect.acquireRelease(unlink, () => Effect.ignore(unlink));

		const server = yield* NodeSocketServer.make({ path });

		yield* fs.chmod(path, 0o600);
		yield* Effect.forkScoped(server.run(answer(handle)));
	}).pipe(
		Effect.catchTags({
			PlatformError: ({ message }) => Effect.fail(ControlSocketError.make({ path, why: message })),
			SocketServerError: ({ message }) => Effect.fail(ControlSocketError.make({ path, why: message })),
		}),
	);

const whyOf = ({ message, reason }: Socket.SocketError): string =>
	"cause" in reason && Predicate.isError(reason.cause) ? reason.cause.message : message;

export const request = (sent: { readonly path: string; readonly line: string }) =>
	exchange(sent).pipe(
		Stream.runHead,
		Effect.mapError((error) => ControlSocketError.make({ path: sent.path, why: whyOf(error) })),
		Effect.flatMap(
			Effect.fromOption(() => ControlSocketError.make({ path: sent.path, why: "closed before it replied" })),
		),
	);

export const confirmMerge = ({ path, target }: { readonly path: string; readonly target: ConfirmMergeTarget }) =>
	Effect.gen(function* () {
		const line = yield* Schema.encodeEffect(ConfirmMergeRequest)({ kind: "confirm-merge", target }).pipe(
			Effect.mapError(({ message }) =>
				ControlSocketError.make({ path, why: `the merge target does not encode: ${message}` }),
			),
		);

		const replied = yield* request({ path, line });

		return yield* Schema.decodeEffect(ConfirmMergeReply)(replied).pipe(
			Effect.mapError(({ message }) =>
				ControlSocketError.make({ path, why: `pi's reply is not a merge confirmation: ${message}` }),
			),
		);
	});
