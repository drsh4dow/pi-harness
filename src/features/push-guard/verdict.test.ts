import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { Destination, pushPlanOf } from "./plan.ts";
import { type Repository, refusalOf } from "./verdict.ts";

const onWork: Repository = {
	urls: ["https://github.com/o/r.git"],
	current: Option.some("work"),
	upstream: Option.some("refs/heads/work"),
	configured: [],
	pushDefault: Option.none(),
};

const onMain: Repository = { ...onWork, current: Option.some("main"), upstream: Option.some("refs/heads/main") };

const outcome = (args: ReadonlyArray<string>, repository: Repository) =>
	Option.match(
		Option.flatMap(pushPlanOf(args), (plan) => refusalOf({ plan, repository })),
		{ onNone: () => "pass", onSome: (why) => Arr.headNonEmpty(Str.split(why, "\n")) },
	);

const refusedTo = (branch: string) => `push guard: refused a push to ${branch}, a shared branch.`;

const sweeping = (what: string) => `push guard: refused ${what}, which pushes the shared branches too.`;

const rows: ReadonlyArray<{
	readonly name: string;
	readonly args: ReadonlyArray<string>;
	readonly repository?: Repository;
	readonly expect: string;
}> = [
	{ name: "HEAD:main", args: ["origin", "HEAD:main"], expect: refusedTo("main") },
	{ name: "feature:main", args: ["origin", "feature:main"], expect: refusedTo("main") },
	{ name: "+main", args: ["origin", "+main"], expect: refusedTo("main") },
	{ name: "refs/heads/main", args: ["origin", "work:refs/heads/main"], expect: refusedTo("main") },
	{ name: "a deletion :main", args: ["origin", ":main"], expect: refusedTo("main") },
	{ name: "--delete main", args: ["--delete", "origin", "main"], expect: refusedTo("main") },
	{ name: "--force to main", args: ["--force", "origin", "HEAD:main"], expect: refusedTo("main") },
	{ name: "-f to main", args: ["-f", "origin", "work:main"], expect: refusedTo("main") },
	{ name: "--force-with-lease to main", args: ["--force-with-lease", "origin", "main"], expect: refusedTo("main") },
	{ name: "master", args: ["origin", "HEAD:master"], expect: refusedTo("master") },
	{ name: "staging", args: ["origin", "HEAD:staging"], expect: refusedTo("staging") },
	{ name: "prod", args: ["origin", "HEAD:refs/heads/prod"], expect: refusedTo("prod") },
	{ name: "production", args: ["origin", "work", "HEAD:production"], expect: refusedTo("production") },
	{ name: "--all", args: ["--all", "origin"], expect: sweeping("--all") },
	{ name: "--branches", args: ["--branches"], expect: sweeping("--all") },
	{ name: "--mirror", args: ["--mirror", "origin"], expect: sweeping("--mirror") },
	{ name: "a matching refspec", args: ["origin", ":"], expect: sweeping("a matching push") },
	{ name: "a pattern over every branch", args: ["origin", "refs/heads/*:refs/heads/*"], expect: refusedTo("main") },
	{ name: "a pattern over m*", args: ["origin", "refs/heads/m*:refs/heads/m*"], expect: refusedTo("main") },
	{ name: "a bare push on main", args: [], repository: onMain, expect: refusedTo("main") },
	{ name: "a push naming only the remote on main", args: ["origin"], repository: onMain, expect: refusedTo("main") },
	{ name: "origin HEAD on main", args: ["origin", "HEAD"], repository: onMain, expect: refusedTo("main") },
	{ name: "--follow-tags on main", args: ["--follow-tags"], repository: onMain, expect: refusedTo("main") },
	{
		name: "a bare push from a work branch whose upstream is main",
		args: [],
		repository: { ...onWork, upstream: Option.some("refs/heads/main") },
		expect: refusedTo("main"),
	},
	{
		name: "a bare push whose configured refspec reaches main",
		args: [],
		repository: { ...onWork, configured: [Destination.Branch({ name: "main" })] },
		expect: refusedTo("main"),
	},
	{
		name: "a bare push under push.default matching",
		args: ["origin"],
		repository: { ...onWork, pushDefault: Option.some("matching") },
		expect: sweeping("a matching push"),
	},
	{ name: "a work branch", args: ["-u", "origin", "work"], expect: "pass" },
	{ name: "a force push to a work branch", args: ["--force", "origin", "HEAD:work"], expect: "pass" },
	{ name: "a branch whose name only starts with main", args: ["origin", "HEAD:main-fix"], expect: "pass" },
	{ name: "a tag named main", args: ["origin", "v1:refs/tags/main"], expect: "pass" },
	{ name: "a pattern over feature branches", args: ["origin", "refs/heads/f/*:refs/heads/f/*"], expect: "pass" },
	{ name: "--tags alone on main", args: ["--tags", "origin"], repository: onMain, expect: "pass" },
	{ name: "a bare push on a work branch", args: [], expect: "pass" },
	{
		name: "a bare push on a detached head",
		args: [],
		repository: { ...onWork, current: Option.none(), upstream: Option.none() },
		expect: "pass",
	},
	{
		name: "an explicit work branch while the configured refspec reaches main",
		args: ["origin", "work"],
		repository: { ...onWork, configured: [Destination.Branch({ name: "main" })] },
		expect: "pass",
	},
];

test.each(rows)("the push guard on $name", (row) => {
	expect(outcome(row.args, row.repository ?? onWork)).toBe(row.expect);
});

const urlRows: ReadonlyArray<{ readonly urls: ReadonlyArray<string>; readonly expect: string }> = [
	{ urls: ["/srv/r.git"], expect: "pass" },
	{ urls: ["../r.git"], expect: "pass" },
	{ urls: ["scratch"], expect: "pass" },
	{ urls: ["./a:b"], expect: "pass" },
	{ urls: ["file:///srv/r.git"], expect: "pass" },
	{ urls: ["/srv/r.git", "https://github.com/o/r.git"], expect: refusedTo("main") },
	{ urls: ["https://github.com/o/r.git"], expect: refusedTo("main") },
	{ urls: ["http://h/r"], expect: refusedTo("main") },
	{ urls: ["ssh://git@github.com/o/r"], expect: refusedTo("main") },
	{ urls: ["git://h/r"], expect: refusedTo("main") },
	{ urls: ["git@github.com:o/r.git"], expect: refusedTo("main") },
	{ urls: ["github.com:o/r"], expect: refusedTo("main") },
	{ urls: ["ext::ssh h"], expect: refusedTo("main") },
	{ urls: [], expect: refusedTo("main") },
];

test.each(urlRows)("a push to main at $urls", (row) => {
	expect(outcome(["origin", "HEAD:main"], { ...onWork, urls: row.urls })).toBe(row.expect);
});

test("the push guard passes --mirror to a local path", () => {
	expect(outcome(["--mirror", "--force"], { ...onMain, urls: ["/srv/r.git"] })).toBe("pass");
});
