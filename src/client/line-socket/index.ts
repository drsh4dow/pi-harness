import * as NodeSocket from "@effect/platform-node/NodeSocket";
import * as Effect from "effect/Effect";
import * as Socket from "effect/socket/Socket";
import * as Stream from "effect/Stream";

export const exchange = ({
	path,
	line,
}: {
	readonly path: string;
	readonly line: string;
}): Stream.Stream<string, Socket.SocketError> =>
	Stream.unwrap(
		Effect.map(NodeSocket.makeNet({ path }), (conn) =>
			Stream.pipeThroughChannel(
				Stream.concat(Stream.make(`${line}\n`), Stream.never),
				Socket.toChannelString<never>(conn),
			),
		),
	).pipe(
		Stream.catchReason("SocketError", "SocketCloseError", (reason, error) =>
			reason.code === 1000 ? Stream.empty : Stream.fail(error),
		),
		Stream.splitLines,
	);
