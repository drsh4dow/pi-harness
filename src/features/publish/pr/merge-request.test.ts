import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { MergeRequest, mergeRequestOf, publishesPr } from "./merge-request.ts";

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
	{ argv: ["pr", "merge", "5", "--squash"], expect: "merge 5" },
	{ argv: ["pr", "merge", "5", "-R", "o/r", "--squash"], expect: `merge ${scratchPr}` },
	{ argv: ["-R", "o/r", "pr", "merge", "5", "--squash"], expect: `merge ${scratchPr}` },
	{ argv: ["pr", "merge", "--repo=o/r", "5"], expect: `merge ${scratchPr}` },
	{ argv: ["pr", "merge", "-R", "ghe.example/o/r", "5"], expect: "merge https://ghe.example/o/r/pull/5" },
	{
		argv: ["pr", "merge", "-b", "merge it", "5", "--admin"],
		expect: "refuse: merge gate: an --admin merge is refused.",
	},
	{ argv: ["pr", "merge", scratchPr, "--squash"], expect: `merge ${scratchPr}` },
	{ argv: ["pr", "merge", "-Ro/r", "5"], expect: `merge ${scratchPr}` },
	{
		argv: ["pr", "merge", "topic", "-R", "o/r", "--squash"],
		expect:
			"refuse: merge gate: with -R, name the pull request by number or URL, as in `gh pr merge <number> -R <owner/repo> --squash`.",
	},
	{ argv: ["pr", "merge", "5", "--squash", "--disable-auto=0"], expect: "merge 5" },
	{
		argv: ["pr", "merge", "--squash"],
		expect: "refuse: merge gate: name the pull request, as in `gh pr merge <number> --squash`.",
	},
	{ argv: ["pr", "merge", "5", "--auto", "--squash"], expect: "refuse: merge gate: a deferred merge is refused." },
	{ argv: ["pr", "merge", "5", "--auto=false", "--squash"], expect: "merge 5" },
	{ argv: ["pr", "merge", "5", "--disable-auto"], expect: "passes through" },
	{ argv: ["pr", "merge", "-m", "7"], expect: "merge 7" },
	{ argv: ["pr", "merge", "-r", "7"], expect: "merge 7" },
	{ argv: ["pr", "merge", "-d", "-s", "7"], expect: "merge 7" },
	{ argv: ["pr", "-m", "7", "merge"], expect: "merge 7" },
	{ argv: ["pr", "--squash", "7", "merge"], expect: "merge 7" },
	{ argv: ["api", "-X", "POST", "repos/o/r/pulls", "-f", "title=t"], expect: "passes through" },
	...Arr.map(
		[
			["stack", "merge", "7", "--yes", "--squash"],
			["stack", "merge", "--yes"],
			["stack", "--yes", "merge"],
			["-R", "o/r", "stack", "merge"],
			["stack", "--remote", "origin", "merge"],
			["extension", "exec", "stack", "merge", "12"],
			["ext", "exec", "stack", "merge"],
			["-R", "o/r", "extension", "exec", "stack", "merge"],
		],
		(argv) => ({
			argv,
			expect:
				"refuse: merge gate: `gh stack merge` is refused because it cannot pin each pull request to a verified head.",
		}),
	),
	...Arr.map(
		[
			["api", "-X", "PUT", "repos/o/r/pulls/5/merge"],
			["api", "repos/o/r/pulls/5/merge"],
			["api", "--method=put", "/repos/{owner}/{repo}/pulls/5/merge"],
			["api", "-X", "PUT", "https://api.github.com/repos/o/r/pulls/5/merge"],
			["api", "-X", "PUT", "https://API.GITHUB.COM/repos/o/r/pulls/5/merge"],
			["api", "-X", "PUT", "https://api.github.com:443/repos/o/r/pulls/5/merge"],
			["api", "-X", "PUT", "http://api.github.com/repos/o/r/pulls/5/merge"],
			["api", "-X", "PUT", "repos/o/r/pulls/5/merge?merge_method=squash"],
			["api", "-X", "PUT", "repos/o/r/pulls/5/merge#x"],
			["api", "-X", "PUT", "//repos/o/r/pulls/5/merge"],
			["api", "-X", "PUT", "repositories/123/pulls/5/merge"],
			[
				"api",
				"graphql",
				"-f",
				'query=mutation { mergePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }',
			],
			[
				"api",
				"https://API.GITHUB.COM/graphql",
				"-f",
				"query=mutation { mergePullRequest(input: {}) { clientMutationId } }",
			],
		],
		(argv) => ({ argv, expect: "refuse: merge gate: the gate does not merge through `gh api`." }),
	),
	{
		argv: [
			"api",
			"graphql",
			"-F",
			"query=mutation($id: ID!) { enablePullRequestAutoMerge(input: {pullRequestId: $id}) { clientMutationId } }",
		],
		expect: "refuse: merge gate: a deferred merge is refused.",
	},
	{
		argv: ["api", "graphql", "-f", "query=mutation { disablePullRequestAutoMerge(input: {}) { clientMutationId } }"],
		expect: "passes through",
	},
	...Arr.map(
		[
			["api", "graphql", "--input", "payload.json"],
			["api", "graphql", "--input=-"],
			["api", "graphql", "-F", "query=@query.graphql"],
			["api", "graphql", "-Fquery=@-"],
			["api", "graphql", "--field=query=@query.graphql"],
			["api", "/graphql", "--input", "payload.json"],
			["api", "https://api.github.com/graphql", "--input", "payload.json"],
			["api", "https://ghe.example/api/graphql", "-F", "query=@query.graphql"],
		],
		(argv) => ({
			argv,
			expect: "refuse: merge gate: the gate cannot read a GraphQL query from a file or stdin.",
		}),
	),
	{ argv: ["api", "-X", "GET", "search/issues", "-f", "q=is:pr mergePullRequest"], expect: "passes through" },
	{ argv: ["api", "search/issues", "-X", "GET", "-f", "q=enablePullRequestAutoMerge"], expect: "passes through" },
	{
		argv: ["api", "--method", "POST", "repos/o/r/pulls/5/comments/9/replies", "--input", "reply.json"],
		expect: "passes through",
	},
	{
		argv: [
			"api",
			"graphql",
			"-f",
			'query={ repository(owner: "o", name: "r") { pullRequest(number: 5) { mergeable mergeStateStatus } } }',
		],
		expect: "passes through",
	},
	{ argv: ["pr", "view", "5"], expect: "passes through" },
	{ argv: ["pr", "view", "merge-fix"], expect: "passes through" },
	{ argv: ["pr", "list", "--search", "merge"], expect: "passes through" },
	{ argv: ["pr", "--head", "merge", "create"], expect: "passes through" },
	{ argv: ["pr", "--title", "merge", "create"], expect: "passes through" },
	{ argv: ["pr", "-l", "merge", "create"], expect: "passes through" },
	{ argv: ["pr", "--search", "merge", "list"], expect: "passes through" },
];

