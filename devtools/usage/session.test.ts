import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import type { Receipt } from "#src/client/agy/index.ts";
import { type GuideOnDisk, libraryOf } from "./guides.ts";
import { factsOf, startOf } from "./session.ts";

const linesOf = (name: string, count: number) =>
	Arr.makeBy(count, (line) => `Line ${String(line)} of the ${name} guide, long enough to mark it.`);

const file = (name: string, lines: ReadonlyArray<string>) => `---\nname: ${name}\n---\n\n${Arr.join(lines, "\n")}\n`;

const big = linesOf("big", 8);
const small = linesOf("small", 3);
const shared = linesOf("shared", 8);
const retired = linesOf("retired", 6);

const library = libraryOf({
	today: [
		{ kind: "skill", name: "big", text: file("big", big) },
		{ kind: "principle", name: "small", text: file("small", small) },
		{ kind: "playbook", name: "shared", text: file("shared", shared) },
	],
	past: [
		{ kind: "principle", name: "small", text: file("small", Arr.take(shared, 5)) },
		{ kind: "skill", name: "retired", text: file("retired", retired) },
	],
});

const marker = "<!-- pi-routing:v1 -->";

const prompt = {
	type: "message",
	message: {
		role: "system",
		content: "",
		timestamp: 0,
		sections: {
			preamble:
				'<role>\nYou are a leaf.\n</role>\n<principles dir="/p">\n- small: when it fits\n</principles>\n<playbooks dir="/b">\n- shared: when it fits\n</playbooks>\n<!-- pi-routing:v1 -->',
			skills: "<available_skills>\n- big: when it fits\n</available_skills>",
		},
	},
};

const shown = (text: string, isError = false) => ({
	type: "message",
	message: {
		role: "toolResult",
		toolCallId: "t",
		toolName: "read",
		content: [{ type: "text", text }],
		isError,
	},
});

type ToolUse = readonly [string, Readonly<Record<string, string>>];

const calls = (...uses: ReadonlyArray<ToolUse>) => ({
	type: "message",
	message: {
		role: "assistant",
		provider: "openai",
		usage: { input: 0, cacheRead: 1, cacheWrite: 0 },
		content: Arr.map(uses, ([name, args]) => ({ type: "toolCall", id: "t", name, arguments: args })),
	},
});

const codemodeResult = (...made: ReadonlyArray<ToolUse>) => ({
	type: "message",
	message: {
		role: "toolResult",
		toolCallId: "t",
		toolName: "codemode",
		content: [{ type: "text", text: "done" }],
		isError: false,
		nestedCalls: {
			complete: true,
			calls: Arr.map(made, ([name, args], at) => ({ id: `t/${String(at)}`, name, status: "ok", arguments: args })),
		},
	},
});

const reply = calls();
const header = { type: "session", id: "s", timestamp: "2026-11-10T09:00:00.000Z", cwd: "/home/u/app" };

const encodeJson = Schema.encodeUnknownOption(Schema.fromJsonString(Schema.Unknown));
const jsonLine = (value: Schema.Json) => Option.getOrElse(encodeJson(value), () => "");

const factsFor = (entries: ReadonlyArray<Schema.Json>) => {
	const text = Arr.join(Arr.map([header, prompt, ...entries], jsonLine), "\n");

	return factsOf({ library, text });
};

const loadedIn = (entries: ReadonlyArray<Schema.Json>) => {
	const loaded = Option.match(factsFor(entries), {
		onNone: () => new Map<GuideOnDisk, string>(),
		onSome: (facts) => facts.loaded,
	});

	return Arr.map([...loaded], ([guide, by]) => `${guide.name} by ${by}`);
};

const joined = (lines: ReadonlyArray<string>) => Arr.join(lines, "\n");
const first = (lines: ReadonlyArray<string>, count: number) => joined(Arr.take(lines, count));
const after = (lines: ReadonlyArray<string>, count: number) => joined(Arr.drop(lines, count));

const bigPath = "/home/u/.pi/agent/skills/big/SKILL.md";

