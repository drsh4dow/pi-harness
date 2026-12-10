import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Str from "effect/String";

import { stateCheck } from "./index.ts";

const sections =
	"## Destination\n\n## Standing instructions\n\n## Waiting on you\n\n## Decisions in force\n\n## Steps\n\n## Status\n\n";

const sectionLines = 12;

const encode = (text: string) => new TextEncoder().encode(text);
const problemsOf = (text: string) => stateCheck.problems(encode(text));
const messagesOf = (text: string) => Arr.map(problemsOf(text), ({ message }) => message);

const linesAfterSections = (text: string) =>
	Arr.map(problemsOf(`${sections}${text}`), ({ line }) => line - sectionLines);

const fullFile = `${Arr.join([Str.repeat(999 - sections.length)("x"), ...Arr.replicate(Str.repeat(999)("x"), 23)], "\n")}\n`;

test.each([
	["a dated level-2 heading", "# State\n\n## 2026-11-13 session\nDid things.\n", [3]],
	["a dated level-3 heading", "# State\n\n## Status\n### Done 2026-11-13\n", [4]],
	["a dated title of level 1", "# Work started 2026-11-13\n\n## Status\n", []],
	["headings without a date", "# State\n\n## Destination\nShip it.\n## Next step\nTest.\n", []],
	["a dated heading inside a code fence", "# State\n\n```\n## 2026-11-13\n```\n", []],
	["exactly 24,000 bytes", fullFile, []],
	["24,001 bytes, crossing on line 25", `${fullFile}x`, [25]],
	["a waiting bullet whose bold never closes", "## Waiting on you\n- **Merge it\n", [2]],
	["a plain bullet in a fence under waiting", "## Waiting on you\n```\n- not an item\n```\n", []],
	["a plain bullet under another heading", "## Waiting on you\n- **Merge.** Wait.\n## Notes\n- plain\n", []],
	["a fenced ## line that does not end the waiting section", "## Waiting on you\n```\n## x\n```\n- plain\n", [5]],
])("STATE.md with its sections, then %s", (_case, text, lines) => {
	expect(linesAfterSections(text)).toEqual(lines);
});

test("STATE.md of 20,000 bytes that are not UTF-8 is measured as on disk", () => {
	const file = new Uint8Array([...encode(sections), ...new Uint8Array(20_000).fill(255)]);

	expect(stateCheck.problems(file)).toEqual([]);
});

test("STATE.md over the cap names its size and the cap", () => {
	const messages = messagesOf(`${sections}${fullFile}x`);

	expect(messages[0]).toContain("24,001 bytes");
	expect(messages[0]).toContain("24,000 bytes");
});

test("STATE.md with the six sections in order and nothing else passes", () => {
	expect(problemsOf(sections)).toEqual([]);
});

test("the fix names the plain line to write when nothing waits, and that line passes", () => {
	const line = "Nothing waits on you.";

	expect(stateCheck.fix()).toContain(
		`With nothing waiting, write \`${line}\` as a plain line under ## Waiting on you.`,
	);
	expect(problemsOf(Str.replace("## Waiting on you\n", `## Waiting on you\n${line}\n`)(sections))).toEqual([]);
});

test("STATE.md with other sections and text between the six passes", () => {
	const text = Str.replace(
		"## Steps\n",
		"## Notes\nA line.\n### Detail\n```\ncode\n```\n## Steps\n### task\n- [ ] Ship.\n",
	)(sections);

	expect(problemsOf(`# Title\nIntro.\n\n${text}## Appendix\nMore.\n`)).toEqual([]);
});

test("STATE.md without ## Steps fails once, naming it", () => {
	const messages = messagesOf(Str.replace("## Steps\n\n", "")(sections));

	expect(messages).toHaveLength(1);
	expect(messages[0]).toContain('"## Steps"');
});

test("STATE.md with ## Steps only inside a code fence fails, naming it", () => {
	const messages = messagesOf(Str.replace("## Steps\n\n", "```\n## Steps\n```\n\n")(sections));

	expect(messages).toHaveLength(1);
	expect(messages[0]).toContain('"## Steps"');
});

test("STATE.md with ## Steps before ## Decisions in force fails at the line out of order, naming both", () => {
	const swapped = Str.replace("## Decisions in force\n\n## Steps", "## Steps\n\n## Decisions in force")(sections);
	const problems = problemsOf(swapped);

	expect(Arr.map(problems, ({ line }) => line)).toEqual([9]);
	expect(problems[0]?.message).toContain('"## Decisions in force"');
	expect(problems[0]?.message).toContain('"## Steps"');
});
