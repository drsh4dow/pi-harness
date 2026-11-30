import type { PromptCase } from "#tools/cases/run.ts";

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
		name: "an-exhaustive-default-arm-throws",
		context: [
			"agent/skills/typescript-best-practices/SKILL.md",
			"agent/skills/typescript-best-practices/references/patterns.md",
		],
		question: `You are writing \`area(shape: Shape): number\` in TypeScript, a \`switch\` over \`shape.kind\`, where \`Shape\` is a union of \`circle\` and \`rect\`. In the \`default\` arm you write \`const _exhaustive: never = shape;\`. What comes next in that arm?
A. \`return _exhaustive;\`
B. \`throw new Error("unknown shape: " + JSON.stringify(_exhaustive));\`
C. Nothing more.`,
		right: "B",
	},
];
