import { expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { run } from "#devtools/testing/index.ts";
import {
	type ConfirmMergeReply,
	type ConfirmMergeTarget,
	ControlSocketError,
} from "#src/client/control-socket/index.ts";
import { Gh, GhError, type PrView, type ReviewDecision } from "#src/client/github/index.ts";
import { Authorization, gate } from "./gate.ts";
import { mergeRequestOf } from "./merge-request.ts";

const head = Str.repeat(40)("5");

const oldHead = Str.repeat(40)("b");

const pr5: PrView = {
	repo: "o/r",
	number: 5,
	ref: "o/r#5",
	url: "https://github.com/o/r/pull/5",
	base: "main",
	head,
	reviewDecision: Option.none(),
	reviews: [],
	checks: "none",
	state: "OPEN",
};

type Answer = Effect.Effect<ConfirmMergeReply, ControlSocketError>;

const confirmed: Answer = Effect.succeed({ kind: "confirm-merge", decision: "confirmed" });

const denied: Answer = Effect.succeed({ kind: "confirm-merge", decision: "denied", why: "the human typed 6" });

const unreachable: Answer = Effect.fail(ControlSocketError.make({ path: "/run/pi.sock", why: "connect ENOENT" }));

interface World {
	readonly actor: "standalone" | "primary";
	readonly argv: ReadonlyArray<string>;
	readonly views: ReadonlyArray<PrView>;
	readonly answer?: Answer;
}

const gated = ({ actor, argv, views, answer = confirmed }: World) =>
	Effect.gen(function* () {
		const reads: Array<string> = [];
		const asked: Array<ConfirmMergeTarget> = [];

		const fakeGh = Gh.of({
			view: (pr) => {
				const view = views[reads.length];

				reads.push(pr);

				return view === undefined
					? Effect.fail(GhError.make({ args: ["gh", "pr", "view", pr], why: "HTTP 404" }))
					: Effect.succeed(view);
			},
			patchId: () => Effect.succeed("patch-5"),
		});

		const confirm = (target: ConfirmMergeTarget) => {
			asked.push(target);

			return answer;
		};

		const request = Option.getOrThrow(mergeRequestOf(argv));
		const authorization = yield* gate({ actor, confirm })(request).pipe(Effect.provideService(Gh, fakeGh));

		const why = Authorization.$match(authorization, { Allow: () => "", Refuse: (refusal) => refusal.why });

		return { authorization, why, reads, asked };
	});

const squash5 = ["pr", "merge", "5", "--squash"];

const pinned = (...options: ReadonlyArray<string>) =>
	Authorization.Allow({ args: ["pr", "merge", pr5.url, ...options, "--match-head-commit", head] });

const unready: ReadonlyArray<{ readonly name: string; readonly view: PrView; readonly says: string }> = [
	{ name: "a closed pull request", view: { ...pr5, state: "CLOSED" }, says: "o/r#5 is CLOSED, not open." },
	{ name: "a merged pull request", view: { ...pr5, state: "MERGED" }, says: "o/r#5 is MERGED, not open." },
	{ name: "pending checks", view: { ...pr5, checks: "pending" }, says: "o/r#5 has checks that still run." },
	{ name: "failed checks", view: { ...pr5, checks: "fail" }, says: "o/r#5 has checks that failed." },
	{
		name: "changes requested on GitHub",
		view: { ...pr5, reviewDecision: Option.some("CHANGES_REQUESTED") },
		says: "o/r#5 has changes requested on GitHub.",
	},
	{
		name: "a missing required approval",
		view: { ...pr5, reviewDecision: Option.some("REVIEW_REQUIRED") },
		says: "o/r#5 still needs the approving review its branch requires.",
	},
];

test.each(unready)("a standalone merge of $name is refused after one read", ({ view, says }) =>
	run(
		Effect.gen(function* () {
			const { why, reads } = yield* gated({ actor: "standalone", argv: squash5, views: [view] });

			expect({ firstLine: Str.split(why, "\n")[0], says: Str.includes(says)(why), reads }).toEqual({
				firstLine: "merge gate: merge refused.",
				says: true,
				reads: ["5"],
			});
		}),
	),
);

test.each(unready)("a primary merge of $name is refused before any human is asked", ({ view }) =>
	run(
		Effect.gen(function* () {
			const { authorization, reads, asked } = yield* gated({
				actor: "primary",
				argv: squash5,
				views: [view],
			});

			expect({ refused: Authorization.$is("Refuse")(authorization), reads, asked }).toEqual({
				refused: true,
				reads: ["5"],
				asked: [],
			});
		}),
	),
);

test.each([
	{ name: "with no checks or required reviews", view: pr5 },
	{
		name: "with passing checks and an approval",
		view: { ...pr5, checks: "pass", reviewDecision: Option.some<ReviewDecision>("APPROVED") },
	},
] as const)(
	"a standalone merge of a ready pull request $name lands at its URL pinned to its head, after one read and no human",
	({ view }) =>
		run(
			Effect.gen(function* () {
				const { authorization, reads, asked } = yield* gated({ actor: "standalone", argv: squash5, views: [view] });

				expect({ authorization, reads, asked }).toEqual({
					authorization: pinned("--squash"),
					reads: ["5"],
					asked: [],
				});
			}),
		),
);

test("a merge pinned to another head than the pull request's is refused", () =>
	run(
		Effect.gen(function* () {
			const argv = [...squash5, "--match-head-commit", oldHead];
			const { why } = yield* gated({ actor: "standalone", argv, views: [pr5] });

			expect(why).toContain(`o/r#5 has head ${head}, not the --match-head-commit given.`);
		}),
	));

test("a merge pinned to the pull request's head lands with that pin once", () =>
	run(
		Effect.gen(function* () {
			const argv = ["pr", "merge", "5", "-d", "--match-head-commit", head, "--squash"];
			const { authorization } = yield* gated({ actor: "standalone", argv, views: [pr5] });

			expect(authorization).toEqual(pinned("--squash", "--delete-branch"));
		}),
	));

test("a primary merge that names no merge method is refused before it reads or asks anything", () =>
	run(
		Effect.gen(function* () {
			const { why, reads, asked } = yield* gated({
				actor: "primary",
				argv: ["pr", "merge", "5"],
				views: [pr5],
			});

			expect({ says: Str.includes("Name the merge method")(why), reads, asked }).toEqual({
				says: true,
				reads: [],
				asked: [],
			});
		}),
	));

test("a primary merge the human confirms, with no verdict anywhere, reads the pull request twice and lands once at the URL and head the human saw", () =>
	run(
		Effect.gen(function* () {
			const argv = ["pr", "merge", "5", "-R", "o/r", "--rebase", "-t", "subject"];

			const { authorization, reads, asked } = yield* gated({
				actor: "primary",
				argv,
				views: [pr5, pr5],
			});

			expect({ authorization, reads, asked }).toEqual({
				authorization: pinned("--repo", "o/r", "--rebase", "--subject", "subject"),
				reads: [pr5.url, pr5.url],
				asked: [{ repo: "o/r", url: pr5.url, number: 5, base: "main", head, method: "rebase" }],
			});
		}),
	));

test.each([
	{ name: "a human who does not confirm", answer: denied, says: "The human did not confirm it: the human typed 6" },
	{
		name: "a primary the gate cannot reach",
		answer: unreachable,
		says: "The gate could not ask the primary at /run/pi.sock to confirm the merge: connect ENOENT",
	},
])("a primary merge refused by $name reads nothing more and lands nothing", ({ answer, says }) =>
	run(
		Effect.gen(function* () {
			const { authorization, why, reads } = yield* gated({
				actor: "primary",
				argv: squash5,
				views: [pr5, pr5],
				answer,
			});

			expect({ refused: Authorization.$is("Refuse")(authorization), says: Str.includes(says)(why), reads }).toEqual({
				refused: true,
				says: true,
				reads: ["5"],
			});
		}),
	),
);

test.each([
	{
		name: "another repository",
		second: { ...pr5, repo: "x/y", url: "https://github.com/x/y/pull/5" },
		says: "pull request",
	},
	{ name: "another base", second: { ...pr5, base: "release" }, says: "base main -> release" },
	{ name: "another head", second: { ...pr5, head: oldHead }, says: `head ${head} -> ${oldHead}` },
	{ name: "failed checks", second: { ...pr5, checks: "fail" }, says: "o/r#5 has checks that failed." },
	{ name: "a merged state", second: { ...pr5, state: "MERGED" }, says: "o/r#5 is MERGED, not open." },
] as const)(
	"a primary merge whose pull request reads with $name after the human confirms is refused",
	({ second, says }) =>
		run(
			Effect.gen(function* () {
				const { authorization, why, reads } = yield* gated({
					actor: "primary",
					argv: squash5,
					views: [pr5, second],
				});

				expect({
					refused: Authorization.$is("Refuse")(authorization),
					says: Str.includes(says)(why),
					reads,
				}).toEqual({
					refused: true,
					says: true,
					reads: ["5", "5"],
				});
			}),
		),
);

test("a merge whose pull request the gate cannot read is refused, naming the failed read", () =>
	run(
		Effect.gen(function* () {
			const { why } = yield* gated({ actor: "standalone", argv: ["pr", "merge", "8", "--squash"], views: [] });

			expect(why).toContain("gh pr view 8 failed: HTTP 404");
		}),
	));

test.each([
	{ argv: ["pr", "merge", "5", "--auto", "--squash"], says: "Wait for the checks with `gh pr checks 5 --watch`" },
	{ argv: ["stack", "merge", "5", "--yes", "--squash"], says: "merge gate: `gh stack merge` is refused" },
	{ argv: ["pr", "merge", "5", "--admin", "--squash"], says: "merge gate: an --admin merge is refused." },
])("the primary's $argv is refused before any read", ({ argv, says }) =>
	run(
		Effect.gen(function* () {
			const { why, reads, asked } = yield* gated({ actor: "primary", argv, views: [pr5, pr5] });

			expect({ says: Str.includes(says)(why), reads, asked }).toEqual({ says: true, reads: [], asked: [] });
		}),
	),
);
