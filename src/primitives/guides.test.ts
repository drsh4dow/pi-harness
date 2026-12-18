import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Order from "effect/Order";

import { listedIn, preambleKeys } from "./guides.ts";

test("markdown sections stop before other headings and skill lists", () => {
	const prompt = Arr.join(
		[
			"## Principles",
			"**Core**",
			"- **Test Behavior, Not Implementation.** Check",
			"- **Sequence Work into Verifiable Units** (`sequence-verifiable-units.md`).",
			"## More",
			"- skip: not listed",
			"## Playbooks",
			"- prototype: explore",
			"<skills>",
			"<available_skills>",
			"- example: example",
			"</available_skills>",
			"</skills>",
		],
		"\n",
	);

	expect(Arr.sort([...listedIn(prompt)], Order.String)).toEqual([
		"playbook:prototype",
		"principle:sequence-verifiable-units",
		"principle:test-behavior-not-implementation",
		"skill:example",
	]);
});

test("guide names keep digits and hyphens, drop punctuation and collapse spaces", () => {
	const prompt = Arr.join(
		[
			"## Principles",
			"- **Use HTTP 2.** Check.",
			"- **Alpha  Beta.** Check.",
			"- **Rule_1.** Check.",
			"### Examples",
			"- **Ignored.** Not a trigger.",
			"## Playbooks",
			"- v2-check:Run.",
			"### Examples",
			"- ignored: not a trigger",
			"<available_skills>",
			"- v2-check (/example/SKILL.md): Run.",
			"<skill><name>legacy</name></skill>",
			"</available_skills>",
		],
		"\n",
	);

	const keys = ["principle:use-http-2", "principle:alpha-beta", "principle:rule1", "playbook:v2-check"];

	expect(preambleKeys(prompt)).toEqual(keys);
	expect(listedIn(prompt)).toEqual(new Set([...keys, "skill:v2-check", "skill:legacy"]));
});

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
		"playbook:feature",
		"principle:prove-it-works",
		"skill:swarm",
		"skill:verify-x",
		"skill:web-docs",
	]);
});
