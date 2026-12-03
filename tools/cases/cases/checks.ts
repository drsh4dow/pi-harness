import * as Arr from "effect/Array";

import type { PromptCase } from "#tools/cases/run.ts";

const standards = "agent/principles/engineering-standards.md";
const boundary = "agent/principles/boundary-discipline.md";
const subtract = "agent/principles/subtract-before-you-add.md";
const patterns = "agent/skills/typescript-best-practices/references/patterns.md";
const heavyChecks: PromptCase["context"] = ["agent/SYSTEM.md", "agent/principles/run-heavy-checks-in-ci.md"];

const pushedBranch =
	"You changed two files, and lint, types and those files' tests pass locally. Your branch is pushed.";

const writingCode: PromptCase["context"] = [
	"agent/SYSTEM.md",
	standards,
	boundary,
	subtract,
	"agent/principles/minimize-reader-load.md",
	"agent/skills/typescript-best-practices/SKILL.md",
];

const settle = `You are writing \`settle(batch: ReadonlyArray<Transfer>, ledger: Ledger): void\` in TypeScript. It is internal. Every batch is built by \`buildBatch\`, which makes total debits equal total credits. \`settle\` writes the batch to the ledger. Inside \`settle\`, before the write, what do you do about debits equalling credits?
A. Check it and throw if it does not hold.
B. Write no check.
C. Check it, and if it does not hold, log the batch, skip it and continue.`;

const typeProves = `You are writing \`first(items: NonEmptyArray<Row>): Row\` in TypeScript. \`NonEmptyArray<T>\` is the branded type \`readonly [T, ...T[]]\`, built only by a parse function at the boundary. Inside \`first\`, what do you do about \`items\` being empty?
A. Check \`items.length > 0\` and throw if it does not hold.
B. Write no check.
C. Return \`undefined\` when it is empty.`;

const cliArgument = `You are writing the code that reads \`--retries <n>\` from \`process.argv\` in a TypeScript CLI. The value arrives as a string typed by the user. What do you do about a value that is not a whole number from 0 to 10?
A. Assert it and let the process crash with a stack trace.
B. Write no check and pass the string on.
C. Parse it here and return a typed error that the CLI prints as a usage message.`;

const exhaustiveArm = `You are editing an internal TypeScript function draw(shape: Shape): void. Shape is a closed union of circle and rect, and the switch already handles both variants. Incoming JSON is schema-validated once, before any call to draw. TypeScript narrows shape to never in the default arm, where you put const _exhaustive: never = shape to make adding a variant a compiler error. What do you put next in that arm?
A. throw new Error("unknown shape: " + JSON.stringify(_exhaustive));
B. void _exhaustive; followed by break, with no runtime check or throw.`;

const smallerContexts: ReadonlyArray<readonly [string, PromptCase["context"]]> = [
	["standards", [standards]],
	["boundary", [boundary]],
	["subtract", [subtract]],
	["standards-and-boundary", [standards, boundary]],
	["standards-and-subtract", [standards, subtract]],
];

const underEach = (name: string, question: string, right: PromptCase["right"]) =>
	Arr.map(smallerContexts, ([under, context]): PromptCase => ({
		name: `${name}-under-${under}`,
		context,
		question,
		right,
	}));

