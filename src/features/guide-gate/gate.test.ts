import { expect, test } from "bun:test";

import {
	type SessionCompactEvent,
	SessionManager,
	type SessionStartEvent,
	type SlashCommandInfo,
	type ToolCallEvent,
	type ToolCallEventResult,
} from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Str from "effect/String";

import { run } from "#devtools/testing/index.ts";
import type { GuideFile } from "#src/features/loaded/index.ts";
import type { Role } from "#src/features/owned-work/index.ts";
import { guidesFor } from "#src/features/prompt/index.ts";
import { type Call, type GuideEvent, callOf, firedBy } from "./events.ts";
import { type Moment, heldBack, reasonOf } from "./gate.ts";
import { guideGate } from "./index.ts";
import { listedIn } from "./listed.ts";

const commit = firedBy({ tool: "bash", argsJson: '{"command":"git commit -m x"}', path: undefined });
const ticket = firedBy({ tool: "bash", argsJson: '{"command":"gh issue create -t x"}', path: undefined });
const pr = firedBy({ tool: "bash", argsJson: '{"command":"gh pr create --fill"}', path: undefined });
const tsEdit = firedBy({ tool: "edit", argsJson: "{}", path: "src/app.ts" });

const guide = (name: string): GuideFile => ({ kind: "skill", name, path: `/guides/${name}.md` });

const moment: Moment = {
	fired: commit,
	fitting: [guide("writing-good-commits"), guide("code-simplification")],
	inContext: new Set<string>(),
	blocked: new Set<string>(),
};

const namesHeld = (at: Moment) => Option.map(heldBack(at), ({ guides }) => Arr.map(guides, ({ name }) => name));

test("a commit with neither guide in context is held back for both", () => {
	expect(namesHeld(moment)).toEqual(Option.some(["writing-good-commits", "code-simplification"]));
});

test("a guide already in context is not named again", () => {
	expect(namesHeld({ ...moment, inContext: new Set(["writing-good-commits"]) })).toEqual(
		Option.some(["code-simplification"]),
	);
});

test("nothing is held back when every fitting guide is in context, none fits, or the event already blocked", () => {
	expect([
		heldBack({ ...moment, inContext: new Set(["writing-good-commits", "code-simplification"]) }),
		heldBack({ ...moment, fitting: [] }),
		heldBack({ ...moment, blocked: new Set(["git commit"]) }),
	]).toEqual([Option.none(), Option.none(), Option.none()]);
});

test("an event without the block flag is never held back", () => {
	expect(heldBack({ ...moment, fired: ticket, fitting: [guide("writing-good-tickets")] })).toEqual(Option.none());
});

const heldAt = (each: Call) =>
	namesHeld({ ...moment, fired: firedBy(each), fitting: [guide("dumpfile"), guide("blast-radius")] });

test("local media in a PR and a schema edit are held back for their guides, a README image is not", () => {
	expect([
		heldAt(callOf({ tool: "bash", args: { command: 'gh pr create --body "![shot](shot.png)"' } })),
		heldAt(callOf({ tool: "write", args: { path: "src/db/schema.ts", content: "" } })),
		heldAt(callOf({ tool: "write", args: { path: "README.md", content: "![shot](shot.png)" } })),
	]).toEqual([Option.some(["dumpfile"]), Option.some(["blast-radius"]), Option.none()]);
});

test("the reason names each guide with its path, says to run the call again, and does not claim the prompt lists them", () => {
	const reason = heldBack(moment).pipe(Option.getOrThrow, reasonOf);

	expect([
		Str.includes("writing-good-commits (/guides/writing-good-commits.md)")(reason),
		Str.includes("code-simplification (/guides/code-simplification.md)")(reason),
		Str.includes("run the same call again")(reason),
		Str.includes("not in your context")(reason),
		Str.includes("listed in your prompt")(reason),
	]).toEqual([true, true, true, true, false]);
});

const fixture = `${import.meta.dirname}/guides-fixture`;

const shipped: ReadonlyArray<GuideFile> = [
	...Arr.map(["writing-good-commits", "no-comments", "typescript-best-practices"], (name): GuideFile => ({
		kind: "skill",
		name,
		path: `${fixture}/skills/${name}/SKILL.md`,
	})),
	...Arr.map(["code-simplification", "opening-a-pr"], (name): GuideFile => ({
		kind: "playbook",
		name,
		path: `${fixture}/playbooks/${name}.md`,
	})),
];

const heldFor = ({
	role,
	fired,
	read,
}: {
	readonly role: Role;
	readonly fired: ReadonlyArray<GuideEvent>;
	readonly read: ReadonlyArray<string>;
}) =>
	Effect.map(guidesFor({ role, guides: shipped }), (fitting) =>
		namesHeld({ fired, fitting, inContext: new Set(read), blocked: new Set() }),
	);

test("an owner's commit is held for the hidden skill and the playbook", () =>
	Effect.gen(function* () {
		const held = yield* heldFor({ role: "owner", fired: commit, read: [] });

		expect(held).toEqual(Option.some(["writing-good-commits", "code-simplification"]));
	}).pipe(run));

test("a leaf's commit is held for the hidden skill, never for the playbook", () =>
	Effect.gen(function* () {
		const held = yield* heldFor({ role: "leaf", fired: commit, read: [] });

		expect(held).toEqual(Option.some(["writing-good-commits"]));
	}).pipe(run));