const calls = Arr.map(rows, (row) => ({ ...row, command: Arr.join(row.argv, " ") }));

test.each(calls)("gh $command $expect", (row) => {
	expect(summary(row.argv)).toBe(row.expect);
});

test.each(["0", "f", "F", "FALSE", "False"])(
	"gh pr merge 5 --auto=%s merges now, since gh reads it as false",
	(value) => {
		expect(summary(["pr", "merge", "5", `--auto=${value}`, "--squash"])).toBe("merge 5");
	},
);

test("a deferred merge's refusal names a merge in the repository the call named", () => {
	const why = Option.match(mergeRequestOf(["pr", "merge", "5", "-R", "o/r", "--auto", "--squash"]), {
		onNone: () => "",
		onSome: MergeRequest.$match({ Merge: () => "", Refuse: (refusal) => refusal.why }),
	});

	expect(why).toContain("`gh pr checks 5 -R o/r --watch`");
	expect(why).toContain("`gh pr merge 5 -R o/r --squash`");
});

const publishRows: ReadonlyArray<{ readonly argv: ReadonlyArray<string>; readonly publishes: boolean }> = [
	{ argv: ["pr", "create", "--fill"], publishes: true },
	{ argv: ["pr", "merge", "5", "--squash"], publishes: true },
	{ argv: ["pr", "merge", "5", "--disable-auto"], publishes: true },
	{ argv: ["stack", "push"], publishes: true },
	{ argv: ["stack", "submit"], publishes: true },
	{ argv: ["stack", "sync"], publishes: true },
	{ argv: ["-R", "o/r", "stack", "submit", "--draft"], publishes: true },
	{ argv: ["stack", "merge", "7", "--yes"], publishes: true },
	{ argv: ["api", "-X", "PUT", "repos/o/r/pulls/5/merge"], publishes: true },
	{
		argv: ["api", "graphql", "-f", "query=mutation { enablePullRequestAutoMerge(input: {}) { clientMutationId } }"],
		publishes: true,
	},
	{ argv: ["-R", "o/r", "pr", "--base", "main", "create", "--title", "t"], publishes: true },
	{ argv: ["pr", "-B", "main", "-H", "topic", "create"], publishes: true },
	{ argv: ["pr", "--head=topic", "create"], publishes: true },
	{ argv: ["pr", "--title", "t", "create"], publishes: true },
	...Arr.map(
		[
			["stack", "link"],
			["stack", "unstack"],
			["stack", "delete"],
			["pr", "new"],
			["extension", "exec", "stack", "merge", "12"],
			["ext", "exec", "stack", "merge"],
			["extension", "exec", "stack", "push"],
			["extension", "exec", "stack", "submit"],
			["stack", "--remote", "origin", "push"],
			["stack", "--remote", "origin", "submit"],
			["stack", "--remote", "origin", "sync"],
			["stack", "--yes", "merge"],
			["pr", "--label", "bug", "create"],
			["pr", "--head", "merge", "create"],
			["pr", "--title", "merge", "create"],
			["pr", "-l", "merge", "create"],
			["pr", "-a", "@me", "create"],
			["pr", "-r", "alice", "create"],
			["pr", "-m", "v1", "create"],
			["pr", "merge", "-m", "7"],
			["pr", "merge", "-r", "7"],
			["pr", "-m", "7", "merge"],
			["api", "-X", "POST", "repos/o/r/pulls"],
			["api", "repos/o/r/pulls", "-f", "title=t"],
			["api", "--input", "pr.json", "/repos/o/r/pulls"],
			["api", "-X", "POST", "https://api.github.com/repos/o/r/pulls"],
			["api", "graphql", "-f", "query=mutation { createPullRequest(input: {}) { pullRequest { number } } }"],
			["api", "-X", "POST", "repos/o/r/git/refs", "-f", "ref=refs/heads/x"],
			["api", "--method=PATCH", "repos/o/r/git/refs/heads/x"],
		],
		(argv) => ({ argv, publishes: true }),
	),
	...Arr.map(
		[
			["api", "repos/o/r/pulls"],
			["api", "repos/o/r/pulls/12", "--jq", ".merged"],
			["api", "-X", "GET", "repos/o/r/pulls", "-f", "state=open"],
			["api", "repos/o/r/compare/main...topic"],
			["api", "repos/o/r/git/refs/heads/main"],
			["pr", "list", "--search", "merge"],
			["pr", "--search", "merge", "list"],
			["extension", "exec", "stack", "view"],
		],
		(argv) => ({ argv, publishes: false }),
	),
	{ argv: ["pr", "view", "5"], publishes: false },
	{ argv: ["pr", "checks", "5", "--watch"], publishes: false },
	{ argv: ["pr", "view", "merge-fix"], publishes: false },
	{ argv: ["issue", "create", "--title", "t"], publishes: false },
	{ argv: ["stack", "view"], publishes: false },
	{ argv: ["stack", "status"], publishes: false },
	{ argv: ["stack", "list"], publishes: false },
	{ argv: ["api", "repos/o/r/pulls/5"], publishes: false },
	{ argv: ["api", "graphql", "-f", "query={ viewer { login } }"], publishes: false },
	{
		argv: ["api", "graphql", "-F", "pr=5", "-f", "query=query($pr: Int!) { viewer { login } }"],
		publishes: false,
	},
	{ argv: ["api", "-X", "GET", "search/issues", "-f", "q=is:pr createPullRequest"], publishes: false },
	{
		argv: ["api", "--method", "POST", "repos/o/r/pulls/5/comments/9/replies", "--input", "reply.json"],
		publishes: false,
	},
	{ argv: ["api", "graphql", "--input", "payload.json"], publishes: true },
	{ argv: ["api", "graphql", "-F", "query=@query.graphql"], publishes: true },
];

