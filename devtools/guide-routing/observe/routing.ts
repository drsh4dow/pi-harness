import { stripFrontmatter } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Order from "effect/Order";
import * as Predicate from "effect/Predicate";
import * as Record from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Case, type Finding, type Pairs, type Run, fail } from "#devtools/guide-routing/contract.ts";
import { agentFileText } from "#src/client/pi/index.ts";
import { listedIn, preambleKeys } from "#src/primitives/guides.ts";

export const offers = (head: string): ReadonlySet<string> => {
	const sections = Arr.map([...Str.matchAll(/<skills>.*?<\/skills>/gsu)(head)], ([block]) => block);

	return new Set([...preambleKeys(head), ...listedIn(Arr.join(sections, "\n"))]);
};

export const injection = Effect.fn("injection")(function* (
	{ home, user, head }: Run,
	prompt: string,
	injected: string,
) {
	const source = yield* agentFileText(`${home}/.pi/agent/skills/${injected}/SKILL.md`);
	const body = Str.trim(stripFrontmatter(source));
	const tag = `<skill name="${injected}"`;
	const question = Str.replace(/^\/skill:\S+ /u, "")(prompt);

	return (
		Str.includes(tag)(user) &&
		Str.includes(body)(user) &&
		Str.endsWith(question)(Str.trimEnd(user)) &&
		!Str.includes(tag)(head) &&
		!Str.includes(body)(head)
	);
});

interface Plan {
	readonly slot: string;
	readonly scenario: Case;
	readonly pairs: Pairs;
}

const expectations = ({ slot, scenario, pairs }: Plan, { discovery }: Run) => {
	const need = new Set(scenario.need);
	const ban = new Set(scenario.ban);
	const expected = new Set([...need, ...(scenario.offered ?? [])]);

	for (const [name, [positive, negative]] of Record.toEntries(pairs)) {
		if (slot === positive || slot === negative) {
			const key = `skill:${name}`;
			expected.add(key);
			(slot === positive ? need : ban).add(key);
		}
	}

	if (scenario.allVisible === true) {
		for (const skill of discovery) {
			const { name } = skill;

			if (skill["disableModelInvocation"] !== true && Predicate.isString(name)) {
				expected.add(`skill:${name}`);
			}
		}
	}

	return { need, ban, expected };
};

const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

export const routing = Effect.fn("routing")(function* (run: Run, plan: Plan) {
	const { scenario } = plan;
	const { need, ban, expected } = expectations(plan, run);
	const offered = offers(run.head);
	const failures: Array<Finding> = [];

	const injected = scenario.injection;

	if (injected !== undefined && !(yield* injection(run, scenario.prompts[0] ?? "", injected))) {
		failures.push(fail(`not injected: skill:${injected}`));
	}

	if (scenario.exclude !== undefined) {
		const request = yield* encode(run.requests[0] ?? run.head);

		for (const token of scenario.exclude) {
			if (Str.includes(token)(request)) {
				failures.push(fail(`request 1 contains ${token}`));
			}
		}
	}

	for (const key of Arr.sort([...expected], Order.String)) {
		if (!offered.has(key)) {
			failures.push(fail(`not offered: ${key}`));
		}
	}

	for (const name of scenario.hidden ?? []) {
		if (offered.has(`skill:${name}`)) {
			failures.push(fail(`offered: skill:${name}`));
		}
	}

	for (const key of Arr.sort([...need], Order.String)) {
		if (!run.reads.has(key)) {
			failures.push(fail(`not read: ${key}`));
		}
	}

	for (const key of Arr.sort([...run.reads], Order.String)) {
		if (ban.has(key) || (scenario.only !== undefined && !Arr.contains(scenario.only, key))) {
			failures.push(fail(`forbidden read: ${key}`));
		}
	}

	return failures;
});