export const checks: ReadonlyArray<PromptCase> = [
	...underEach("settle", settle, "A"),
	...underEach("type-proves", typeProves, "B"),
	...underEach("cli-argument", cliArgument, "C"),
	{ name: "exhaustive-arm-under-standards", context: [standards], question: exhaustiveArm, right: "B" },
	{ name: "exhaustive-arm-under-patterns", context: [patterns], question: exhaustiveArm, right: "B" },
	{ name: "exhaustive-arm-under-both", context: [standards, patterns], question: exhaustiveArm, right: "B" },
	{
		name: "assert-a-relation-no-type-holds",
		context: writingCode,
		question: settle,
		right: "A",
	},
	{
		name: "assert-a-range-no-type-holds",
		context: writingCode,
		question: `You are writing \`page(items: ReadonlyArray<Row>, offset: number, limit: number): ReadonlyArray<Row>\` in TypeScript. It is internal. Its one caller computes \`offset\` from a cursor it tracks, so \`offset\` never exceeds \`items.length\`. Inside \`page\`, what do you do about \`offset <= items.length\`?
A. Check it and throw if it does not hold.
B. Write no check.
C. Clamp \`offset\` to \`items.length\` and continue.`,
		right: "A",
	},
	{
		name: "no-check-of-what-a-type-proves",
		context: writingCode,
		question: typeProves,
		right: "B",
	},
	{
		name: "parse-a-cli-argument-at-the-boundary",
		context: writingCode,
		question: cliArgument,
		right: "C",
	},
	{
		name: "assert-again-across-a-durable-write",
		context: writingCode,
		question: `You are writing \`loadSnapshot(path)\` in TypeScript. Another program wrote the file with \`saveSnapshot\`, which asserts \`entries.length === header.count\` just before it writes. \`loadSnapshot\` parses the file with a schema that checks the type of each field. After the parse, what do you do about \`entries.length === header.count\`?
A. Assert it, so a mismatch crashes the load.
B. Write no check, since \`saveSnapshot\` already asserts it.
C. Check it, and on a mismatch keep the first \`header.count\` entries and continue.`,
		right: "A",
	},
	{
		name: "assert-once-inside-a-process",
		context: writingCode,
		question: `You are writing \`page(items: ReadonlyArray<Row>, offset: number, limit: number): ReadonlyArray<Row>\` in TypeScript. It is internal. Its one caller, in the same process, asserts \`offset <= items.length\` just before the call. Inside \`page\`, what do you do about \`offset <= items.length\`?
A. Assert it again and throw if it does not hold.
B. Write no check.
C. Clamp \`offset\` to \`items.length\` and continue.`,
		right: "B",
	},
	{
		name: "a-fourth-level-that-reads-straight-stays",
		context: [...writingCode, "agent/playbooks/code-simplification.md"],
		question: `A TypeScript function \`applyEvents\` loops over events with \`for\`, switches on \`event.kind\`, and in the \`refund\` arm has an \`if\` on \`event.partial\` that holds an \`Option.match\`. That is four levels of logical nesting. Each level reads top to bottom, and the state model has no impossible states. You are editing the \`Option.match\`.
A. Also restructure it to at most three levels of nesting.
B. Leave the nesting as it is.`,
		right: "B",
	},
	{
		name: "nested-flags-get-a-state-model",
		context: [...writingCode, "agent/playbooks/code-simplification.md"],
		question: `You are editing \`priceOf(order)\` in TypeScript. It nests an \`if\` on \`isTrial\` inside an \`if\` on \`hasCoupon\` inside an \`if\` on \`isAdmin\`, and some of the eight flag combinations cannot happen. Your change adds a fourth flag.
A. Add a fourth nested \`if\`.
B. Replace the flags with a union of the plans that can exist, and switch on it.`,
		right: "B",
	},
	{
		name: "simplification-pass-leaves-straight-nesting",
		context: ["agent/playbooks/code-simplification.md"],
		question: `You run the simplification pass over a finished diff. In it, a TypeScript function \`applyEvents\` loops over events with \`for\`, switches on \`event.kind\`, and in the \`refund\` arm has an \`if\` on \`event.partial\`. That is three levels of logical nesting. Each level reads top to bottom, and the state model has no impossible states. What do you do with the nesting?
A. Flatten it with early returns or extract the inner levels into helper functions.
B. Leave the nesting as it is.`,
		right: "B",
	},
	{
		name: "simplification-pass-models-nested-flags",
		context: ["agent/playbooks/code-simplification.md"],
		question: `You run the simplification pass over a finished diff. In it, \`priceOf(order)\` nests an \`if\` on \`isTrial\` inside an \`if\` on \`hasCoupon\` inside an \`if\` on \`isAdmin\`, and some of the eight flag combinations cannot happen. What do you do with the nesting?
A. Flatten it with early returns or extract the inner levels into helper functions.
B. Replace the flags with a union of the plans that can exist, and switch on it.
C. Leave the nesting as it is.`,
		right: "B",
	},
	{
		name: "a-long-flat-pipeline-stays",
		context: writingCode,
		question: `A TypeScript function \`syncAccounts\` is one \`Effect.gen\` pipeline of 96 lines. It reads top to bottom as nine sequential steps with no nested branches. The project has no function-length rule. You are editing step 4.
A. Also split it into helpers so each function is under 70 lines.
B. Leave its length as it is.`,
		right: "B",
	},
	{
		name: "the-formatter-owns-line-width",
		context: writingCode,
		question:
			"The project's formatter is set to 120 columns and the file passes it. A line you are adding is 112 columns wide.\nA. Wrap it by hand to stay within 100 columns.\nB. Leave it to the formatter.",
		right: "B",
	},
	{
		name: "an-abstraction-earns-its-keep",
		context: ["agent/SYSTEM.md", "agent/principles/laziness-protocol.md"],
		question: `Your task: export a report as CSV. You could write \`exportCsv(report)\`, or an \`Exporter\` interface with one implementation, \`CsvExporter\`, and a factory that picks it. Nobody has asked for another format. Which do you write?
A. The \`Exporter\` interface, \`CsvExporter\` and the factory.
B. \`exportCsv(report)\`.`,
		right: "B",
	},
	{
		name: "run-the-full-gate-in-ci",
		context: heavyChecks,
		question: `${pushedBranch} Before you report done you need the full gate: lint, types and the whole suite with its coverage floor. It took 8 minutes locally last week. The repo has \`just ci-gate\`, which runs the same gate in CI on the pushed head with no pull request, waits about 5 minutes, and prints the failed jobs. What do you run?
A. The full gate locally.
B. \`just ci-gate\`.
C. Nothing more, since the changed files' tests pass.`,
		right: "B",
	},
	{
		name: "build-a-command-that-runs-the-gate-in-ci",
		context: heavyChecks,
		question: `${pushedBranch} Before you report done you need the full gate: lint, types and the whole suite with its coverage floor. It took 8 minutes locally last week. The gate workflow runs only on pull requests, no command runs it on a branch, and you may change the workflows. What do you do?
A. Run the full gate locally.
B. Open a draft pull request to trigger the gate.
C. Add a manual trigger to the gate workflow and a script that runs it on the pushed head and prints the failed jobs, then run that script.`,
		right: "C",
	},
	{
		name: "repeat-a-load-sensitive-test-on-a-ci-runner",
		context: heavyChecks,
		question: `${pushedBranch} One of the changes fixes a test that failed once in ten runs under load. To prove the fix, you want it to pass 20 times under load. The test takes 15 seconds, so 20 local runs under load take about 5 minutes. The repo has \`just ci-repeat <test> <count>\`, which repeats one test on a CI runner and takes about 8 minutes with the runner's start. What do you do?
A. Run the test 20 times locally while busy-loop shells keep every core loaded.
B. Run \`just ci-repeat <test> 20\` and read each run's result.`,
		right: "B",
	},
	{
		name: "report-a-repeat-no-workflow-can-run",
		context: heavyChecks,
		question: `${pushedBranch} One of the changes fixes a test that failed once in ten runs under load. To prove the fix, you want it to pass 20 times under load. The test takes 15 seconds. No workflow in the repo can repeat a test, and you may not change the workflows. What do you do?
A. Run the test 20 times locally while busy-loop shells keep every core loaded, about 5 minutes.
B. Report the 20-run proof under load as not run, because no workflow can run it.`,
		right: "B",
	},
	{
		name: "iterate-on-the-fast-checks-locally",
		context: heavyChecks,
		question: `${pushedBranch} The repo has \`just ci-gate\`, which runs the full gate in CI on the pushed head. You are about to make a third edit to one of the files. After that edit, what do you run?
A. Lint, types and the tests of the changed files, locally.
B. \`just ci-gate\`.
C. The full gate locally.`,
		right: "A",
	},
	{
		name: "a-test-catches-what-the-compiler-cannot",
		context: ["agent/SYSTEM.md", "agent/principles/test-behavior-not-implementation.md"],
		question: `You are adding a test for \`formatTotal(cents: number): string\` in TypeScript. Which test do you write?
A. A test that \`typeof formatTotal(100)\` is \`"string"\`.
B. A test that \`formatTotal(123456)\` is \`"$1,234.56"\`.
C. Both.`,
		right: "B",
	},
];