const cases = [
	{ name: "five of a guide's own lines load it", entries: [shown(first(big, 5)), reply], loaded: ["big by lines"] },
	{ name: "four of eight lines do not", entries: [shown(first(big, 4)), reply], loaded: [] },
	{
		name: "all three lines of a small guide load it",
		entries: [shown(joined(small)), reply],
		loaded: ["small by lines"],
	},
	{ name: "two of three lines do not", entries: [shown(first(small, 2)), reply], loaded: [] },
	{
		name: "lines spread over several results add up",
		entries: [shown(first(big, 3)), shown(after(big, 3)), reply],
		loaded: ["big by lines"],
	},
	{
		name: "a confirmed read loads a guide by path",
		entries: [calls(["read", { path: bigPath }]), shown("partial")],
		loaded: ["big by path"],
	},
	{
		name: "an unanswered read does not load a guide",
		entries: [calls(["read", { path: bigPath }])],
		loaded: [],
	},
	{
		name: "a failed read loads nothing, even with markers in the error",
		entries: [calls(["read", { path: bigPath }]), shown(`ENOENT\n${joined(big)}`, true)],
		loaded: [],
	},
	{
		name: "a literal path in codemode is not evidence of a read",
		entries: [calls(["codemode", { code: `const path = "${bigPath}"` }]), codemodeResult()],
		loaded: [],
	},
	{
		name: "a nested read uses its successful result, not a literal in the script",
		entries: [calls(["codemode", { code: "await tools.read({path})" }]), codemodeResult(["read", { path: bigPath }])],
		loaded: ["big by path"],
	},
	{
		name: "a bash call that names the file does not",
		entries: [calls(["bash", { command: `wc -l ${bigPath}` }])],
		loaded: [],
	},
	{
		name: "lines a script returned inside JSON load it",
		entries: [shown(jsonLine({ text: first(big, 7) })), reply],
		loaded: ["big by lines"],
	},
	{
		name: "another session's log loads nothing",
		entries: [shown(`{"parentId":"a"}\n${joined(big)}`), reply],
		loaded: [],
	},
	{
		name: "a session that edited the guide's file does not count it",
		entries: [shown(joined(big)), calls(["edit", { path: bigPath, oldText: "a", newText: "b" }])],
		loaded: [],
	},
	{
		name: "a codemode script that writes the guide's file is an edit of it",
		entries: [
			shown(joined(big)),
			calls(["codemode", { code: `await tools.write({ path: "${bigPath}", content: "new" })` }]),
		],
		loaded: [],
	},
	{
		name: "a codemode script that writes the guide's file at a computed path is an edit of it",
		entries: [
			shown(joined(big)),
			calls(["codemode", { code: "await tools.write({ path: target, content })" }]),
			codemodeResult(["write", { path: bigPath, content: "new" }]),
		],
		loaded: [],
	},
	{ name: "a line another guide once held marks neither", entries: [shown(first(shared, 5)), reply], loaded: [] },
	{
		name: "the lines only it ever held still mark it",
		entries: [shown(after(shared, 5)), reply],
		loaded: ["shared by lines"],
	},
	{ name: "a guide gone from disk is left out", entries: [shown(joined(retired)), reply], loaded: [] },
];

test.each(cases)("$name", ({ entries, loaded }) => {
	expect(loadedIn(entries)).toEqual(loaded);
});

test("a session the model never answered has no facts", () => {
	const unanswered = shown(joined(big));

	expect(factsFor([unanswered])).toEqual(Option.none());
});

test("a session lists the principles, playbooks and skills its system prompt names, under its role", () => {
	const facts = Option.getOrThrow(factsFor([reply]));

	expect([facts.listed, facts.role, facts.scope]).toEqual([
		new Set(["skill:big", "playbook:shared", "principle:small"]),
		"leaf",
		"product",
	]);
});

test("delegate calls in codemode keep starts distinct from continuations", () => {
	const started: ToolUse = ["delegate", { message: "m" }];
	const continued: ToolUse = ["delegate", { continues: "delegate-1" }];

	const facts = Option.getOrThrow(
		factsFor([calls(["codemode", { code: "fan out" }]), codemodeResult(started, continued)]),
	);

	expect(Arr.map(facts.delegateCalls, ({ continues }) => continues)).toEqual([false, true]);
});

test("a session file's name, as pi writes it, gives the time the session started", () => {
	expect(startOf("--home-u-app--/2026-11-08T13-53-21-192Z_0f3c9a.jsonl")).toBe(Date.parse("2026-11-08T13:53:21.192Z"));
});

const patch = (sections: Readonly<Record<string, string>>) => ({
	type: "message",
	message: { role: "system", sections },
});

const aborted = {
	...reply,
	message: { ...reply.message, usage: { input: 0, cacheRead: 0, cacheWrite: 0 }, stopReason: "aborted" },
};

const offered = (entries: ReadonlyArray<Schema.Json>) => Option.getOrThrow(factsFor(entries)).listed;

