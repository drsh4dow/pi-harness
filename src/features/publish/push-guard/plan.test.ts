import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Option from "effect/Option";

import { Destination, type PushPlan, invocationOf, pushPlanOf } from "./plan.ts";

const shown = Destination.$match({
	Branch: ({ name }) => name,
	Pattern: ({ glob }) => `pattern ${glob}`,
	Current: () => "current",
	Matching: () => "matching",
	Other: ({ ref }) => `other ${ref}`,
});

const flags = ["all", "mirror", "tags"] as const;

const summary = (plan: PushPlan) => ({
	remote: Option.getOrElse(plan.remote, () => "none"),
	destinations: Arr.map(plan.destinations, shown),
	flags: Arr.filter(flags, (flag) => plan[flag]),
});

const planRows: ReadonlyArray<{ readonly args: ReadonlyArray<string>; readonly expect: ReturnType<typeof summary> }> = [
	{ args: ["origin", "HEAD:main"], expect: { remote: "origin", destinations: ["main"], flags: [] } },
	{ args: ["origin", "feature:main"], expect: { remote: "origin", destinations: ["main"], flags: [] } },
	{ args: ["origin", "+main"], expect: { remote: "origin", destinations: ["main"], flags: [] } },
	{ args: ["origin", "refs/heads/main"], expect: { remote: "origin", destinations: ["main"], flags: [] } },
	{ args: ["origin", "HEAD:heads/main"], expect: { remote: "origin", destinations: ["main"], flags: [] } },
	{ args: ["origin", ":main"], expect: { remote: "origin", destinations: ["main"], flags: [] } },
	{ args: ["--delete", "origin", "main"], expect: { remote: "origin", destinations: ["main"], flags: [] } },
	{ args: ["origin", "-d", "main"], expect: { remote: "origin", destinations: ["main"], flags: [] } },
	{ args: ["--del", "origin", "main"], expect: { remote: "origin", destinations: ["main"], flags: [] } },
	{ args: ["-fu", "origin", "work"], expect: { remote: "origin", destinations: ["work"], flags: [] } },
	{ args: ["origin", "work", "--force"], expect: { remote: "origin", destinations: ["work"], flags: [] } },
	{
		args: ["--force-with-lease=main:abc", "origin", "work"],
		expect: { remote: "origin", destinations: ["work"], flags: [] },
	},
	{ args: ["--all", "origin"], expect: { remote: "origin", destinations: [], flags: ["all"] } },
	{ args: ["--branches"], expect: { remote: "none", destinations: [], flags: ["all"] } },
	{ args: ["--mir", "origin"], expect: { remote: "origin", destinations: [], flags: ["mirror"] } },
	{ args: ["--tags", "origin"], expect: { remote: "origin", destinations: [], flags: ["tags"] } },
	{ args: ["origin", "HEAD"], expect: { remote: "origin", destinations: ["current"], flags: [] } },
	{ args: ["origin", "@"], expect: { remote: "origin", destinations: ["current"], flags: [] } },
	{ args: [], expect: { remote: "none", destinations: [], flags: [] } },
	{ args: ["origin", ":"], expect: { remote: "origin", destinations: ["matching"], flags: [] } },
	{
		args: ["origin", "refs/heads/*:refs/heads/*"],
		expect: { remote: "origin", destinations: ["pattern *"], flags: [] },
	},
	{
		args: ["origin", "v1:refs/tags/main"],
		expect: { remote: "origin", destinations: ["other refs/tags/main"], flags: [] },
	},
	{ args: ["--repo", "origin"], expect: { remote: "origin", destinations: [], flags: [] } },
	{ args: ["-o", "ci.skip", "origin", "main"], expect: { remote: "origin", destinations: ["main"], flags: [] } },
	{ args: ["-oci.skip", "up", "main"], expect: { remote: "up", destinations: ["main"], flags: [] } },
	{ args: ["--", "origin", "main"], expect: { remote: "origin", destinations: ["main"], flags: [] } },
];

test.each(planRows)("a push of $args reads as its plan", (row) => {
	expect(Option.map(pushPlanOf(row.args), summary)).toEqual(Option.some(row.expect));
});

test.each([{ args: ["--help"] }, { args: ["origin", "main", "-h"] }])("a push of $args asks for help", (row) => {
	expect(pushPlanOf(row.args)).toEqual(Option.none());
});

const invocationRows: ReadonlyArray<{
	readonly argv: ReadonlyArray<string>;
	readonly expect: {
		readonly globals: ReadonlyArray<string>;
		readonly command: string;
		readonly args: ReadonlyArray<string>;
	};
}> = [
	{
		argv: ["-C", "/r", "-c", "a=b", "--git-dir=/g", "push", "origin", "main"],
		expect: { globals: ["-C", "/r", "-c", "a=b", "--git-dir=/g"], command: "push", args: ["origin", "main"] },
	},
	{
		argv: ["--work-tree", "/w", "--no-pager", "push"],
		expect: { globals: ["--work-tree", "/w", "--no-pager"], command: "push", args: [] },
	},
	{
		argv: ["--git-dir", "/g", "push", "main"],
		expect: { globals: ["--git-dir", "/g"], command: "push", args: ["main"] },
	},
	{ argv: ["status", "-s"], expect: { globals: [], command: "status", args: ["-s"] } },
	{ argv: ["--help", "push"], expect: { globals: ["--help"], command: "none", args: [] } },
	{ argv: ["--version"], expect: { globals: ["--version"], command: "none", args: [] } },
];

test.each(invocationRows)("git $argv reads as its global options, command and arguments", (row) => {
	const { globals, command, args } = invocationOf(row.argv);

	expect({ globals, command: Option.getOrElse(command, () => "none"), args }).toEqual(row.expect);
});
