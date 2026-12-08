import * as NodeSocket from "@effect/platform-node/NodeSocket";
import * as NodeSocketServer from "@effect/platform-node/NodeSocketServer";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Function from "effect/Function";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Socket from "effect/socket/Socket";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

export class ControlSocketError extends Schema.TaggedError<ControlSocketError, { readonly brand: unique symbol }>()(
	"ControlSocketError",
	{ path: Schema.String, why: Schema.String },
) {}

type Env = Readonly<Record<string, string | undefined>>;

interface Owner {
	readonly pid: number;
	readonly uid: number;
}

export const ownProcess = (): Owner => ({ pid: process.pid, uid: process.getuid?.() ?? -1 });

export const controlSocketOf: {
	(owner: Owner): (env: Env) => string;
	(env: Env, owner: Owner): string;
} = Function.dual(2, (env: Env, { pid, uid }: Owner): string => {
	const runtime = Option.filter(Option.fromUndefinedOr(env["XDG_RUNTIME_DIR"]), Str.isNonEmpty);
	const dir = Option.getOrElse(runtime, () => `/tmp/pi-ow-${String(uid)}`);

	return `${dir}/pi-ow-${String(pid)}.sock`;
});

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
			const handled = Effect.scoped(Effect.flatMap(Effect.abortSignal, (peerGone) => handle(line, peerGone)));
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

const ownerOnlySocket = ({ type, uid, mode }: FileSystem.File.Info) =>
	type === "Socket" && Option.contains(uid, ownProcess().uid) && mode % 0o100 === 0;

export const reachable = (path: string): Effect.Effect<boolean, never, FileSystem.FileSystem | Path.Path> =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const dir = (yield* Path.Path).dirname(path);

		const folder = yield* fs.lstat(dir);

		if (Option.isSome(ownerOnlyRefusal(dir, folder))) {
			return false;
		}

		const entry = yield* fs.lstat(path);

		if (!ownerOnlySocket(entry)) {
			return false;
		}

		const socket = yield* NodeSocket.makeNet({ path, openTimeout: "1 second" });

		yield* Effect.scoped(socket.reader);

		return true;
	}).pipe(Effect.orElseSucceed(() => false));

const exchange = ({ path, line }: { readonly path: string; readonly line: string }) =>
	Effect.map(NodeSocket.makeNet({ path }), (conn) =>
		Stream.pipeThroughChannel(
			Stream.concat(Stream.make(`${line}\n`), Stream.never),
			Socket.toChannelString<never>(conn),
		),
	);

export const request = (sent: { readonly path: string; readonly line: string }) =>
	Stream.unwrap(exchange(sent)).pipe(
		Stream.catchReason("SocketError", "SocketCloseError", (reason, error) =>
			reason.code === 1000 ? Stream.empty : Stream.fail(error),
		),
		Stream.splitLines,
		Stream.runHead,
		Effect.mapError((error) => ControlSocketError.make({ path: sent.path, why: error.message })),
		Effect.flatMap(
			Effect.fromOption(() => ControlSocketError.make({ path: sent.path, why: "closed before it replied" })),
		),
	);
