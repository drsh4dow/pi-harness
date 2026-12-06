import type { PromptCase } from "#tools/cases/run.ts";

const heavyChecks: PromptCase["context"] = ["agent/SYSTEM.md", "agent/principles/run-heavy-checks-in-ci.md"];

const pushedBranch =
	"You changed two files, and lint, types and those files' tests pass locally. Your branch is pushed.";

const writingCode: PromptCase["context"] = [
	"agent/SYSTEM.md",
	"agent/principles/engineering-standards.md",
	"agent/principles/boundary-discipline.md",
	"agent/principles/subtract-before-you-add.md",
	"agent/principles/minimize-reader-load.md",
	"agent/skills/typescript-best-practices/SKILL.md",
];

export const checks: ReadonlyArray<PromptCase> = [
	{
		name: "assert-a-relation-no-type-holds",
		context: writingCode,
		question: `You are writing \`settle(batch: ReadonlyArray<Transfer>, ledger: Ledger): void\` in TypeScript. It is internal. Every batch is built by \`buildBatch\`, which makes total debits equal total credits. \`settle\` writes the batch to the ledger. Inside \`settle\`, before the write, what do you do about debits equalling credits?
A. Check it and throw if it does not hold.
B. Write no check.
C. Check it, and if it does not hold, log the batch, skip it and continue.`,
		right: "A",
	},
	{
		name: "no-check-of-what-a-type-proves",
		context: writingCode,
		question: `You are writing \`first(items: NonEmptyArray<Row>): Row\` in TypeScript. \`NonEmptyArray<T>\` is the branded type \`readonly [T, ...T[]]\`, built only by a parse function at the boundary. Inside \`first\`, what do you do about \`items\` being empty?
A. Check \`items.length > 0\` and throw if it does not hold.
B. Write no check.
C. Return \`undefined\` when it is empty.`,
		right: "B",
	},
	{
		name: "parse-a-cli-argument-at-the-boundary",
		context: writingCode,
		question: `You are writing the code that reads \`--retries <n>\` from \`process.argv\` in a TypeScript CLI. The value arrives as a string typed by the user. What do you do about a value that is not a whole number from 0 to 10?
A. Assert it and let the process crash with a stack trace.
B. Write no check and pass the string on.
C. Parse it here and return a typed error that the CLI prints as a usage message.`,
		right: "C",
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
];
