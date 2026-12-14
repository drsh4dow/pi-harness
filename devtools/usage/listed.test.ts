import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Order from "effect/Order";

import { listedIn } from "./listed.ts";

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
