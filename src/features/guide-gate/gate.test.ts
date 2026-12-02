import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Str from "effect/String";

import { firedBy, guideEvents } from "./events.ts";
import { heldBack, reasonOf } from "./gate.ts";
import { listedIn } from "./listed.ts";

const commit = firedBy({ tool: "bash", argsJson: '{"command":"git commit -m x"}', path: undefined });
const ticket = firedBy({ tool: "bash", argsJson: '{"command":"gh issue create -t x"}', path: undefined });

const moment = {
	fired: commit,
	listed: new Set(["writing-good-commits", "code-simplification"]),
	inContext: new Set<string>(),
	blocked: new Set<string>(),
};

test("a commit with neither guide in context is held back for both", () => {
	const held = heldBack(moment);

	expect(held.pipe(Option.map(({ guides }) => guides))).toEqual(
		Option.some(["writing-good-commits", "code-simplification"]),
	);
});

test("a guide already in context is not named again", () => {
	const held = heldBack({ ...moment, inContext: new Set(["writing-good-commits"]) });

	expect(held.pipe(Option.map(({ guides }) => guides))).toEqual(Option.some(["code-simplification"]));
});

test("a guide the prompt does not list is never named", () => {
	const held = heldBack({ ...moment, listed: new Set(["writing-good-commits"]) });

	expect(held.pipe(Option.map(({ guides }) => guides))).toEqual(Option.some(["writing-good-commits"]));
});

test("nothing is held back when every listed guide is in context, none is listed, or the event already blocked", () => {
	expect([
		heldBack({ ...moment, inContext: moment.listed }),
		heldBack({ ...moment, listed: new Set() }),
		heldBack({ ...moment, blocked: new Set(["git commit"]) }),
	]).toEqual([Option.none(), Option.none(), Option.none()]);
});

test("an event without the block flag is never held back", () => {
	expect(heldBack({ ...moment, fired: ticket, listed: new Set(["writing-good-tickets"]) })).toEqual(Option.none());
});

test("the blocking rows are the five events the triggers contract names", () => {
	expect(
		Arr.map(
			Arr.filter(guideEvents, ({ blocks }) => blocks),
			({ name, guides }) => [name, guides],
		),
	).toEqual([
		["git commit", ["writing-good-commits", "code-simplification"]],
		["create a PR", ["opening-a-pr", "writing-good-prs", "no-comments"]],
		["edit .ts", ["typescript-best-practices", "type-system-discipline"]],
		["edit a test", ["test-behavior-not-implementation"]],
		["group of 3+ leaves", ["swarm"]],
	]);
});

test("the reason names each guide with its path and says to run the call again", () => {
	const reason = reasonOf({
		held: Option.getOrThrow(heldBack(moment)),
		pathOf: (name) => Option.some(`/guides/${name}.md`),
	});

	expect([
		Str.includes("writing-good-commits (/guides/writing-good-commits.md)")(reason),
		Str.includes("code-simplification (/guides/code-simplification.md)")(reason),
		Str.includes("run the same call again")(reason),
	]).toEqual([true, true, true]);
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
		"feature",
		"prove-it-works",
		"swarm",
		"verify-x",
		"web-docs",
	]);
});
