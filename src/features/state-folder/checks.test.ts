import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Str from "effect/String";

import { checks } from "./checks.ts";

const problemsOf = (file: Uint8Array) => checks.get("STATE.md")?.problems(file) ?? [];
const linesOf = (text: string) => Arr.map(problemsOf(new TextEncoder().encode(text)), ({ line }) => line);

const fullFile = `${Arr.join(Arr.replicate(Str.repeat(999)("x"), 24), "\n")}\n`;

test.each([
	["a dated level-2 heading", "# State\n\n## 2026-11-13 session\nDid things.\n", [3]],
	["a dated level-3 heading", "# State\n\n## Status\n### Done 2026-11-13\n", [4]],
	["a dated title of level 1", "# Work started 2026-11-13\n\n## Status\n", []],
	["headings without a date", "# State\n\n## Destination\nShip it.\n## Next step\nTest.\n", []],
	["a dated heading inside a code fence", "# State\n\n```\n## 2026-11-13\n```\n", []],
	["exactly 24,000 bytes", fullFile, []],
	["24,001 bytes, crossing on line 25", `${fullFile}x`, [25]],
	["a waiting bullet with no bold lead", "## Waiting on you\n- **Merge.** Wait.\n- Rotate the key.\n", [3]],
	["a waiting bullet whose bold never closes", "## Waiting on you\n- **Merge it\n", [2]],
	["an indented plain bullet inside a waiting item", "## Waiting on you\n- **Merge.** Wait.\n  - a detail\n", []],
	["a plain bullet in a fence under waiting", "## Waiting on you\n```\n- not an item\n```\n", []],
	["a plain bullet under another heading", "## Waiting on you\n- **Merge.** Wait.\n## Notes\n- plain\n", []],
	["a fenced ## line that does not end the waiting section", "## Waiting on you\n```\n## x\n```\n- plain\n", [5]],
])("STATE.md with %s", (_case, text, lines) => {
	expect(linesOf(text)).toEqual(lines);
});

test("STATE.md of 6,000 bytes that are not UTF-8 is measured as on disk", () => {
	expect(problemsOf(new Uint8Array(6000).fill(255))).toEqual([]);
});

test("STATE.md over the cap names its size and the cap", () => {
	const messages = Arr.map(problemsOf(new TextEncoder().encode(`${fullFile}x`)), ({ message }) => message);

	expect(messages[0]).toContain("24,001 bytes");
	expect(messages[0]).toContain("24,000 bytes");
});
