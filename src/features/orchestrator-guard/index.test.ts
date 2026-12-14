import { expect, test } from "bun:test";

import type { ToolCallEvent } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { editRefusal, orchestratorGuard, refusalOf } from "./index.ts";

const home = "/home/u";
const sessionDir = "/home/u/.pi/agent/sessions/--home-u-repo--";

const root = { HOME: home };
const owner = { HOME: home, PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_ROLE: "owner", PI_OWNED_WORK_SLICE: "s" };
const leaf = { HOME: home, PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_ROLE: "leaf", PI_OWNED_WORK_SLICE: "s" };

const write = (path: string): ToolCallEvent => ({
	type: "tool_call",
	toolCallId: "c1",
	toolName: "write",
	input: { path, content: "x" },
});

const edit = (path: string): ToolCallEvent => ({
	type: "tool_call",
	toolCallId: "c2",
	toolName: "edit",
	input: { path, edits: [{ oldText: "a", newText: "b" }] },
});

interface Call {
	readonly env: Readonly<Record<string, string>>;
	readonly event: ToolCallEvent;
	readonly session?: string;
}

type Handler = Parameters<Parameters<ReturnType<typeof orchestratorGuard>>[0]["on"]>[1];

const guarded = ({ env, event, session = sessionDir }: Call) => {
	const handlers = new Map<string, Handler>();

	orchestratorGuard(env)({
		on: (name, handler) => {
			handlers.set(name, handler);
		},
	});

	return Effect.flatMap(Effect.fromNullishOr(handlers.get("tool_call")), (handler) =>
		Effect.promise(() =>
			handler(event, {
				cwd: "/home/u/repo",
				sessionManager: { getSessionDir: () => session },
			}),
		),
	);
};

const expectRefused = (call: Call, refused: { readonly tool: "edit" | "write"; readonly path: string }) =>
	Effect.gen(function* () {
		const result = yield* guarded(call);

		expect(result).toEqual({ block: true, reason: refusalOf(refused) });
	}).pipe(Effect.runPromise);

const expectThrough = (calls: ReadonlyArray<Call>) =>
	Effect.runPromise(
		Effect.forEach(calls, (call) =>
			Effect.map(guarded(call), (result) => {
				expect(result).toBeUndefined();
			}),
		),
	);

test("the refusal says the edit is hands-on work for a leaf and hands it to the delegate tool", () => {
	expect(refusalOf({ tool: "write", path: "src/a.ts" })).toBe(
		"The harness refused this write of src/a.ts. A root or an owner edits only its own state: ~/.local/state/pi-agent/ and its session folder. Any other edit is hands-on work for a leaf. Hand it over with the `delegate` tool, role leaf, in a brief that names the file and the change, then judge its result.",
	);
});

test("a root's write to a repo file is refused", () =>
	expectRefused({ env: root, event: write("src/a.ts") }, { tool: "write", path: "src/a.ts" }));

test("an owner's edit of a repo file is refused", () =>
	expectRefused(
		{ env: owner, event: edit("/home/u/repo/README.md") },
		{ tool: "edit", path: "/home/u/repo/README.md" },
	));

test("a leaf's write and edit of a repo file go through", () =>
	expectThrough([
		{ env: leaf, event: write("src/a.ts") },
		{ env: leaf, event: edit("/home/u/repo/README.md") },
	]));

test.each([
	"~/.local/state/pi-agent/work/STATE.md",
	"/home/u/.local/state/pi-agent/work/notes.md",
	"@~/.local/state/pi-agent/work/STATE.md",
	"../.local/state/pi-agent/work/STATE.md",
	`${sessionDir}/abc.steps.md`,
	"file:///home/u/.local/state/pi-agent/work/STATE.md",
])("an orchestrator's write to its own state goes through: %s", (path) =>
	expectThrough([
		{ env: root, event: write(path) },
		{ env: owner, event: edit(path) },
	]),
);

test.each([
	"~/.local/state/pi-agent-evil/work/STATE.md",
	"~/.local/state/pi-agent/../pi-agent-evil/STATE.md",
	"~/.local/state/pi-agent/../../../repo/a.ts",
	"~/.local/state/pi-agent-extra/x.md",
	"/tmp/scratch.txt",
	"file:///tmp/scratch.txt",
	"~/.local/state",
	"~",
	"file:///home/u/repo/a.ts",
	"file://%",
	"/home/u/.pi/agent/sessions/--home-u-other--/x.md",
])("a path outside its own state is refused: %s", (path) =>
	expectRefused({ env: root, event: write(path) }, { tool: "write", path }),
);

test("an in-memory session has no session folder, so the working folder is not let through", () =>
	expectRefused({ env: root, event: write("a.ts"), session: "" }, { tool: "write", path: "a.ts" }));

test("without HOME every write is refused, since ~ cannot be placed", () =>
	expectRefused({ env: {}, event: write(`${sessionDir}/x.md`) }, { tool: "write", path: `${sessionDir}/x.md` }));

test("the edit refusal takes the session folder it is given, such as agy's brain folder, and has nothing to say on a command", () =>
	Effect.gen(function* () {
		const brain = "/home/u/.cache/pi-agent/agy/gemini/antigravity-cli/brain/c1";
		const at = { cwd: "/home/u/repo", home, sessionFolder: brain };

		const refusals = yield* Effect.all({
			brain: editRefusal({ ...at, call: write(`${brain}/plan.md`) }),
			state: editRefusal({ ...at, call: edit("~/.local/state/pi-agent/work/STATE.md") }),
			repo: editRefusal({ ...at, call: edit("src/a.ts") }),
			sessions: editRefusal({ ...at, call: write(`${sessionDir}/x.md`) }),
			command: editRefusal({ ...at, call: { toolName: "bash", input: { command: "rm src/a.ts" } } }),
		});

		expect(refusals).toEqual({
			brain: Option.none(),
			state: Option.none(),
			repo: Option.some(refusalOf({ tool: "edit", path: "src/a.ts" })),
			sessions: Option.some(refusalOf({ tool: "write", path: `${sessionDir}/x.md` })),
			command: Option.none(),
		});
	}).pipe(Effect.provide(NodeServices.layer), Effect.runPromise));

const bash = (command: string): ToolCallEvent => ({
	type: "tool_call",
	toolCallId: "c4",
	toolName: "bash",
	input: { command },
});

const codemode = (code: string): ToolCallEvent => ({
	type: "tool_call",
	toolCallId: "c5",
	toolName: "codemode",
	input: { code },
});

const committed = [
	'git commit -m "Cap the retries"',
	"cd repo && git push origin t2/a4-leaf-guard",
	"git -C . commit -am wip",
	"gh pr create --title x --body y",
	"gh pr merge 3",
];

test("a leaf's commits and pushes go through, in bash and in codemode, since the git and gh wrappers hold external publication", () =>
	expectThrough([
		...Arr.map(committed, (command) => ({ env: leaf, event: bash(command) })),
		{ env: leaf, event: codemode('await tools.bash({command: "git commit -m x", timeout: 30});') },
		{ env: leaf, event: codemode("await tools.bash({ command: `cd repo && git push`, timeout: 30 });") },
	]));

test("a root's and an owner's commits and publishes go through", () =>
	expectThrough(
		Arr.flatMap(committed, (command) => [
			{ env: root, event: bash(command) },
			{ env: owner, event: bash(command) },
		]),
	));