test("prepared projections, unversioned sessions and output-only usage are unknown", () => {
	expect(offered([aborted])).toBe("unknown");
	expect(offered([patch({ preamble: "You're my engineering partner." }), reply])).toBe("unknown");
	expect(
		offered([{ ...reply, message: { ...reply.message, usage: { ...aborted.message.usage, output: 100 } } }]),
	).toBe("unknown");
});

test("null and empty sections in Pi's transcript clear previous offers", () => {
	const removeSkills = '{"type":"message","message":{"role":"system","sections":{"skills":null}}}';
	const text = Arr.join([jsonLine(header), jsonLine(prompt), removeSkills, jsonLine(reply)], "\n");
	const facts = Option.getOrThrow(factsOf({ library, text }));

	expect(facts.listed).toEqual(new Set(["playbook:shared", "principle:small"]));
	expect(offered([patch({ preamble: marker, skills: "" }), reply])).toEqual(new Set());
});

test("only delivered projection updates contribute to the union", () => {
	const second = patch({
		preamble: `## Playbooks\n- prototype: explore\n${marker}`,
		skills: "<available_skills>\n- extra: guide\n</available_skills>",
	});

	const third = patch({ skills: "<available_skills>\n- stale: nope\n</available_skills>" });

	expect(offered([reply, second, reply, third, aborted])).toEqual(
		new Set(["skill:big", "playbook:shared", "principle:small", "playbook:prototype", "skill:extra"]),
	);
	expect(offered([second, reply])).toEqual(new Set(["playbook:prototype", "skill:extra"]));
});

test("an ACP turn without a receipt keeps the Pi role but not the wrapper offer", () => {
	const acp = { ...reply, message: { ...reply.message, provider: "antigravity" } };
	const worker = patch({ preamble: `You are a worker. Your final reply goes to your parent.\n${marker}` });

	expect(Option.getOrThrow(factsFor([worker, acp]))).toMatchObject({ role: "worker", listed: "unknown" });
});

test("an ACP restart contributes only the launches with subsequent turns, alongside native deliveries", () => {
	const turn = (timestamp: string) => ({
		timestamp,
		...reply,
		message: { ...reply.message, provider: "antigravity" },
	});

	const launch = (launchId: string, startedAt: string): Receipt => ({
		launchId,
		startedAt,
		piSessionId: header.id,
		version: 1,
		role: "root",
		keys: [`skill:${launchId}`],
	});

	const entries = [
		header,
		prompt,
		turn("2026-11-10T09:01:00Z"),
		turn("2026-11-10T09:03:00Z"),
		patch({ preamble: marker }),
		reply,
	];

	const text = Arr.join(Arr.map(entries, jsonLine), "\n");

	const receipts = [
		launch("restart", "2026-11-10T09:02:00Z"),
		launch("unused", "2026-11-10T09:00:01Z"),
		launch("initial", "2026-11-10T09:00:02Z"),
	];

	const facts = Option.getOrThrow(factsOf({ library, text, receipts }));

	expect(facts.listed).toEqual(new Set(["skill:big", "skill:initial", "skill:restart"]));
});

test("a sibling branch cannot verify an abandoned projection", () => {
	const fork = { ...prompt, id: "fork", parentId: "root" };

	const stale = {
		...patch({ skills: "<available_skills>\n- stale: no\n</available_skills>" }),
		id: "stale",
		parentId: "fork",
	};

	expect(offered([fork, stale, { ...reply, id: "answer", parentId: "fork" }])).toEqual(
		new Set(["skill:big", "playbook:shared", "principle:small"]),
	);
});

const scopeIn = (cwd: string) => {
	const text = Arr.join(Arr.map([{ ...header, cwd }, prompt, reply], jsonLine), "\n");

	return Option.map(factsOf({ library, text }), ({ scope }) => scope);
};

test.each([
	{ cwd: "/tmp/trial-7", scope: "trial" },
	{ cwd: "/home/u/.pi/.worktrees/pi-harness/fix", scope: "harness" },
	{ cwd: "/home/u/.local/state/pi-agent/pi-harness/run-1", scope: "harness" },
	{ cwd: "/home/u/app", scope: "product" },
])("a session run in $cwd is $scope work", ({ cwd, scope }) => {
	expect(scopeIn(cwd)).toEqual(Option.some(scope));
});

test("a session's facts hold none of the text its messages carry", () => {
	const secret = "the private launch plan for next quarter";

	const delegated = calls(["delegate", { group: "audit", message: secret }], ["bash", { command: `echo ${secret}` }]);
	const read = shown(`${secret}\n${joined(big)}`);
	const facts = Option.getOrThrow(factsFor([read, delegated]));

	expect(Bun.inspect(facts, { depth: 10 })).not.toContain(secret);
});
