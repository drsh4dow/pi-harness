import { beforeAll, expect, test } from "bun:test";

import {
	SessionManager,
	type SessionShutdownEvent,
	type SessionStartEvent,
	type SessionTreeEvent,
	type ToolCallEvent,
	type ToolExecutionEndEvent,
	type ToolResultEvent,
	type ToolResultEventResult,
} from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type * as PlatformError from "effect/PlatformError";
import * as Str from "effect/String";

import { fakeHc, fakePiEvents, labelRequests, scratchFolder } from "#devtools/testing/index.ts";
import { type StateFolder, stateFolderLayer } from "#src/client/state-folder/index.ts";
import { type Watched, entryKind, finishCall, lastFolder, stateFolder, watchCall } from "./index.ts";

const home = scratchFolder("state-folder-test");
const folder = (work: string) => `${home}/.local/state/pi-agent/pi/${work}`;
const logScript = `${import.meta.dir}/../../../agent/skills/show-me-your-work/scripts/log.sh`;

const sections =
	"## Destination\n\n## Standing instructions\n\n## Waiting on you\n\n## Decisions in force\n\n## Steps\n\n## Status\n\n";

interface Call {
	readonly toolName: string;
	readonly input: string;
	readonly run: Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem>;
}

const write = (path: string, text: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;

		yield* fs.writeFileString(path, text);
	});

const read = (path: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;

		yield* fs.readFileString(path);
	});

const bash = (command: string) =>
	Effect.asVoid(Effect.promise(() => Bun.$`bash -c ${command}`.env({ ...Bun.env, HOME: home }).quiet()));

const finish = Effect.fn("finish")(function* (watched: Watched, toolCallId: string, call: Call) {
	yield* watchCall(watched, { home, toolCallId, toolName: call.toolName, input: call.input });
	yield* call.run;

	const result = { toolCallId, content: [{ type: "text" as const, text: "ran" }], structuredContent: { ran: true } };

	return yield* finishCall(watched, result);
});

const resolve = Effect.fn("resolve")(function* (calls: ReadonlyArray<Call>) {
	const watched: Watched = new Map();
	let last = Option.none<string>();

	for (const [index, call] of calls.entries()) {
		const { wrote } = yield* finish(watched, String(index), call);

		if (Option.isSome(wrote)) {
			last = wrote;
		}
	}

	return last;
});

const runTest = <Value, Failure>(effect: Effect.Effect<Value, Failure, FileSystem.FileSystem | StateFolder>) =>
	effect.pipe(Effect.provide(Layer.provideMerge(stateFolderLayer, NodeServices.layer)), Effect.runPromise);

beforeAll(() =>
	runTest(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;

			for (const work of ["alpha", "beta", "gamma", "delta", "epsilon", "zeta"]) {
				yield* fs.makeDirectory(folder(work), { recursive: true });
				yield* fs.writeFileString(`${folder(work)}/STATE.md`, `# ${work}\n\n${sections}`);
			}

			yield* fs.writeFileString(`${folder("delta")}/STATE.md`, `# delta\n${Str.repeat(30_000)("x")}\n`);
		}),
	),
);

const writeState = (work: string): Call => ({
	toolName: "write",
	input: `{"path":"${folder(work)}/STATE.md","content":"# updated"}`,
	run: write(`${folder(work)}/STATE.md`, `# updated\n\n${sections}`),
});

const writeFile = (path: string, text: string): Call => ({
	toolName: "write",
	input: `{"path":"${path}"}`,
	run: write(path, text),
});

const runBash = (command: string): Call => ({
	toolName: "bash",
	input: `{"command":"${command}"}`,
	run: bash(command),
});

const readState = (work: string): Call => ({
	toolName: "bash",
	input: `{"command":"cat ${folder(work)}/STATE.md"}`,
	run: read(`${folder(work)}/STATE.md`),
});

test("a write names the folder, and a later read of another work's folder does not move it", () =>
	runTest(
		Effect.gen(function* () {
			const resolved = yield* resolve([writeState("alpha"), readState("beta")]);

			expect(resolved).toEqual(Option.some(folder("alpha")));
		}),
	));

test("a bash call that appends a decision through log.sh, with the folder written as ~, moves to that folder", () =>
	runTest(
		Effect.gen(function* () {
			const command = `${logScript} ~/.local/state/pi-agent/pi/beta/decisions.tsv frame "picked a label" simplest none open`;
			const append: Call = { toolName: "bash", input: `{"command":"${command}"}`, run: bash(command) };

			const resolved = yield* resolve([writeState("alpha"), append]);

			expect(resolved).toEqual(Option.some(folder("beta")));
		}),
	));

test("a codemode script that writes a file in a folder it names moves to that folder", () =>
	runTest(
		Effect.gen(function* () {
			const path = `${folder("gamma")}/notes.md`;
			const code = `const state = await tools.read({ path: '${folder("alpha")}/STATE.md' });\\nawait tools.write({ path: '${path}', content: '# Notes' });`;
			const script: Call = { toolName: "codemode", input: `{"code":"${code}"}`, run: write(path, "# Notes\n") };

			const resolved = yield* resolve([writeState("beta"), script]);

			expect(resolved).toEqual(Option.some(folder("gamma")));
		}),
	));

