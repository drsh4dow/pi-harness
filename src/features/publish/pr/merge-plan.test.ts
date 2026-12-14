import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { type MergePlan, MergeRequest, mergeRequestOf } from "./merge-request.ts";

const summary = (argv: ReadonlyArray<string>) =>
	Option.match(mergeRequestOf(argv), {
		onNone: () => "passes through",
		onSome: MergeRequest.$match({
			Merge: ({ plan }) => `merge ${plan.selector}`,
			Refuse: ({ why }) => `refuse: ${Arr.headNonEmpty(Str.split(why, "\n"))}`,
		}),
	});

const scratchPr = "https://github.com/o/r/pull/5";

const rows: ReadonlyArray<{ readonly argv: ReadonlyArray<string>; readonly expect: string }> = [
	{ argv: ["pr", "merge", "5", "--admin=false", "--squash"], expect: "merge 5" },
	{
		argv: ["pr", "merge", "5", "--admin", "--disable-auto"],
		expect: "refuse: merge gate: an --admin merge is refused.",
	},
	{
		argv: ["pr", "merge", "5", "--disable-auto", "--auto"],
		expect: "refuse: merge gate: a deferred merge is refused.",
	},
	{
		argv: ["pr", "merge", "5", "--disable-auto", "--squash"],
		expect: "refuse: merge gate: --disable-auto with a merge method is refused.",
	},
	{ argv: ["pr", "merge", "5", "--disable-auto=false", "--squash"], expect: "merge 5" },
	{ argv: ["pr", "merge", "--disable-auto"], expect: "passes through" },
	{
		argv: ["pr", "merge", "5", "--squash", "--rebase"],
		expect: "refuse: merge gate: name one merge method, not --squash and --rebase.",
	},
	{
		argv: ["pr", "merge", "5", "-sm"],
		expect: "refuse: merge gate: name one merge method, not --merge and --squash.",
	},
	{ argv: ["pr", "merge", "5", "--squash", "--rebase=false"], expect: "merge 5" },
	{
		argv: ["pr", "merge", "5", "--squash", "--squash=false"],
		expect: "refuse: merge gate: --squash is given more than once with different values.",
	},
	{ argv: ["pr", "merge", "5", "-s", "--squash"], expect: "merge 5" },
	...Arr.map(
		[
			[["pr", "merge", "5", "--merge-method", "squash"], "--merge-method"],
			[["pr", "merge", "5", "--squash", "--yes"], "--yes"],
			[["pr", "merge", "5", "-sx"], "-x"],
			[["pr", "merge", "5", "--squash", "-h"], "-h"],
			[["--hostname", "ghe.example", "pr", "merge", "5", "--squash"], "--hostname"],
		] as const,
		([argv, flag]) => ({
			argv,
			expect: `refuse: merge gate: ${flag} is not a flag of gh pr merge that the gate reads.`,
		}),
	),
	{ argv: ["pr", "merge", "5", "6", "--squash"], expect: "refuse: merge gate: name only one pull request, not 5 6." },
	{ argv: ["pr", "merge", "--squash", "--", "5"], expect: "merge 5" },
	{
		argv: ["pr", "merge", "5", "--squash", "--", "--admin"],
		expect: "refuse: merge gate: name only one pull request, not 5 --admin.",
	},
	{
		argv: ["pr", "merge", "--squash", "--", "--admin"],
		expect: "refuse: merge gate: name the pull request by its number, URL or branch, not --admin.",
	},
	{ argv: ["pr", "merge", scratchPr, "-R", "o/r", "--squash"], expect: `merge ${scratchPr}` },
	{ argv: ["pr", "merge", scratchPr, "-R", "github.com/O/R", "--squash"], expect: `merge ${scratchPr}` },
	{
		argv: ["pr", "merge", scratchPr, "-R", "x/y", "--squash"],
		expect: `refuse: merge gate: -R x/y names another repository than ${scratchPr}.`,
	},
	{
		argv: ["pr", "merge", "https://ghe.example/o/r/pull/5", "-R", "o/r", "--squash"],
		expect: "refuse: merge gate: -R o/r names another repository than https://ghe.example/o/r/pull/5.",
	},
	{
		argv: ["pr", "merge", "5", "-R", "o/r", "--repo", "x/y", "--squash"],
		expect: "refuse: merge gate: --repo is given more than once with different values.",
	},
	{ argv: ["pr", "merge", "5", "-R", "o/r", "--repo=o/r", "--squash"], expect: `merge ${scratchPr}` },
	...Arr.map(["o", "o/ r", "", "a/b/c/d", "o//r"], (repo) => ({
		argv: ["pr", "merge", "5", "-R", repo, "--squash"],
		expect: `refuse: merge gate: -R ${repo} is not a repository, as in -R owner/repo or -R host/owner/repo.`,
	})),
	{
		argv: ["pr", "merge", "5", "--squash", "--match-head-commit", "abc", "--match-head-commit=def"],
		expect: "refuse: merge gate: --match-head-commit is given more than once with different values.",
	},
	{
		argv: ["pr", "merge", "5", "--squash", "--match-head-commit="],
		expect: "refuse: merge gate: --match-head-commit needs a commit.",
	},
	...Arr.map(
		[
			[["pr", "merge", "5", "--squash", "-b"], "-b"],
			[["pr", "merge", "5", "--squash", "--repo"], "--repo"],
			[["pr", "merge", "5", "--squash", "--match-head-commit"], "--match-head-commit"],
			[["pr", "merge", "5", "--squash", "-t"], "-t"],
			[["pr", "merge", "5", "--squash", "-F"], "-F"],
			[["pr", "merge", "5", "--squash", "-A"], "-A"],
		] as const,
		([argv, flag]) => ({ argv, expect: `refuse: merge gate: ${flag} needs a value.` }),
	),
	...Arr.map(
		[
			["--squash=yes", "--squash=yes"],
			["-d=maybe", "-d=maybe"],
			["--auto=later", "--auto=later"],
			["--disable-auto=", "--disable-auto="],
		] as const,
		([flag, said]) => ({
			argv: ["pr", "merge", "5", "--rebase", flag],
			expect: `refuse: merge gate: ${said} is not true or false.`,
		}),
	),
];