test.each(Arr.map(publishRows, (row) => ({ ...row, command: Arr.join(row.argv, " ") })))(
	"gh $command publishes: $publishes",
	(row) => {
		expect(publishesPr(row.argv)).toBe(row.publishes);
	},
);

const apiMergeRefusal = "refuse: merge gate: the gate does not merge through `gh api`.";
const fileQueryRefusal = "refuse: merge gate: the gate cannot read a GraphQL query from a file or stdin.";
const routeSearch = "q=repos/o/r/pulls/5/merge";
const harmlessRead = "query=query($login: String!) { user(login: $login) { name } }";

const shortFormRows: ReadonlyArray<{
	readonly short: ReadonlyArray<string>;
	readonly long: ReadonlyArray<string>;
	readonly expect: string;
	readonly publishes: boolean;
}> = [
	{
		short: ["api", "-iXPUT", "repos/o/r/pulls/5/merge"],
		long: ["api", "--include", "--method", "PUT", "repos/o/r/pulls/5/merge"],
		expect: apiMergeRefusal,
		publishes: true,
	},
	{
		short: ["api", "-iH", "Accept: application/json", "-X", "PUT", "repos/o/r/pulls/5/merge"],
		long: ["api", "--include", "--header", "Accept: application/json", "--method=PUT", "repos/o/r/pulls/5/merge"],
		expect: apiMergeRefusal,
		publishes: true,
	},
	{
		short: ["api", "-iX", "POST", "repos/o/r/pulls"],
		long: ["api", "--include", "--method", "POST", "repos/o/r/pulls"],
		expect: "passes through",
		publishes: true,
	},
	{
		short: ["api", "-iiX=PATCH", "repos/o/r/git/refs/heads/x"],
		long: ["api", "--include", "--include", "--method=PATCH", "repos/o/r/git/refs/heads/x"],
		expect: "passes through",
		publishes: true,
	},
	{
		short: ["api", "-iftitle=t", "repos/o/r/pulls"],
		long: ["api", "--include", "--raw-field", "title=t", "repos/o/r/pulls"],
		expect: "passes through",
		publishes: true,
	},
	{
		short: [
			"api",
			"-iX",
			"POST",
			"graphql",
			"-f",
			"query=mutation { mergePullRequest(input: {}) { clientMutationId } }",
		],
		long: [
			"api",
			"--include",
			"--method",
			"POST",
			"graphql",
			"--raw-field",
			"query=mutation { mergePullRequest(input: {}) { clientMutationId } }",
		],
		expect: apiMergeRefusal,
		publishes: true,
	},
	{
		short: ["api", "-iFquery=@query.graphql", "graphql"],
		long: ["api", "--include", "--field", "query=@query.graphql", "graphql"],
		expect: fileQueryRefusal,
		publishes: true,
	},
	{
		short: ["api", "graphql", "-iF", "login=@login.txt", "-f", harmlessRead],
		long: ["api", "graphql", "--include", "--field=login=@login.txt", "--raw-field", harmlessRead],
		expect: fileQueryRefusal,
		publishes: true,
	},
	{
		short: ["api", "-iXGET", "search/issues", "-f", routeSearch],
		long: ["api", "--include", "--method", "GET", "search/issues", "--raw-field", routeSearch],
		expect: "passes through",
		publishes: false,
	},
	{
		short: ["api", "-i=false", "repos/o/r/pulls"],
		long: ["api", "--include=false", "repos/o/r/pulls"],
		expect: "passes through",
		publishes: false,
	},
	{
		short: ["api", "-iX=GET", "repos/o/r/pulls", "-f", "state=open"],
		long: ["api", "--include", "--method=GET", "repos/o/r/pulls", "--raw-field", "state=open"],
		expect: "passes through",
		publishes: false,
	},
	{
		short: ["api", "-iq", ".number", "-X", "POST", "repos/o/r/pulls"],
		long: ["api", "--include", "--jq", ".number", "--method", "POST", "repos/o/r/pulls"],
		expect: "passes through",
		publishes: true,
	},
];

test.each(Arr.map(shortFormRows, (row) => ({ ...row, command: Arr.join(row.short, " ") })))(
	"gh $command reads like its long form: $expect, publishes: $publishes",
	(row) => {
		expect([summary(row.short), publishesPr(row.short)]).toEqual([row.expect, row.publishes]);
		expect([summary(row.long), publishesPr(row.long)]).toEqual([row.expect, row.publishes]);
	},
);
