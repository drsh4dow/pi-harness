import { expect, test } from "bun:test";

import { SessionManager } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Function from "effect/Function";
import * as Str from "effect/String";

import { assistantReply, readResult } from "#devtools/testing/index.ts";
import { type Seen, inContext, indexOf, loadedFrom } from "./context.ts";

const body = (name: string) =>
	Arr.makeBy(10, (line) => `Line ${String(line)} of the ${name} guide, long enough to mark it.`);

const file = (name: string, lines: ReadonlyArray<string>) =>
	`---\nname: ${name}\n---\n\n# ${name}\n\n${Arr.join(lines, "\n")}\n`;

const skill = (name: string) => ({
	kind: "skill" as const,
	name,
	path: `/skills/${name}/SKILL.md`,
	text: file(name, body(name)),
});

const tdd = skill("tdd");
const lever = skill("build-the-lever");

const index = () => indexOf([tdd, lever]);

const ask = (session: SessionManager, text: string) =>
	session.appendMessage({ role: "user", content: text, timestamp: 0 });

const toolResult = (session: SessionManager, text: string) => session.appendMessage(readResult(text));

const loaded = (session: SessionManager) =>
	Arr.map(inContext({ index: index(), entries: session.buildSessionProjection().entries }), ({ name, state, by }) => ({
		name,
		state,
		by,
	}));

test("a guide read whole is in context, loaded by the agent", () => {
	const session = SessionManager.inMemory();
	ask(session, "fix the bug");
	toolResult(session, tdd.text);

	expect(loaded(session)).toEqual([{ name: "tdd", state: "full", by: "agent" }]);
});

test("three distinct markers count as partial and nine out of ten as full", () => {
	const session = SessionManager.inMemory();
	const lines = body(lever.name);
	toolResult(session, Arr.join(Arr.take(lines, 3), "\n"));

	expect(loaded(session)).toEqual([{ name: "build-the-lever", state: "partial", by: "agent" }]);

	toolResult(session, Arr.join(Arr.take(lines, 8), "\n"));

	expect(loaded(session)).toEqual([{ name: "build-the-lever", state: "partial", by: "agent" }]);

	toolResult(session, lines[8] ?? "");

	expect(loaded(session)).toEqual([{ name: "build-the-lever", state: "full", by: "agent" }]);
});

test("a line or two quoted from a guide does not load it", () => {
	const session = SessionManager.inMemory();
	const quoted = Arr.take(body("tdd"), 2);
	toolResult(session, Arr.join(quoted, "\n"));

	expect(loaded(session)).toEqual([]);
});

test("a /skill: expansion is loaded by the person", () => {
	const session = SessionManager.inMemory();
	ask(session, `<skill name="tdd" location="${tdd.path}">\n${tdd.text}\n</skill>\n\nadd a test`);

	expect(loaded(session)).toEqual([{ name: "tdd", state: "full", by: "person" }]);
});

test("lines two guides share mark neither", () => {
	const shared = body("shared");
	const one = { ...tdd, text: file("tdd", shared) };
	const two = { ...lever, text: file("build-the-lever", shared) };
	const session = SessionManager.inMemory();
	toolResult(session, one.text);

	const sharing = indexOf([one, two]);

	expect(inContext({ index: sharing, entries: session.buildSessionProjection().entries })).toEqual([]);
});

test("guides keep the order they entered the context", () => {
	const session = SessionManager.inMemory();
	toolResult(session, lever.text);
	toolResult(session, tdd.text);

	expect(Arr.map(loaded(session), ({ name }) => name)).toEqual(["build-the-lever", "tdd"]);
});

test("going back in the tree to before a read drops the guide", () => {
	const session = SessionManager.inMemory();
	const before = ask(session, "first");
	toolResult(session, tdd.text);
	session.branch(before);

	expect(loaded(session)).toEqual([]);
});

