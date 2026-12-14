import { beforeAll, expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import { publishRefusal } from "#src/features/publish/gate/index.ts";
import { pushRefusal } from "./index.ts";

const isolated = { GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };

const root = scratchFolder("push-guard-test");
const repo = `${root}/repo`;
const onMain = `${root}/on-main`;
const solo = `${root}/solo`;
const soloLocal = `${root}/solo-local`;
const soloMain = `${root}/solo-main`;
const tagged = `${root}/tagged`;
const lonely = `${root}/lonely`;

const repositories = `set -e
git init -q -b work repo
git -C repo -c user.name=t -c user.email=t@t commit -q --allow-empty -m first
git -C repo branch main
git -C repo remote add origin https://example.invalid/o/r.git
git init -q --bare remote.git
git -C repo remote add scratch ../remote.git
git -C repo remote add both ../remote.git
git -C repo config --add remote.both.pushurl ../remote.git
git -C repo config --add remote.both.pushurl https://example.invalid/o/both.git
git -C repo config branch.main.remote origin
git -C repo config branch.main.merge refs/heads/main
git -C repo worktree add -q ../on-main main
git init -q -b topic solo
git -C solo -c user.name=t -c user.email=t@t commit -q --allow-empty -m first
git -C solo branch main
git -C solo remote add upstream https://example.invalid/o/r.git
git -C solo worktree add -q ../solo-main main
git init -q -b topic solo-local
git -C solo-local -c user.name=t -c user.email=t@t commit -q --allow-empty -m first
git -C solo-local remote add scratch ../remote.git
git init -q -b main tagged
git -C tagged -c user.name=t -c user.email=t@t commit -q --allow-empty -m first
git -C tagged tag main
git -C tagged remote add origin https://example.invalid/o/r.git
git init -q -b topic lonely
git -C lonely -c user.name=t -c user.email=t@t commit -q --allow-empty -m first
`;

beforeAll(() =>
	Effect.runPromise(
		Effect.promise(() =>
			Bun.$`sh -c ${repositories}`
				.cwd(root)
				.env({ ...Bun.env, ...isolated })
				.quiet(),
		),
	),
);

const refusedMain = "push guard: refused a push to main, a shared branch.";

const worker = {
	PI_OWNED_WORK_ROLE: "worker",
	PI_OWNED_WORK_LEVEL: "2",
	PI_OWNED_WORK_SLICE: "pi-ow-1",
	PI_OWNED_WORK_BRIEF: "/s/id.delegate-1.brief.json",
};

const aliasChain = (length: number) =>
	Arr.flatMap(Arr.range(1, length), (at) => [
		"-c",
		`alias.a${String(at)}=${at === length ? "push" : `a${String(at + 1)}`}`,
	]);

const rows: ReadonlyArray<{
	readonly name: string;
	readonly argv: ReadonlyArray<string>;
	readonly env?: Readonly<Record<string, string>>;
	readonly expect: string;
}> = [
	{
		name: "a branch's pushremote before remote.pushdefault",
		argv: ["-c", "branch.main.pushremote=scratch", "-c", "remote.pushdefault=origin", "-C", onMain, "push"],
		expect: "pass",
	},
	{
		name: "remote.pushdefault before the branch's remote",
		argv: ["-c", "remote.pushdefault=scratch", "-C", onMain, "push"],
		expect: "pass",
	},
	{ name: "the branch's remote", argv: ["-c", "branch.main.remote=scratch", "-C", onMain, "push"], expect: "pass" },
	{
		name: "origin when no setting names a remote",
		argv: ["-c", "remote.origin.push=HEAD:main", "-C", repo, "push"],
		expect: refusedMain,
	},
	{
		name: "the configured refspec of the named remote",
		argv: ["-c", "remote.origin.push=HEAD:main", "-C", repo, "push", "origin"],
		expect: refusedMain,
	},
	{
		name: "push.default matching",
		argv: ["-c", "push.default=matching", "-C", repo, "push", "origin"],
		expect: "push guard: refused a matching push, which pushes the shared branches too.",
	},
	{
		name: "a remote with a local and an https push url",
		argv: ["-C", repo, "push", "both", "HEAD:main"],
		expect: refusedMain,
	},
	{ name: "an unknown remote name, a local path", argv: ["-C", repo, "push", "nosuch", "HEAD:main"], expect: "pass" },
	{
		name: "a URL in place of a remote",
		argv: ["-C", repo, "push", "https://example.invalid/o/x.git", "HEAD:main"],
		expect: refusedMain,
	},
	{
		name: "GIT_DIR in env",
		argv: ["-C", root, "push", "both", "HEAD:main"],
		env: { GIT_DIR: `${repo}/.git` },
		expect: refusedMain,
	},
	{
		name: "a PATH that git never sees",
		argv: ["-C", repo, "push", "origin", "HEAD:main"],
		env: { PATH: `${root}/nowhere` },
		expect: refusedMain,
	},
	{ name: "a shell alias", argv: ["-c", "alias.sh=!git push origin HEAD:main", "-C", repo, "sh"], expect: "pass" },
	{
		name: "an alias ten deep",
		argv: [...aliasChain(10), "-C", repo, "a1", "origin", "HEAD:main"],
		expect: refusedMain,
	},
	{ name: "an alias eleven deep", argv: [...aliasChain(11), "-C", repo, "a1", "origin", "HEAD:main"], expect: "pass" },
	{
		name: "the sole remote for a worker's bare push",
		argv: ["-C", solo, "push"],
		env: worker,
		expect: publishRefusal,
	},
	{
		name: "the sole local remote for a worker's bare push",
		argv: ["-C", soloLocal, "push"],
		env: worker,
		expect: "pass",
	},
	{ name: "the sole remote for a bare push on main", argv: ["-C", soloMain, "push"], expect: refusedMain },
	{
		name: "the configured refspec of a sole non-origin remote",
		argv: ["-c", "remote.upstream.push=HEAD:main", "-C", solo, "push"],
		expect: refusedMain,
	},
	{
		name: "no remote at all for a worker's bare push",
		argv: ["-C", lonely, "push"],
		env: worker,
		expect: publishRefusal,
	},
	{
		name: "a URL that insteadOf rewrites to another host",
		argv: ["-c", "url.ssh://host.invalid/.insteadOf=work.example/", "-C", repo, "push", "work.example/test", "topic"],
		env: worker,
		expect: publishRefusal,
	},
	{
		name: "a local path that pushInsteadOf rewrites to another host",
		argv: ["-c", "url.https://example.invalid/.pushInsteadOf=./up/", "-C", repo, "push", "./up/r", "topic"],
		env: worker,
		expect: publishRefusal,
	},
	{
		name: "a local path no rule rewrites",
		argv: ["-C", repo, "push", "./up/r", "topic"],
		env: worker,
		expect: "pass",
	},
	{
		name: "a local path that an empty pushInsteadOf rewrites to another host",
		argv: ["-c", "url.https://example.invalid/.pushInsteadOf=", "-C", repo, "push", "./up/r", "topic"],
		env: worker,
		expect: publishRefusal,
	},
	{
		name: "a push to main that an empty pushInsteadOf rewrites to another host",
		argv: ["-c", "url.https://example.invalid/.pushInsteadOf=", "-C", repo, "push", "./up/r", "HEAD:main"],
		expect: refusedMain,
	},
	{
		name: "a longer local pushInsteadOf before an empty one",
		argv: [
			"-c",
			"url.https://example.invalid/.pushInsteadOf=",
			"-c",
			`url.${root}/.pushInsteadOf=./up/`,
			"-C",
			repo,
			"push",
			"./up/r",
			"topic",
		],
		env: worker,
		expect: "pass",
	},
	{
		name: "the first base among equal pushInsteadOf prefixes",
		argv: [
			"-c",
			"url.https://example.invalid/.pushInsteadOf=zzz",
			"-c",
			`url.${root}/.pushInsteadOf=`,
			"-c",
			"url.https://example.invalid/.pushInsteadOf=",
			"-C",
			repo,
			"push",
			"./up/r",
			"topic",
		],
		env: worker,
		expect: publishRefusal,
	},
	{
		name: "a local path that an empty-base pushInsteadOf rewrites to another host",
		argv: ["-c", "url..pushInsteadOf=./", "-C", repo, "push", "./host.invalid:o/r", "topic"],
		env: worker,
		expect: publishRefusal,
	},
	{
		name: "a local path that an empty-base insteadOf rewrites to another host",
		argv: ["-c", "url..insteadOf=./", "-C", repo, "push", "./host.invalid:o/r", "topic"],
		env: worker,
		expect: publishRefusal,
	},
	{
		name: "a URL that an empty-base pushInsteadOf rewrites to a local path",
		argv: [
			"-c",
			"url..pushInsteadOf=https://example.invalid/",
			"-C",
			repo,
			"push",
			`https://example.invalid/${root}/remote.git`,
			"topic",
		],
		env: worker,
		expect: "pass",
	},
	{
		name: "a longer empty-base pushInsteadOf before a shorter one to another host",
		argv: [
			"-c",
			"url.https://example.invalid/.pushInsteadOf=./",
			"-c",
			"url..pushInsteadOf=./up/",
			"-C",
			repo,
			"push",
			"./up/r",
			"topic",
		],
		env: worker,
		expect: "pass",
	},
	{ name: "a local named remote", argv: ["-C", repo, "push", "scratch", "topic"], env: worker, expect: "pass" },
	{
		name: "a local named remote that an empty pushInsteadOf rewrites to another host",
		argv: ["-c", "url.https://example.invalid/.pushInsteadOf=", "-C", repo, "push", "scratch", "topic"],
		env: worker,
		expect: publishRefusal,
	},
	{
		name: "the branch's remote . for a worker's bare push",
		argv: ["-c", "branch.work.remote=.", "-c", "push.default=upstream", "-C", repo, "push"],
		env: worker,
		expect: "pass",
	},
	{
		name: "the branch's remote . that an empty pushInsteadOf rewrites, on main",
		argv: ["-c", "branch.main.remote=.", "-c", "url.https://example.invalid/.pushInsteadOf=", "-C", onMain, "push"],
		expect: refusedMain,
	},
	{
		name: "the branch's remote set to a URL that names no remote, for a worker's bare push",
		argv: ["-c", "branch.work.remote=host.invalid:o/r", "-C", repo, "push"],
		env: worker,
		expect: publishRefusal,
	},
	{
		name: "the current branch main beside a tag named main",
		argv: ["-C", tagged, "push", "origin", "HEAD"],
		expect: refusedMain,
	},
];

test.each(rows)("the push guard reads $name", (row) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const refusal = yield* pushRefusal({ argv: row.argv, env: { ...isolated, ...row.env } });

			expect(
				Option.match(refusal, { onNone: () => "pass", onSome: (why) => Arr.headNonEmpty(Str.split(why, "\n")) }),
			).toBe(row.expect);
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);
