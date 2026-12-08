import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NodeSocketServer from "@effect/platform-node/NodeSocketServer";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Latch from "effect/Latch";
import type * as Scope from "effect/Scope";

import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { ControlSocketError, controlSocketOf, listen, ownProcess, reachable, request } from "./index.ts";

const scratch = scratchFolder("pi-control-socket");

const sockets = { made: 0 };

const freshFolder = () => `${scratch}/${String((sockets.made += 1))}`;

const freshPath = () => `${freshFolder()}/pi.sock`;

const run = <Value, Failure>(
	body: Effect.Effect<Value, Failure, NodeServices.NodeServices | Scope.Scope>,
): Promise<Value> => Effect.runPromise(body.pipe(Effect.scoped, Effect.provide(NodeServices.layer)));

test.each([
	{ env: { XDG_RUNTIME_DIR: "/run/user/1000" }, path: "/run/user/1000/pi-ow-42.sock" },
	{ env: {}, path: "/tmp/pi-ow-1000/pi-ow-42.sock" },
	{ env: { XDG_RUNTIME_DIR: "" }, path: "/tmp/pi-ow-1000/pi-ow-42.sock" },
])("the control socket of pid 42 of user 1000 under $env is $path", ({ env, path }) => {
	expect(controlSocketOf(env, { pid: 42, uid: 1000 })).toBe(path);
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
			const path = controlSocketOf({}, ownProcess());

			yield* listen({ path, handle: (line) => Effect.succeed(line) });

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

			yield* listen({ path, handle: (line) => Effect.succeed(line) });

			const reply = yield* request({ path, line: "ping" });

			expect({ reply, folder: yield* modeOf(runtime) }).toEqual({ reply: "ping", folder: "700" });
		}),
	));

const refusedFolders = [
	{
		name: "a folder other users can reach",
		folder: `${scratch}/open`,
		why: `other users can reach ${scratch}/open, mode 755`,
	},
	{
		name: "a link to a folder only its owner reaches",
		folder: `${scratch}/link`,
		why: `${scratch}/link is a SymbolicLink, not a folder`,
	},
	{ name: "/tmp itself", folder: "/tmp", why: "/tmp belongs to another user" },
];

test("a socket in a folder that is not its owner's alone is refused, and binds nothing", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;

			yield* fs.makeDirectory(`${scratch}/open`);
			yield* fs.chmod(`${scratch}/open`, 0o755);
			yield* fs.makeDirectory(`${scratch}/private`, { mode: 0o700 });
			yield* fs.symlink(`${scratch}/private`, `${scratch}/link`);

			const refusals = yield* Effect.forEach(refusedFolders, ({ folder }) =>
				Effect.gen(function* () {
					const path = `${folder}/pi-ow-test-${String(process.pid)}.sock`;
					const failure = yield* Effect.flip(listen({ path, handle: (line) => Effect.succeed(line) }));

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

test("a socket binds over a file left at its path, lets only its owner connect, and is gone once its scope closes", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const folder = freshFolder();
			const path = `${folder}/pi.sock`;

			yield* fs.makeDirectory(folder, { mode: 0o700 });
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

test("a socket that listens is reachable, and the check hands its handler no line and leaves it answering", () =>
	run(
		Effect.gen(function* () {
			const path = freshPath();
			const handled: Array<string> = [];

			yield* listen({
				path,
				handle: (line) =>
					Effect.as(
						Effect.sync(() => handled.push(line)),
						line,
					),
			});

			const live = yield* reachable(path);
			const reply = yield* request({ path, line: "ping" });

			expect({ live, reply, handled }).toEqual({ live: true, reply: "ping", handled: ["ping"] });
		}),
	));

const privateFolder = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const folder = freshFolder();

	yield* fs.makeDirectory(folder, { mode: 0o700 });

	return folder;
});

const deadSocketIn = (folder: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = `${folder}/dead.sock`;
		const bindAndExit = 'require("node:net").createServer().listen(process.argv[1], () => process.exit(0))';

		yield* Effect.promise(() => Bun.spawn(["bun", "-e", bindAndExit, path]).exited);
		yield* fs.chmod(path, 0o600);

		return path;
	});

test("a missing path, a socket whose listener closed, a socket left by a process that died and a regular file are not reachable", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const [empty, dying, holding] = yield* Effect.all([privateFolder, privateFolder, privateFolder]);
			const missing = `${empty}/pi.sock`;
			const closed = freshPath();

			yield* Effect.scoped(listen({ path: closed, handle: (line) => Effect.succeed(line) }));

			const dead = yield* deadSocketIn(dying);
			const regular = `${holding}/pi.sock`;

			yield* fs.writeFileString(regular, "not a socket", { mode: 0o600 });

			const found = yield* Effect.forEach([missing, closed, dead, regular], reachable);

			expect({ dead: yield* fs.exists(dead), found }).toEqual({ dead: true, found: [false, false, false, false] });
		}),
	));

test("a socket that listens in a folder other users can reach is not reachable, though the same socket in a private folder is", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;

			const listening = (folder: string) =>
				Effect.gen(function* () {
					const path = `${folder}/pi.sock`;
					const server = yield* NodeSocketServer.make({ path });

					yield* fs.chmod(path, 0o600);
					yield* Effect.forkScoped(server.run(() => Effect.void));

					return path;
				});

			const open = freshFolder();

			yield* fs.makeDirectory(open);
			yield* fs.chmod(open, 0o755);

			const ownerOnly = yield* privateFolder;

			const [exposed, kept] = yield* Effect.forEach([open, ownerOnly], (folder) =>
				Effect.flatMap(listening(folder), reachable),
			);

			expect({ exposed, kept }).toEqual({ exposed: false, kept: true });
		}),
	));

test("a request to a path nothing listens on fails with a ControlSocketError", () =>
	run(
		Effect.gen(function* () {
			const failure = yield* Effect.flip(request({ path: freshPath(), line: "ping" }));

			expect(failure).toBeInstanceOf(ControlSocketError);
		}),
	));
