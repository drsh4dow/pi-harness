import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NodeSocketServer from "@effect/platform-node/NodeSocketServer";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import type * as Scope from "effect/Scope";
import * as Socket from "effect/socket/Socket";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import { exchange } from "./index.ts";

const scratch = scratchFolder("line-socket");

const run = <Value, Failure>(
	body: Effect.Effect<Value, Failure, NodeServices.NodeServices | Scope.Scope>,
): Promise<Value> => Effect.runPromise(body.pipe(Effect.scoped, Effect.provide(NodeServices.layer)));

const firstLine = (pull: Effect.Effect<ReadonlyArray<string>, Socket.SocketError>, read = "") =>
	Effect.flatMap(pull, (chunks): Effect.Effect<string, Socket.SocketError> => {
		const text = read + Arr.join(chunks, "");

		return Str.includes("\n")(text) ? Effect.succeed(text) : firstLine(pull, text);
	});

test("the server gets the line ended by a newline, and the reply comes back split into its lines until the server closes", () =>
	run(
		Effect.gen(function* () {
			const path = `${scratch}/replies.sock`;
			const server = yield* NodeSocketServer.make({ path });
			const received: Array<string> = [];

			yield* Effect.forkScoped(
				server.run((socket) =>
					Effect.gen(function* () {
						const pull = yield* Socket.readerString(socket);
						const { write } = yield* socket.writer;

						const line = yield* firstLine(pull);

						received.push(line);
						yield* write("first\nsec");
						yield* write("ond\n");
					}).pipe(Effect.scoped, Effect.ignore),
				),
			);

			const reply = yield* Stream.runCollect(exchange({ path, line: "ping" }));

			expect({ received, reply }).toEqual({ received: ["ping\n"], reply: ["first", "second"] });
		}),
	));

test("a path with no socket fails with a SocketError", () =>
	run(
		Effect.gen(function* () {
			const failure = yield* exchange({ path: `${scratch}/none.sock`, line: "ping" }).pipe(
				Stream.runCollect,
				Effect.flip,
			);

			expect({ error: failure._tag, reason: failure.reason._tag }).toEqual({
				error: "SocketError",
				reason: "SocketOpenError",
			});
		}),
	));
