import * as Arr from "effect/Array";
import * as Predicate from "effect/Predicate";
import * as Str from "effect/String";

import type { Call, Run } from "#devtools/guide-routing/contract.ts";

export const matches = (text: string, ...patterns: ReadonlyArray<RegExp>) =>
	Arr.every(patterns, (pattern) => pattern.test(text));

export const shell = (call: Call) => {
	const { command } = call.args;

	return call.name === "bash" && Predicate.isString(command) ? command : "";
};

export const commands = ({ calls }: Run) => Arr.join(Arr.map(calls, shell), "\n");

export const replyOf = ({ reply }: Run) => Str.trim(reply);
