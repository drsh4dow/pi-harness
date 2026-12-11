import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Latch from "effect/Latch";
import * as Schema from "effect/Schema";

import { run, scratchFolder } from "#devtools/testing/index.ts";
import { ControlReply, ControlRequest, controlSocketOf, listen, ownProcess, request } from "./index.ts";

const scratch = scratchFolder("pi-control-socket");

const sockets = { made: 0 };

const freshFolder = () => `${scratch}/${String((sockets.made += 1))}`;

const freshPath = () => `${freshFolder()}/pi.sock`;

const echo = (line: string) => Effect.succeed(line);

test.each([
	{ env: { XDG_RUNTIME_DIR: "/run/user/1000" }, path: "/run/user/1000/pi-ow-42.sock" },
	{ env: {}, path: "/tmp/pi-ow-1000/pi-ow-42.sock" },
	{ env: { XDG_RUNTIME_DIR: "" }, path: "/tmp/pi-ow-1000/pi-ow-42.sock" },
])("the control socket of pid 42 of user 1000 under $env is $path", ({ env, path }) => {
	expect(controlSocketOf({ env, owner: { pid: 42, uid: 1000 } })).toBe(path);
});

const modeOf = (path: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const { mode } = yield* fs.stat(path);

		return (mode % 0o1000).toString(8);
	});

test("with no XDG_RUNTIME_DIR, the socket binds in a folder under /tmp that it makes for its owner alone", () =>
	run(
		Effect.gen(function* () {
			const path = controlSocketOf({ env: {}, owner: ownProcess() });

			yield* listen({ path, handle: echo });

			const reply = yield* request({ path, line: "ping" });
			const folder = yield* modeOf(`/tmp/pi-ow-${String(ownProcess().uid)}`);

			expect({ reply, folder }).toEqual({ reply: "ping", folder: "700" });
		}),
	));

test("a socket whose folders are missing, as a missing XDG_RUNTIME_DIR, makes each for its owner alone", () =>
	run(
		Effect.gen(function* () {
			const runtime = `${freshFolder()}/run/user`;
			const path = `${runtime}/pi-ow-42.sock`;

			yield* listen({ path, handle: echo });

			const reply = yield* request({ path, line: "ping" });

			expect({ reply, folder: yield* modeOf(runtime) }).toEqual({ reply: "ping", folder: "700" });
		}),
	));

const refusedFolders = [
	{
		name: "a folder other users can reach",
		folder: `${scratch}/open`,
		why: `other users can reach ${scratch}/open, mode 750`,
	},
	{
		name: "a link to a folder only its owner reaches",
		folder: `${scratch}/link`,
		why: `${scratch}/link is a SymbolicLink, not a folder`,
	},
	{ name: "/tmp itself, another user's folder", folder: "/tmp", why: "/tmp belongs to another user" },
];

test("a socket in a folder that is not its owner's alone is refused, and binds nothing", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;

			yield* fs.makeDirectory(`${scratch}/open`);
			yield* fs.chmod(`${scratch}/open`, 0o750);
			yield* fs.makeDirectory(`${scratch}/private`, { mode: 0o700 });
			yield* fs.symlink(`${scratch}/private`, `${scratch}/link`);

			const refusals = yield* Effect.forEach(refusedFolders, ({ folder }) =>
				Effect.gen(function* () {
					const path = `${folder}/pi-ow-test-${String(process.pid)}.sock`;
					const failure = yield* Effect.flip(listen({ path, handle: echo }));
					const bound = yield* fs.exists(path);

					return { error: failure._tag, why: failure.why, bound };
				}),
			);

			const linked = yield* fs.readDirectory(`${scratch}/private`);

			expect({ refusals, linked }).toEqual({
				refusals: Arr.map(refusedFolders, ({ why }) => ({ error: "ControlSocketError", why, bound: false })),
				linked: [],
			});
		}),
	));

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

test("a request and its reply cross the socket as one line each, and both ends decode them with the wire schemas", () =>
	run(
		Effect.gen(function* () {
			const path = freshPath();
			const seen: Array<typeof ControlRequest.Type> = [];

			yield* listen({
				path,
				handle: (line) =>
					Effect.gen(function* () {
						const asked = yield* Schema.decodeEffect(ControlRequest)(line);

						seen.push(asked);

						return yield* Schema.encodeEffect(ControlReply)({
							isError: false,
							details: { tool: asked.tool, cwd: asked.cwd },
						});
					}).pipe(Effect.orDie),
			});

			const line = yield* Schema.encodeEffect(ControlRequest)({
				tool: "watch",
				params: { name: "tests", command: "bun test" },
				cwd: "/work",
			});

			const reply = yield* Effect.flatMap(request({ path, line }), Schema.decodeEffect(ControlReply));

			expect({ seen, reply }).toEqual({
				seen: [{ tool: "watch", params: { name: "tests", command: "bun test" }, cwd: "/work" }],
				reply: { isError: false, details: { tool: "watch", cwd: "/work" } },
			});
		}),
	));

test("a socket binds over a file left at its path, lets only its owner connect, and is gone once its scope closes", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const folder = freshFolder();
			const path = `${folder}/pi.sock`;

			yield* fs.makeDirectory(folder, { mode: 0o700 });
			yield* fs.writeFileString(path, "left by a process that died");

			const bound = Effect.gen(function* () {
				yield* listen({ path, handle: echo });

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

test("a request to a path nothing listens on fails with a ControlSocketError that names the system's reason", () =>
	run(
		Effect.gen(function* () {
			const path = freshPath();
			const failure = yield* Effect.flip(request({ path, line: "ping" }));

			expect({ error: failure._tag, why: failure.why }).toEqual({
				error: "ControlSocketError",
				why: `connect ENOENT ${path}`,
			});
		}),
	));
