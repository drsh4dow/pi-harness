import * as NodeSocket from "@effect/platform-node/NodeSocket";
import * as NodeSocketServer from "@effect/platform-node/NodeSocketServer";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Function from "effect/Function";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Socket from "effect/socket/Socket";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

export class ControlSocketError extends Schema.TaggedError<ControlSocketError, { readonly brand: unique symbol }>()(
	"ControlSocketError",
	{ path: Schema.String, why: Schema.String },
) {}

type Env = Readonly<Record<string, string | undefined>>;

export const controlSocketOf: {
	(pid: number): (env: Env) => string;
	(env: Env, pid: number): string;
} = Function.dual(2, (env: Env, pid: number): string => {
	const dir = Option.filter(Option.fromUndefinedOr(env["XDG_RUNTIME_DIR"]), Str.isNonEmpty);

	return `${Option.getOrElse(dir, () => "/tmp")}/pi-ow-${String(pid)}.sock`;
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

export const listen = <Services>({ path, handle }: { readonly path: string; readonly handle: Handle<Services> }) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const unlink = fs.remove(path, { force: true });

		yield* Effect.acquireRelease(unlink, () => Effect.ignore(unlink));

		const server = yield* NodeSocketServer.make({ path });

		yield* fs.chmod(path, 0o600);
		yield* Effect.forkScoped(server.run(answer(handle)));
	}).pipe(Effect.mapError((cause) => ControlSocketError.make({ path, why: cause.message })));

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
