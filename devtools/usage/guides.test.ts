import { expect, test } from "bun:test";

import * as Arr from "effect/Array";

import { libraryOf } from "./guides.ts";

const file = (frontmatter: string, body: string) => `---\n${frontmatter}\n---\n\n${body}\n`;

test("a guide whose frontmatter turns off model invocation is hidden", () => {
	const { guides } = libraryOf({
		today: [
			{ kind: "skill", name: "menu-only", text: file("name: menu-only\ndisable-model-invocation: true", "body") },
			{ kind: "skill", name: "offered", text: file("name: offered\ndisable-model-invocation: false", "body") },
		],
		past: [],
	});

	expect(Arr.map(guides, ({ name, hidden }) => [name, hidden])).toEqual([
		["menu-only", true],
		["offered", false],
	]);
});

test("past versions mark only the matching kind, even when names coincide", () => {
	const older = "The wording this guide had as a skill, long enough to mark it.";

	const { guideByMarker } = libraryOf({
		today: [
			{ kind: "skill", name: "prototype", text: "Some wording the two guides share." },
			{ kind: "playbook", name: "prototype", text: "Some wording the two guides share." },
		],
		past: [{ kind: "skill", name: "prototype", text: file("name: prototype", older) }],
	});

	expect(guideByMarker.get(older)?.kind).toBe("skill");
	expect(guideByMarker.has("Some wording the two guides share.")).toBe(false);
});

test("a principle is not a hidden skill", () => {
	const { guides } = libraryOf({
		today: [{ kind: "principle", name: "check", text: file("disable-model-invocation: true", "body") }],
		past: [],
	});

	expect(guides[0]?.hidden).toBe(false);
});