test("a resumed session takes the last folder its branch recorded, and a /tree move back takes the one before", () => {
	const session = SessionManager.inMemory();
	const first = session.appendCustomEntry(entryKind, { folder: folder("alpha") });

	session.appendCustomEntry(entryKind, { folder: folder("beta") });

	const resumed = lastFolder(session.getBranch());

	session.branch(first);

	expect({ resumed, afterTree: lastFolder(session.getBranch()), empty: lastFolder([]) }).toEqual({
		resumed: Option.some(folder("beta")),
		afterTree: Option.some(folder("alpha")),
		empty: Option.none(),
	});
});

const textsOf = (checked: Option.Option<ToolResultEventResult>) => {
	const result = Option.getOrThrow(checked);

	expect(result.isError).toBe(true);
	expect(result).not.toHaveProperty("structuredContent");

	return Arr.map(result.content ?? [], (part) => (part.type === "text" ? part.text : ""));
};

const writeStateText = Effect.fn("writeStateText")(function* (work: string, text: string) {
	const { checked } = yield* finish(new Map(), "0", writeFile(`${folder(work)}/STATE.md`, text));

	return checked;
});

test("a write of STATE.md with a bullet under ## Waiting on you that has no bold lead comes back as an error at that line", () =>
	runTest(
		Effect.gen(function* () {
			const checked = yield* writeStateText(
				"alpha",
				"# alpha\n\n## Waiting on you\n- **Merge PR 3.** I wait.\n- Rotate the key.\n## Status\nGoing.\n",
			);

			const texts = textsOf(checked);

			expect(texts).toHaveLength(2);
			expect(texts[0]).toBe("ran");
			expect(texts[1]).toContain("line 5: ");
			expect(texts[1]).toContain("- **<what the human must do>.**");
		}),
	));

test("a write of a STATE.md whose waiting items all open with a bold lead leaves the result as it was", () =>
	runTest(
		Effect.gen(function* () {
			const checked = yield* writeStateText(
				"beta",
				Str.replace(
					"## Waiting on you\n",
					"## Waiting on you\n- **Merge PR 3.** I wait.\n  - a detail\n",
				)(`# beta\n\n${sections}`),
			);

			expect(checked).toEqual(Option.none());
		}),
	));

test("a write of STATE.md without ## Status comes back as an error naming it, with the six sections to copy", () =>
	runTest(
		Effect.gen(function* () {
			const checked = yield* writeStateText("gamma", `# gamma\n\n${Str.replace("## Status\n\n", "")(sections)}`);

			const texts = textsOf(checked);

			expect(texts[1]).toContain('"## Status"');
			expect(texts[1]).toContain(sections);
		}),
	));

test("a read of a 30 KB STATE.md leaves the result as it was and does not move the folder", () =>
	runTest(
		Effect.gen(function* () {
			const finished = yield* finish(new Map(), "0", readState("delta"));

			expect(finished).toEqual({ wrote: Option.none(), checked: Option.none() });
		}),
	));

test("a write of another file in a folder whose STATE.md is over the cap leaves the result as it was", () =>
	runTest(
		Effect.gen(function* () {
			const path = `${folder("delta")}/notes.md`;
			const finished = yield* finish(new Map(), "0", writeFile(path, "# Notes\n"));

			expect(finished).toEqual({ wrote: Option.some(folder("delta")), checked: Option.none() });
		}),
	));

test("a bash heredoc that grows STATE.md past the cap comes back as an error naming the cap and the decision trail", () =>
	runTest(
		Effect.gen(function* () {
			const command = `cat > ${folder("epsilon")}/STATE.md <<EOF\n# epsilon\n${Str.repeat(25_000)("x")}\nEOF`;
			const { checked } = yield* finish(new Map(), "0", runBash(command));

			const texts = textsOf(checked);

			expect(texts[1]).toContain("24,000");
			expect(texts[1]).toContain("decisions.tsv");
		}),
	));

test("in one parallel batch only the call that writes an invalid STATE.md gets the format error", () =>
	runTest(
		Effect.gen(function* () {
			const watched: Watched = new Map();

			yield* write(`${folder("zeta")}/facts.md`, "");

			const calls: ReadonlyArray<Call> = [
				writeFile(`${folder("zeta")}/facts.md`, "# Facts\n"),
				runBash(`cat ${folder("zeta")}/facts.md`),
				{
					toolName: "read",
					input: `{"path":"${folder("zeta")}/STATE.md"}`,
					run: read(`${folder("zeta")}/STATE.md`),
				},
				writeFile(`${folder("zeta")}/STATE.md`, "# zeta\n"),
			];

			for (const [index, call] of calls.entries()) {
				yield* watchCall(watched, { home, toolCallId: String(index), toolName: call.toolName, input: call.input });
			}

			yield* Effect.forEach(calls, ({ run }) => run, { concurrency: "unbounded" });

			const [facts, cat, readCall, stateWrite] = yield* Effect.forEach(calls, (_call, index) =>
				finishCall(watched, { toolCallId: String(index), content: [{ type: "text", text: "ran" }] }),
			);

			expect(facts).toEqual({ wrote: Option.some(folder("zeta")), checked: Option.none() });
			expect(cat?.checked).toEqual(Option.none());
			expect(readCall?.checked).toEqual(Option.none());
			expect(textsOf(stateWrite?.checked ?? Option.none())[1]).toContain('"## Status"');
		}),
	));