test("a PR is held for a hidden playbook and a hidden skill scoped to the root and owners, but not for a leaf", () =>
	Effect.gen(function* () {
		const held = yield* Effect.forEach(["root", "leaf"] satisfies ReadonlyArray<Role>, (role) =>
			heldFor({ role, fired: pr, read: [] }),
		);

		expect(held).toEqual([Option.some(["opening-a-pr", "no-comments"]), Option.none()]);
	}).pipe(run));

test("a visible skill is held for every role, as before", () => {
	const roles: ReadonlyArray<Role> = ["root", "owner", "leaf"];

	return Effect.gen(function* () {
		const held = yield* Effect.forEach(roles, (role) => heldFor({ role, fired: tsEdit, read: [] }));

		expect(held).toEqual(Arr.map(roles, () => Option.some(["typescript-best-practices"])));
	}).pipe(run);
});

test("a hidden guide already read is not named again", () =>
	Effect.gen(function* () {
		const held = yield* Effect.forEach(["owner", "leaf"] satisfies ReadonlyArray<Role>, (role) =>
			heldFor({ role, fired: commit, read: ["writing-good-commits"] }),
		);

		expect(held).toEqual([Option.some(["code-simplification"]), Option.none()]);
	}).pipe(run));

test("the listed guides are the names in the principles, playbooks and skills lists of a prompt", () => {
	const prompt = Arr.join(
		[
			"<role>\n- not-a-guide: text\n</role>",
			'<principles dir="/p">\n- prove-it-works: when\n</principles>',
			'<playbooks dir="/b">\n- feature: when\n</playbooks>',
			'<available_skills dir="/s">\n- swarm: when\n- verify-x (/x/SKILL.md): when\n</available_skills>',
			'<available_skills dir="/t">\n- web-docs: when\n</available_skills>',
		],
		"\n",
	);

	expect(Arr.sort([...listedIn(prompt)], Order.String)).toEqual([
		"feature",
		"prove-it-works",
		"swarm",
		"verify-x",
		"web-docs",
	]);
});

type ToolCallHandler = Parameters<Parameters<ReturnType<typeof guideGate>>[0]["on"]>[1];

type Registered =
	| readonly ["session_start", (event: SessionStartEvent) => Promise<void>]
	| readonly ["session_compact", (event: SessionCompactEvent) => Promise<void>]
	| readonly ["session_tree", () => void]
	| readonly ["tool_call", ToolCallHandler];

const skillCommand = (name: string): SlashCommandInfo => ({
	name: `skill:${name}`,
	source: "skill",
	sourceInfo: { path: `${fixture}/skills/${name}/SKILL.md`, source: "local", scope: "user", origin: "top-level" },
});

const rootEnv = { HOME: "/home/u" };
const leafEnv = { HOME: "/home/u", PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_ROLE: "leaf", PI_OWNED_WORK_SLICE: "s" };

const tsEditCall: ToolCallEvent = {
	type: "tool_call",
	toolCallId: "c1",
	toolName: "edit",
	input: { path: "src/x.ts", edits: [{ oldText: "a", newText: "b" }] },
};

const commitCall: ToolCallEvent = {
	type: "tool_call",
	toolCallId: "c2",
	toolName: "bash",
	input: { command: "git commit -m x" },
};

const gated = (env: Readonly<Record<string, string>>, event: ToolCallEvent) => {
	const starts: Array<(event: SessionStartEvent) => Promise<void>> = [];
	const toolCalls: Array<ToolCallHandler> = [];

	guideGate(env)({
		on: (...[name, handler]: Registered) => {
			if (name === "tool_call") {
				toolCalls.push(handler);
			} else if (name === "session_start") {
				starts.push(handler);
			}
		},
		getCommands: () => Arr.map(["typescript-best-practices", "writing-good-commits"], skillCommand),
	});

	const ctx = { cwd: "/home/u/repo", sessionManager: SessionManager.inMemory() };

	return Effect.andThen(
		Effect.forEach(starts, (start) => Effect.promise(() => start({ type: "session_start", reason: "startup" }))),
		Effect.forEach(toolCalls, (handler) => Effect.promise(() => handler(event, ctx))),
	);
};

const heldNaming = (results: ReadonlyArray<ToolCallEventResult | undefined>, name: string) =>
	Arr.map(results, (result) => result?.block === true && Str.includes(name)(result.reason ?? ""));

test("a guide event the orchestrator guard refuses is not held back, so the guard's refusal comes first", () =>
	Effect.gen(function* () {
		const results = yield* gated(rootEnv, tsEditCall);

		expect(results).toEqual([undefined]);
	}).pipe(run));

test("the same guide events are held back when the orchestrator guard lets them through", () =>
	Effect.gen(function* () {
		const [leafEdit, rootCommit, leafCommit] = yield* Effect.all([
			gated(leafEnv, tsEditCall),
			gated(rootEnv, commitCall),
			gated(leafEnv, commitCall),
		]);

		expect([
			heldNaming(leafEdit, "typescript-best-practices"),
			heldNaming(rootCommit, "writing-good-commits"),
			heldNaming(leafCommit, "writing-good-commits"),
		]).toEqual([[true], [true], [true]]);
	}).pipe(run));
