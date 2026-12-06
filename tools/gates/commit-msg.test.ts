import { afterAll, expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as Str from "effect/String";

const hook = `${import.meta.dirname}/../../.githooks/commit-msg`;
const scratch = `${Bun.env["TMPDIR"] ?? "/tmp"}/commit-msg-test-${process.pid}`;

const runHook = (message: string) =>
	Effect.gen(function* () {
		const file = `${scratch}/${Bun.hash(message).toString(16)}`;

		yield* Effect.promise(() => Bun.write(file, message));

		return yield* Effect.promise(() => Bun.$`${hook} ${file}`.nothrow().quiet()).pipe(
			Effect.map(({ exitCode, stderr }) => ({ exitCode, reasons: Str.split(Str.trim(stderr.toString()), "\n") })),
		);
	});

afterAll(() => Effect.runPromise(Effect.promise(() => Bun.$`rm -rf ${scratch}`)));

test.each([
	"fix(owned-work): SIGKILL a stopped job",
	"feat: add x",
	"docs(adr): `foo` is gone",
	"refactor(prompt): STATE.md holds it",
	"docs(adr): ADR 0031 bans comments",
	"feat(github): GitHub merges go through gh",
	"feat(api)!: drop the v1 routes",
	`feat: ${Str.repeat(66)("é")}`,
	"# leading comment\n\nfix(web): cache pages\n\nThe body says why.\nIt may Start uppercase.\n\n# Please enter the commit message.\n# Co-Authored-By: A <a@b>\n",
	"Merge branch 'main' into feat/x",
	'Revert "feat: add x"',
	"fixup! feat: add x",
	"squash! feat: add x",
])("the commit-msg hook passes %j", (message) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { exitCode } = yield* runHook(message);

			expect(exitCode).toBe(0);
		}),
	),
);

test.each([
	{ problem: "no type", message: "add a thing" },
	{ problem: "an unknown type", message: "feature: x" },
	{ problem: "a capitalized subject", message: "fix: Add x" },
	{ problem: "a trailing period", message: "fix: add x." },
	{ problem: "a 73-character header", message: `feat: ${Str.repeat(67)("a")}` },
	{ problem: "a co-author trailer", message: "feat: add x\n\nCo-Authored-By: A <a@b>\n" },
])("the commit-msg hook rejects $problem with one reason", ({ message }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { exitCode, reasons } = yield* runHook(message);

			expect(exitCode).not.toBe(0);
			expect(reasons).toHaveLength(1);
		}),
	),
);