test("a compaction drops the guides it summarized and keeps the ones after its cut", () => {
	const session = SessionManager.inMemory();
	toolResult(session, tdd.text);
	const kept = ask(session, "next");
	toolResult(session, lever.text);
	session.appendCompaction("Read the tdd skill.", kept, 1000);

	expect(Arr.map(loaded(session), ({ name }) => name)).toEqual(["build-the-lever"]);
});

test("a guide in a ! command's output is loaded by the person", () => {
	const session = SessionManager.inMemory();
	session.appendMessage({
		role: "bashExecution",
		command: `cat ${tdd.path}`,
		output: tdd.text,
		exitCode: 0,
		cancelled: false,
		truncated: false,
		timestamp: 0,
	});

	expect(loaded(session)).toEqual([{ name: "tdd", state: "full", by: "person" }]);
});

test("a failed tool does not load a guide even if the error includes its body", () => {
	const session = SessionManager.inMemory();
	session.appendMessage({ ...readResult(tdd.text), isError: true });

	expect(loaded(session)).toEqual([]);
});

test("system and assistant echoes do not load guides", () => {
	const session = SessionManager.inMemory();
	session.appendMessage({ role: "system", content: lever.text, timestamp: 0 });
	session.appendMessage(assistantReply({ text: tdd.text }));

	expect(loaded(session)).toEqual([]);
});

test("a nested codemode read with quotes and tabs in its JSON still loads", () => {
	const lines = Arr.makeBy(10, (line) => `Line ${String(line)} says "run it"\tand is long enough to mark it.`);

	const quoted = {
		kind: "skill" as const,
		name: "quoted",
		path: "/skills/quoted/SKILL.md",
		text: file("quoted", lines),
	};

	const escaped = Function.pipe(
		quoted.text,
		Str.replaceAll('"', String.raw`\"`),
		Str.replaceAll("\t", String.raw`\t`),
		Str.replaceAll("\n", String.raw`\n`),
	);

	const session = SessionManager.inMemory();
	session.appendMessage({ ...readResult(`{"path":"${quoted.path}","content":"${escaped}"}`), toolName: "codemode" });
	const alone = indexOf([quoted]);

	expect(inContext({ index: alone, entries: session.buildSessionProjection().entries })).toEqual([
		{ kind: "skill", name: "quoted", path: quoted.path, state: "full", by: "agent" },
	]);
});

test("one index sees a context edit that replaces a read", () => {
	const shared = index();
	const session = SessionManager.inMemory();
	const read = toolResult(session, tdd.text);

	const names = () =>
		Arr.map(inContext({ index: shared, entries: session.buildSessionProjection().entries }), ({ name }) => name);

	const before = names();
	session.appendContextEdit(read, { content: [{ type: "text", text: "The read was cut." }] });

	expect({ before, after: names() }).toEqual({ before: ["tdd"], after: [] });
});

const loadedFromTexts = (seen: ReadonlyArray<Seen>) =>
	Arr.map(loadedFrom({ index: index(), seen }), ({ name, state, by }) => ({ name, state, by }));

test("texts seen outside a pi session load guides by the same rules: whole, partial, quoted, and by whom", () => {
	const lines = body(lever.name);
	const firstLines = Arr.join(Arr.take(lines, 4), "\n");
	const restLines = Arr.join(Arr.drop(lines, 4), "\n");
	const quoted = Arr.join(Arr.take(lines, 2), "\n");

	const seen: ReadonlyArray<Seen> = [
		{ text: `<skill name="tdd">\n${tdd.text}\n</skill>`, by: "person" },
		{ text: firstLines, by: "agent" },
		{ text: restLines, by: "person" },
	];

	expect(loadedFromTexts(seen)).toEqual([
		{ name: "tdd", state: "full", by: "person" },
		{ name: "build-the-lever", state: "full", by: "agent" },
	]);

	expect(loadedFromTexts([{ text: quoted, by: "agent" }])).toEqual([]);
});
