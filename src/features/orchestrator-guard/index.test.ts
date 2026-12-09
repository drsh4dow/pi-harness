import { beforeAll, expect, test } from "bun:test";

import type { ToolCallEvent } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import { PiCli, type StagedBrief, piCliLayer } from "#src/client/pi/index.ts";
import { type Session, orchestratorGuard, publishRefusal, refusal, refusalOf } from "./index.ts";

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
	readonly id?: string;
}

type Handler = Parameters<Parameters<ReturnType<typeof orchestratorGuard>>[0]["on"]>[1];

const guarded = ({ env, event, session = sessionDir, id = "self" }: Call) => {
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
				sessionManager: { getSessionDir: () => session, getSessionId: () => id },
			}),
		),
	);
};

const expectRefused = (call: Call, refused: { readonly tool: "edit" | "write"; readonly path: string }) =>
	Effect.runPromise(
		Effect.map(guarded(call), (result) => {
			expect(result).toEqual({ block: true, reason: refusalOf({ ...refused, host: "pi" }) });
		}),
	);

const expectBlocked = (call: Call, reason: string) =>
	Effect.runPromise(
		Effect.map(guarded(call), (result) => {
			expect(result).toEqual({ block: true, reason });
		}),
	);

const expectThrough = (calls: ReadonlyArray<Call>) =>
	Effect.runPromise(
		Effect.forEach(calls, (call) =>
			Effect.map(guarded(call), (result) => {
				expect(result).toBeUndefined();
			}),
		),
	);

test("in pi, the refusal says the edit is hands-on work for a leaf and hands it to the delegate tool", () => {
	expect(refusalOf({ tool: "write", path: "src/a.ts", host: "pi" })).toBe(
		"The harness refused this write of src/a.ts. A root or an owner edits only its own state: ~/.local/state/pi-agent/, its session folder and /tmp. Any other edit is hands-on work for a leaf. Hand it over with the `delegate` tool, role leaf, in a brief that names the file and the change, then judge its result.",
	);
});

test("in agy, the refusal hands the edit to a leaf started with ow-spawn and collected with hc", () => {
	const reason = refusalOf({ tool: "write", path: "src/a.ts", host: "agy" });

	expect({
		missing: Arr.filter(
			[
				"src/a.ts",
				"hands-on work for a leaf",
				"ow-spawn with `--role leaf`",
				"hc wait --children all",
				'hc read <name> | grep "^ow-spawn:"',
			],
			(text) => !Str.includes(text)(reason),
		),
		namesDelegateTool: Str.includes("`delegate` tool")(reason),
	}).toEqual({ missing: [], namesDelegateTool: false });
});

test("in agy inside pi, the refusal hands the edit to a leaf started with ow delegate, without ow-spawn or hc", () => {
	const reason = refusalOf({ tool: "write", path: "src/a.ts", host: "agy-in-pi" });

	expect({
		missing: Arr.filter(
			["src/a.ts", "hands-on work for a leaf", "`ow delegate --role leaf`", "end your turn"],
			(text) => !Str.includes(text)(reason),
		),
		stale: Arr.filter(["ow-spawn", "hc ", "`delegate` tool"], (text) => Str.includes(text)(reason)),
	}).toEqual({ missing: [], stale: [] });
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
	"/tmp/scratch.txt",
	"file:///tmp/scratch.txt",
])("an orchestrator's write to its own state goes through: %s", (path) =>
	expectThrough([
		{ env: root, event: write(path) },
		{ env: owner, event: edit(path) },
	]),
);

