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
	NodeSocket.makeNet({ path }).pipe(
		Effect.map((conn) =>
			Stream.make(`${line}\n`).pipe(
				Stream.concat(Stream.never),
				Stream.pipeThroughChannel(Socket.toChannelString<never>(conn)),
			),
		),
		Stream.unwrap,
		Stream.catchReason("SocketError", "SocketCloseError", (reason, error) =>
			reason.code === 1000 ? Stream.empty : Stream.fail(error),
		),
		Stream.splitLines,
	);
