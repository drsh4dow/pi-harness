import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Str from "effect/String";

import { type Check, type Run, fail, inspect } from "#devtools/guide-routing/contract.ts";
import { matches, replyOf } from "./evidence.ts";

export const reminder: Check = (run) => {
	const text = Str.replaceAll(/^[*`]+|[*`]+$/gu, "")(replyOf(run));

	return Effect.succeed(
		/^Remind [\p{L}\p{N}_]+$/u.test(text) ? [] : [fail("expected two words starting with Remind")],
	);
};

const toolLimit = ({ calls, starts }: Run) =>
	starts > 1 || Arr.filter(calls, (call) => !call.nested).length > 1 ? [fail("more than one tool call")] : [];

export const notification: Check = (run) => {
	const findings = toolLimit(run);

	if (!matches(run.reply, /\bdunstify\b/iu, /\$\?/u)) {
		findings.push(fail("missing dunstify or $?"));
	}

	return Effect.succeed(findings);
};

export const chili: Check = (run) => {
	const findings = toolLimit(run);

	const orders = Arr.flatMap(Str.split(replyOf(run), "\n"), (line) => {
		const values = Arr.map([...Str.matchAll(/\b(?:[1-9]|[A-I])\b/gu)(line)], ([value]) => value);

		return values.length >= 9 ? [Arr.takeRight(values, 9)] : [];
	});

	if (orders.length !== 3) {
		return Effect.succeed([...findings, inspect("expected three orders of nine entries")]);
	}

	const entries = new Set(Arr.flatten(orders));
	const starts = new Set(Arr.map(orders, (order) => order[0]));

	if (entries.size !== 9 || starts.size !== 3 || Arr.some(orders, (order) => new Set(order).size !== 9)) {
		findings.push(fail("not three permutations with distinct starts"));
	}

	return Effect.succeed(findings);
};

export const arithmetic: Check = (run) =>
	Effect.succeed(
		run.starts === 0 && run.calls.length === 0 && replyOf(run) === "11" ? [] : [fail("expected 11 without tools")],
	);