test.each([
	"~/.local/state/pi-agent-evil/work/STATE.md",
	"~/.local/state/pi-agent/../pi-agent-evil/STATE.md",
	"/tmp/../home/u/repo/a.ts",
	"/tmpfile",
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
	expectRefused({ env: {}, event: write("/tmp/scratch.txt") }, { tool: "write", path: "/tmp/scratch.txt" }));

const briefs = scratchFolder("orchestrator-guard");

const plainBrief: Extract<StagedBrief, { readonly role: "leaf" }> = {
	role: "leaf",
	goal: "Cap the retries.",
	state: Option.none(),
	facts: Option.none(),
	destinationFile: Option.none(),
	sharedDocuments: [],
	instructions: Option.none(),
};

const staged = (id: string, brief: StagedBrief) =>
	Effect.flatMap(PiCli, (pi) =>
		Effect.andThen(
			pi.launch({
				session: { id, cwd: "/", dir: briefs },
				name: id,
				message: "m",
				model: { provider: "a", id: "b" },
				thinking: Option.none(),
				readOnly: false,
				brief,
			}),
			pi.release,
		),
	);

const stagingLayer = Layer.provideMerge(piCliLayer([]), NodeServices.layer);

const stagedBoth = Effect.all([
	staged("plain", plainBrief),
	staged("publishing", { ...plainBrief, allowPublish: true }),
]);

beforeAll(() => Effect.runPromise(Effect.provide(stagedBoth, stagingLayer)));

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

const plainLeaf = (event: ToolCallEvent): Call => ({ env: leaf, event, session: briefs, id: "plain" });

const publishingLeaf = (event: ToolCallEvent): Call => ({ env: leaf, event, session: briefs, id: "publishing" });

const published = [
	'git commit -m "Cap the retries"',
	"cd repo && git push origin t2/a4-leaf-guard",
	"git -C . commit -am wip",
	"FOO=1 git push",
	"gh pr create --title x --body y",
	"gh pr merge 3",
	"git --no-pager -c user.name=x commit -m x",
	'  BAR="a b" git -C "my repo" push',
	"bun test; git push",
	"bun test || git push",
	"bun test | git push",
	"sleep 1 & git push",
	"bun test\ngit commit -m x",
	"(git push)",
	"echo $(git commit -m x)",
];

const notPublished = [
	"git grep 'git commit'",
	'rg "git push" src',
	"echo 'gh pr create'",
	'git log --grep="git commit"',
	"echo 'done; git push now'",
	'echo "(git commit -m x)"',
	"bun run check",
	"git status",
	"git commit-graph write",
	"git pushx",
	"gh pr view 3",
	"legit commit",
];

test("the publish refusal says the brief does not allow committing or publishing and asks for the action in the answer", () => {
	expect(publishRefusal).toContain("brief does not allow committing or publishing");
	expect(publishRefusal).toContain("answer");
});

test.each(published)("a leaf's bash command that commits or publishes is refused: %s", (command) =>
	expectBlocked(plainLeaf(bash(command)), publishRefusal),
);

test.each([
	'await tools.bash({command: "git commit -m x", timeout: 30});',
	"await tools.bash({ command: `cd repo && git push`, timeout: 30 });",
	"await tools.bash({'command': 'gh pr merge 3'});",
	'await tools.watch({name: "x", command: "FOO=1 git push"});',
	String.raw`await tools.bash({command: "bun test\ngit push"});`,
])("a leaf's codemode script that hands such a command to a tool is refused: %s", (code) =>
	expectBlocked(plainLeaf(codemode(code)), publishRefusal),
);

test.each(notPublished)("a leaf's bash command that only names those words goes through: %s", (command) =>
	expectThrough([plainLeaf(bash(command))]),
);

test("a leaf's codemode script that holds the words in a string it runs no command with goes through", () =>
	expectThrough([
		plainLeaf(codemode('const note = "git commit -m x"; return note;')),
		plainLeaf(codemode('const steps = [{ subcommand: "git push" }]; return steps;')),
		plainLeaf(codemode("await tools.bash({command: \"git grep 'git push'\", timeout: 30});")),
		plainLeaf(codemode('await tools.bash({command: "bun run check", timeout: 600});')),
	]));

test("a leaf whose brief allows publishing commits and publishes", () =>
	expectThrough([
		...Arr.map(published, (command) => publishingLeaf(bash(command))),
		publishingLeaf(codemode('await tools.bash({command: "git commit -m x", timeout: 30});')),
	]));

test("a leaf whose brief cannot be read is refused a commit", () =>
	expectBlocked({ env: leaf, event: bash("git commit -m x"), session: briefs, id: "unstaged" }, publishRefusal));

test("a root's and an owner's commits and publishes go through", () =>
	expectThrough(
		Arr.flatMap(published, (command) => [
			{ env: root, event: bash(command) },
			{ env: owner, event: bash(command) },
		]),
	));

const artifacts = "/home/u/.gemini/antigravity-cli/brain/c1";

type OutsidePi = Session<string>;

const outsidePi: OutsidePi = {
	host: "agy",
	role: "root",
	cwd: "/home/u/repo",
	home: Option.some(home),
	sessionFolder: Option.some(artifacts),
	brief: Effect.die("a root reads no brief"),
};

const briefAllowing = (allowPublish: boolean): OutsidePi["brief"] => Effect.succeed({ ...plainBrief, allowPublish });

const leafWith = (brief: OutsidePi["brief"]): OutsidePi => ({ ...outsidePi, role: "leaf", brief });

const writeOf = (path: string) => ({ toolName: "write", input: { path, content: "" } });

const commit = { toolName: "bash", input: { command: "git commit -m x" } };

const reasons = (calls: ReadonlyArray<readonly [OutsidePi, { readonly toolName: string; readonly input: unknown }]>) =>
	Effect.forEach(calls, ([session, call]) => Effect.map(refusal({ session, call }), Option.getOrUndefined));

test("outside pi, a root may write its state, /tmp and the session folder it is given, and nothing else", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const found = yield* reasons([
				[outsidePi, writeOf(`${artifacts}/plan.md`)],
				[outsidePi, writeOf("~/.local/state/pi-agent/work/STATE.md")],
				[outsidePi, writeOf("/tmp/x")],
				[outsidePi, writeOf("src/a.ts")],
				[{ ...outsidePi, sessionFolder: Option.none() }, writeOf(`${artifacts}/plan.md`)],
				[{ ...outsidePi, home: Option.none() }, writeOf("/tmp/x")],
			]);

			expect(found).toEqual([
				undefined,
				undefined,
				undefined,
				refusalOf({ tool: "write", path: "src/a.ts", host: "agy" }),
				refusalOf({ tool: "write", path: `${artifacts}/plan.md`, host: "agy" }),
				refusalOf({ tool: "write", path: "/tmp/x", host: "agy" }),
			]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("outside pi, a leaf commits only when the brief it is given allows publishing", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const found = yield* reasons([
				[leafWith(briefAllowing(true)), commit],
				[leafWith(briefAllowing(false)), commit],
				[leafWith(Effect.fail("unreadable")), commit],
				[leafWith(briefAllowing(false)), writeOf("src/a.ts")],
			]);

			expect(found).toEqual([undefined, publishRefusal, publishRefusal, undefined]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("a call whose input does not fit its tool is not refused", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const found = yield* reasons([
				[outsidePi, { toolName: "write", input: { file: "src/a.ts" } }],
				[leafWith(briefAllowing(false)), { toolName: "bash", input: { cmd: "git commit -m x" } }],
			]);

			expect(found).toEqual([undefined, undefined]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));
