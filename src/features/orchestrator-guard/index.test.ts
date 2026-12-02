import { expect, test } from "bun:test";

import type { ToolCallEvent } from "@earendil-works/pi-coding-agent";
import * as Effect from "effect/Effect";

import { orchestratorGuard, refusalOf } from "./index.ts";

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

const guarded = ({ env, event, session = sessionDir }: Call) =>
	Effect.promise(() =>
		orchestratorGuard(env)(event, { cwd: "/home/u/repo", sessionManager: { getSessionDir: () => session } }),
	);

const expectRefused = (call: Call, refused: { readonly tool: "edit" | "write"; readonly path: string }) =>
	Effect.runPromise(
		Effect.map(guarded(call), (result) => {
			expect(result).toEqual({ block: true, reason: refusalOf(refused) });
		}),
	);

const expectThrough = (calls: ReadonlyArray<Call>) =>
	Effect.runPromise(
		Effect.forEach(
			calls,
			(call) =>
				Effect.map(guarded(call), (result) => {
					expect(result).toBeUndefined();
				}),
			{ concurrency: 1 },
		),
	);

test("the refusal says the edit is hands-on work for a leaf and names the delegate tool", () => {
	const reason = refusalOf({ tool: "write", path: "src/a.ts" });

	expect(reason).toContain("src/a.ts");
	expect(reason).toContain("hands-on work for a leaf");
	expect(reason).toContain("`delegate` tool");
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

test("a call that is not an edit or a write goes through", () =>
	expectThrough([
		{ env: root, event: { type: "tool_call", toolCallId: "c3", toolName: "bash", input: { command: "touch a" } } },
	]));
