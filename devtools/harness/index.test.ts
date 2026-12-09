import { expect, test } from "bun:test";

import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";

import { UsageError, exitCode, harnessEntries, stopped } from "./index.ts";

const gitignore = `/agent/*
!/agent/extensions/
!/agent/SYSTEM.md
!/agent/skills/web/
agent/sessions
!/docs/
# !/agent/old/
`;

test("harnessEntries lists each agent entry a .gitignore line un-ignores, folders and files alike, and nothing else", () => {
	expect(harnessEntries(gitignore)).toEqual(["extensions", "SYSTEM.md"]);
});

const codesOf = (failure: number, exit: Exit.Exit<unknown, unknown>) => {
	const codes: Array<number> = [];

	exitCode(failure)(exit, (code) => {
		codes.push(code);
	});

	return codes;
};

test("exitCode exits with the number a program returns, 130 on an interrupt, and the failure code otherwise", () => {
	expect(codesOf(2, Exit.succeed(0))).toEqual([0]);
	expect(codesOf(2, Exit.succeed(3))).toEqual([3]);
	expect(codesOf(2, Exit.void)).toEqual([2]);
	expect(codesOf(1, Exit.void)).toEqual([1]);
	expect(codesOf(2, Exit.fail("boom"))).toEqual([2]);
	expect(codesOf(1, Exit.fail("boom"))).toEqual([1]);
	expect(codesOf(1, Exit.die("boom"))).toEqual([1]);
	expect(codesOf(2, Exit.interrupt())).toEqual([130]);
});

test("stopped prints the message to stderr and returns 2", () => {
	const printed: Array<{ readonly stream: string; readonly args: ReadonlyArray<unknown> }> = [];

	const recorded =
		(stream: string) =>
		(...args: ReadonlyArray<unknown>) => {
			printed.push({ stream, args });
		};

	const recording = { ...console, log: recorded("stdout"), error: recorded("stderr") };
	const error = UsageError.make({ message: "usage: bun run tool" });

	return Effect.runPromise(
		Effect.gen(function* () {
			const code = yield* stopped(error);

			expect(code).toBe(2);
			expect(printed).toEqual([{ stream: "stderr", args: ["usage: bun run tool"] }]);
		}).pipe(Effect.provideService(Console.Console, recording)),
	);
});