test.each(Arr.map(rows, (row) => ({ ...row, command: Arr.join(row.argv, " ") })))("gh $command $expect", (row) => {
	expect(summary(row.argv)).toBe(row.expect);
});

const planOf = (argv: ReadonlyArray<string>) =>
	Option.flatMap(
		mergeRequestOf(argv),
		MergeRequest.$match({ Merge: ({ plan }) => Option.some(plan), Refuse: () => Option.none() }),
	);

const planRows: ReadonlyArray<{ readonly argv: ReadonlyArray<string>; readonly plan: MergePlan }> = [
	{
		argv: [
			"pr",
			"merge",
			"-R",
			"o/r",
			"5",
			"-s",
			"-d",
			"-t",
			"subject",
			"--body=b",
			"-A",
			"a@x",
			"--match-head-commit",
			"abc",
		],
		plan: {
			selector: scratchPr,
			method: Option.some("squash"),
			matchHeadCommit: Option.some("abc"),
			options: [
				"--repo",
				"o/r",
				"--squash",
				"--delete-branch",
				"--subject",
				"subject",
				"--body",
				"b",
				"--author-email",
				"a@x",
			],
		},
	},
	{
		argv: ["pr", "merge", "feat/merge-fix", "--delete-branch=false", "-F", "-", "--admin=0", "--auto=false"],
		plan: {
			selector: "feat/merge-fix",
			method: Option.none(),
			matchHeadCommit: Option.none(),
			options: ["--delete-branch=false", "--body-file", "-"],
		},
	},
	{
		argv: ["pr", "merge", "-mRghe.example/o/r", "7"],
		plan: {
			selector: "https://ghe.example/o/r/pull/7",
			method: Option.some("merge"),
			matchHeadCommit: Option.none(),
			options: ["--repo", "ghe.example/o/r", "--merge"],
		},
	},
	{
		argv: ["pr", "merge", "7", "--rebase=true", "--merge=false", "--squash=0"],
		plan: { selector: "7", method: Option.some("rebase"), matchHeadCommit: Option.none(), options: ["--rebase"] },
	},
];

test.each(Arr.map(planRows, (row) => ({ ...row, command: Arr.join(row.argv, " ") })))(
	"gh $command plans the merge with only the options the gate read",
	(row) => {
		expect(planOf(row.argv)).toEqual(Option.some(row.plan));
	},
);
