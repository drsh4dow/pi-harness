import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Latch from "effect/Latch";
import type * as Scope from "effect/Scope";

import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { ControlSocketError, controlSocketOf, listen, request } from "./index.ts";

const scratch = scratchFolder("pi-control-socket");

const sockets = { made: 0 };

const freshPath = () => `${scratch}/${String((sockets.made += 1))}.sock`;

const run = <Value, Failure>(
	body: Effect.Effect<Value, Failure, FileSystem.FileSystem | Scope.Scope>,
): Promise<Value> => Effect.runPromise(body.pipe(Effect.scoped, Effect.provide(NodeServices.layer)));

test.each([
	{ env: { XDG_RUNTIME_DIR: "/run/user/1000" }, path: "/run/user/1000/pi-ow-42.sock" },
	{ env: {}, path: "/tmp/pi-ow-42.sock" },
	{ env: { XDG_RUNTIME_DIR: "" }, path: "/tmp/pi-ow-42.sock" },
])("the control socket of pid 42 under $env is $path", ({ env, path }) => {
	expect(controlSocketOf(env, 42)).toBe(path);
});

test("each connection gets the reply to its own line, while another connection still waits for its reply", () =>
	run(
		Effect.gen(function* () {
			const path = freshPath();
			const release = yield* Latch.make();

			yield* listen({
				path,
				handle: (line) => Effect.as(line === "held" ? release.await : Effect.void, `got ${line}`),
			});

			const held = yield* Effect.forkChild(request({ path, line: "held" }));
			const quick = yield* request({ path, line: "quick" });

			yield* release.open;

			const late = yield* Fiber.join(held);

			expect({ quick, late }).toEqual({ quick: "got quick", late: "got held" });
		}),
	));

test("a socket binds over a file left at its path, lets only its owner connect, and is gone once its scope closes", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = freshPath();

			yield* fs.writeFileString(path, "left by a process that died");

			const bound = Effect.gen(function* () {
				yield* listen({ path, handle: (line) => Effect.succeed(line) });

				const { mode } = yield* fs.stat(path);
				const reply = yield* request({ path, line: "ping" });

				return { mode: (mode % 0o1000).toString(8), reply };
			});

			const whileBound = yield* Effect.scoped(bound);
			const left = yield* fs.exists(path);

			expect({ ...whileBound, left }).toEqual({ mode: "600", reply: "ping", left: false });
		}),
	));

test("a peer that hangs up before its reply aborts the signal its handler holds", () =>
	run(
		Effect.gen(function* () {
			const path = freshPath();
			const handling = yield* Latch.make();
			const hungUp = yield* Latch.make();

			yield* listen({
				path,
				handle: (_line, peerGone) => {
					peerGone.addEventListener("abort", () => {
						hungUp.openUnsafe();
					});

					return Effect.andThen(handling.open, Effect.never);
				},
			});

			const peer = yield* Effect.forkChild(request({ path, line: "wait" }));

			yield* handling.await;
			yield* Fiber.interrupt(peer);
			yield* hungUp.await;
		}),
	));

test("a request to a path nothing listens on fails with a ControlSocketError", () =>
	run(
		Effect.gen(function* () {
			const failure = yield* Effect.flip(request({ path: freshPath(), line: "ping" }));

			expect(failure).toBeInstanceOf(ControlSocketError);
		}),
	));
