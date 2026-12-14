import { afterAll, expect, test } from "bun:test";

import {
	SessionManager,
	type SessionShutdownEvent,
	type SessionStartEvent,
	type SessionTreeEvent,
} from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { fakeHc, fakePiEvents, labelRequests, run, scratchFolder } from "#devtools/testing/index.ts";
import { piHost } from "#src/client/pi/index.ts";
import { entryKind, lastFolder, selectWork, stateFolder } from "./index.ts";

const home = scratchFolder("state-folder-test");
const folder = (work: string) => `${home}/.local/state/pi-agent/.pi/${work}`;
const host = piHost(NodeServices.layer);

afterAll(() => host.dispose());

const selection = (session: SessionManager) => {
	const pi = { appendEntry: session.appendCustomEntry.bind(session) };
	const tool = selectWork({ env: { HOME: home }, pi, session, host });

	return (name: string, mode: "start" | "resume") =>
		Effect.promise(() => tool.execute("select", { folder: name, mode }, new AbortController().signal));
};

test("start selects without writing; opening a legacy record twice reads the latest text without rebinding", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const session = SessionManager.inMemory();
			const choose = selection(session);
			const path = `${folder("c++")}/STATE.md`;

			const started = yield* choose(".pi/c++", "start");
			const created = yield* fs.exists(path);

			expect(started.isError).toBeFalse();
			expect(created).toBeFalse();

			yield* fs.makeDirectory(folder("c++"), { recursive: true });

			for (const record of ["## Destination\nKeep this\n", "## Agreement\nKeep this too\n"]) {
				yield* fs.writeFileString(path, record);
				const reply = yield* choose(".pi/c++", "resume");
				const disk = yield* fs.readFileString(path);

				expect(reply.details).toEqual({ session: session.getSessionId(), folder: folder("c++"), record });
				expect(disk).toBe(record);
			}

			expect(session.getBranch()).toHaveLength(1);
			expect(lastFolder(session.getBranch())).toEqual(Option.some(folder("c++")));
		}),
	));

test("a nested legacy record can be selected without following links at any depth", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const session = SessionManager.inMemory();
			const choose = selection(session);
			const work = folder("group/topic/work");
			const record = "## Destination\nResume this project.";

			yield* fs.makeDirectory(work, { recursive: true });
			yield* fs.writeFileString(`${work}/STATE.md`, record);
			yield* fs.symlink(folder("group/topic"), folder("group/link"));

			const resumed = yield* choose(".pi/group/topic/work", "resume");
			const linked = yield* choose(".pi/group/link/work", "resume");

			expect(resumed.details).toEqual({ session: session.getSessionId(), folder: work, record });
			expect(linked.isError).toBeTrue();
			expect(lastFolder(session.getBranch())).toEqual(Option.some(work));
		}),
	));

test("missing, unreadable and out-of-scope records leave the original selection alone", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const session = SessionManager.inMemory();
			const choose = selection(session);

			session.appendCustomEntry(entryKind, { folder: folder("original") });
			yield* fs.makeDirectory(folder("large"), { recursive: true });
			yield* fs.writeFileString(`${folder("large")}/STATE.md`, Str.repeat(12_001)("é"));
			yield* fs.symlink(home, folder("link"));
			yield* fs.makeDirectory(folder("incomplete"));
			yield* fs.writeFileString(`${folder("incomplete")}/STATE.md`, "## Progress\nAn obsolete plan.");
			yield* fs.makeDirectory(folder("other"));
			yield* fs.symlink(`${folder("large")}/STATE.md`, `${folder("other")}/STATE.md`);

			for (const name of [
				"../escape",
				"a/..",
				".pi/./work",
				".pi/other/../work",
				".pi/other//work",
				"/root",
				".pi/link",
				".pi/other",
				".pi/incomplete",
				".pi/large",
			]) {
				expect((yield* choose(name, "start")).isError).toBeTrue();
			}

			expect((yield* choose(".pi/missing", "resume")).isError).toBeTrue();
			expect(lastFolder(session.getBranch())).toEqual(Option.some(folder("original")));
		}),
	));

interface Session {
	readonly sessionManager: SessionManager;
}

interface Handlers {
	session_start: (event: SessionStartEvent, ctx: Session) => Promise<void>;
	session_tree: (event: SessionTreeEvent, ctx: Session) => Promise<void>;
	session_shutdown: (event: SessionShutdownEvent) => Promise<void>;
}

test("the terminal follows branch selection and clears on an empty branch and on exit", () =>
	run(
		Effect.gen(function* () {
			const socket = `${home}/branch.sock`;
			const requests = yield* fakeHc({ socket, reply: '{"result":{"address":"t1"}}' });
			const { on, handlerOf } = fakePiEvents<Handlers>();
			const session = SessionManager.inMemory();
			const ctx = { sessionManager: session };
			const tree: SessionTreeEvent = { type: "session_tree", newLeafId: "alpha", oldLeafId: "root" };

			stateFolder({ HOME: home, HC_TERMINAL_SOCKET: socket, HC_TERMINAL_ID: "t1" })({ on });
			const id = session.appendCustomEntry(entryKind, { folder: folder("alpha") });

			yield* Effect.promise(() => handlerOf("session_start")({ type: "session_start", reason: "resume" }, ctx));
			session.resetLeaf();
			yield* Effect.promise(() => handlerOf("session_tree")(tree, ctx));
			session.branch(id);
			yield* Effect.promise(() => handlerOf("session_tree")(tree, ctx));
			yield* Effect.promise(() => handlerOf("session_shutdown")({ type: "session_shutdown", reason: "quit" }));

			const sent = yield* labelRequests(requests);

			expect(Arr.map(sent, ({ params }) => params.labels[entryKind])).toEqual([
				folder("alpha"),
				"",
				folder("alpha"),
				"",
			]);
		}).pipe(Effect.scoped),
	));