const labelsSent = (requests: ReadonlyArray<string>) =>
	Effect.map(
		labelRequests(requests),
		Arr.map(({ params }) => [params.terminal, params.labels["pi.state"]]),
	);

interface Session {
	readonly sessionManager: SessionManager;
}

interface Handlers {
	session_start: (event: SessionStartEvent, ctx: Session) => Promise<void>;
	session_tree: (event: SessionTreeEvent, ctx: Session) => Promise<void>;
	tool_call: (event: ToolCallEvent) => Promise<void>;
	tool_result: (event: ToolResultEvent) => Promise<ToolResultEventResult | undefined>;
	tool_execution_end: (event: Pick<ToolExecutionEndEvent, "toolCallId">) => void;
	session_shutdown: (event: SessionShutdownEvent) => Promise<void>;
}

type HandlerOf = <Name extends keyof Handlers>(event: Name) => Handlers[Name];

const withExtension = <Value, Failure, Needs>(
	name: string,
	{ inHerdr }: { readonly inHerdr: boolean },
	use: (
		handlerOf: HandlerOf,
		seen: { readonly requests: ReadonlyArray<string>; readonly recorded: ReadonlyArray<unknown> },
	) => Effect.Effect<Value, Failure, Needs>,
) =>
	Effect.scoped(
		Effect.gen(function* () {
			const socket = `${home}/${name}.sock`;
			const requests = yield* fakeHc({ socket, reply: '{"result":{"address":"t1"}}' });
			const terminal = inHerdr ? { HC_TERMINAL_ID: "t1" } : {};
			const recorded: Array<unknown> = [];
			const { on, handlerOf } = fakePiEvents<Handlers>();

			stateFolder({ HOME: home, HC_TERMINAL_SOCKET: socket, ...terminal })({
				appendEntry: (customType, data) => {
					recorded.push({ customType, data });
				},
				on,
			});

			return yield* use(handlerOf, { requests, recorded });
		}),
	);

const writeBeta = (handlerOf: HandlerOf) =>
	Effect.gen(function* () {
		const input = { path: `${folder("beta")}/STATE.md`, content: "# beta" };

		yield* Effect.promise(() =>
			handlerOf("tool_call")({ type: "tool_call", toolCallId: "w", toolName: "write", input }),
		);
		yield* write(input.path, `# beta\n\n${sections}`);
		yield* Effect.promise(() =>
			handlerOf("tool_result")({
				type: "tool_result",
				toolCallId: "w",
				toolName: "write",
				input,
				content: [{ type: "text", text: "ok" }],
				isError: false,
				details: undefined,
			}),
		);
	});

test("a resumed session labels its terminal with the folder its branch last recorded, and a shutdown clears it", () =>
	runTest(
		withExtension("resumed", { inHerdr: true }, (handlerOf, { requests }) =>
			Effect.gen(function* () {
				const session = SessionManager.inMemory();
				const start: SessionStartEvent = { type: "session_start", reason: "resume" };
				const tree: SessionTreeEvent = { type: "session_tree", newLeafId: "alpha", oldLeafId: "root" };

				yield* Effect.promise(() => handlerOf("session_start")(start, { sessionManager: session }));

				session.appendCustomEntry(entryKind, { folder: folder("alpha") });

				yield* Effect.promise(() => handlerOf("session_tree")(tree, { sessionManager: session }));
				yield* Effect.promise(() => handlerOf("session_shutdown")({ type: "session_shutdown", reason: "quit" }));

				const labels = yield* labelsSent(requests);

				expect(labels).toEqual([
					["t1", folder("alpha")],
					["t1", ""],
				]);
			}),
		),
	));

test("a call that writes a new state folder records it in the session and labels the terminal with it", () =>
	runTest(
		withExtension("wrote", { inHerdr: true }, (handlerOf, { requests, recorded }) =>
			Effect.gen(function* () {
				yield* writeBeta(handlerOf);

				const labels = yield* labelsSent(requests);

				expect({ recorded, labels }).toEqual({
					recorded: [{ customType: entryKind, data: { folder: folder("beta") } }],
					labels: [["t1", folder("beta")]],
				});
			}),
		),
	));

test("outside herdr-core a call that writes a new state folder is only recorded", () =>
	runTest(
		withExtension("outside", { inHerdr: false }, (handlerOf, { requests, recorded }) =>
			Effect.gen(function* () {
				yield* writeBeta(handlerOf);

				expect({ recorded, requests }).toEqual({
					recorded: [{ customType: entryKind, data: { folder: folder("beta") } }],
					requests: [],
				});
			}),
		),
	));
