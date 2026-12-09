import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { pushRefusal } from "#src/features/push-guard/index.ts";

const tmp = process.env["TMPDIR"] ?? "";
const repo = `${tmp}/repo`;
const onMain = `${tmp}/on-main`;
const bare = `${tmp}/remote.git`;

const setup = `set -e
git init -q -b work ${repo}
cd ${repo}
git -c user.name=t -c user.email=t@t commit -q --allow-empty -m first
git branch main
git remote add origin https://example.invalid/o/r.git
git init -q --bare ${bare}
git remote add scratch ${bare}
git remote add both ${bare}
git config --add remote.both.pushurl ${bare}
git config --add remote.both.pushurl https://example.invalid/o/both.git
git config branch.main.remote origin
git config branch.main.merge refs/heads/main
git worktree add -q ${onMain} main
`;

await Bun.$`sh -c ${setup}`.quiet();

const gitEnv = {
	HOME: process.env["HOME"] ?? "",
	XDG_CONFIG_HOME: process.env["XDG_CONFIG_HOME"] ?? "",
	GIT_CONFIG_NOSYSTEM: "1",
	GIT_CONFIG_GLOBAL: "/dev/null",
};

const leaf = { PI_OWNED_WORK_ROLE: "leaf" };

interface Case {
	readonly label: string;
	readonly argv: ReadonlyArray<string>;
	readonly env?: Readonly<Record<string, string>>;
}

const inRepo = (...argv: ReadonlyArray<string>) => ["-C", repo, ...argv];
const inMain = (...argv: ReadonlyArray<string>) => ["-C", onMain, ...argv];

const cases: ReadonlyArray<Case> = [
	{ label: "HEAD:main", argv: inRepo("push", "origin", "HEAD:main") },
	{ label: "--force to main", argv: inRepo("push", "--force", "origin", "HEAD:main") },
	{ label: "master", argv: inRepo("push", "origin", "HEAD:master") },
	{ label: "staging", argv: inRepo("push", "origin", "HEAD:staging") },
	{ label: "prod", argv: inRepo("push", "origin", "HEAD:prod") },
	{ label: "production", argv: inRepo("push", "origin", "HEAD:production") },
	{ label: "--all", argv: inRepo("push", "--all", "origin") },
	{ label: "--mirror", argv: inRepo("push", "--mirror", "origin") },
	{ label: "matching", argv: inRepo("push", "origin", ":") },
	{ label: "pattern", argv: inRepo("push", "origin", "refs/heads/*:refs/heads/*") },
	{ label: "tag named main", argv: inRepo("push", "origin", "v1:refs/tags/main") },
	{ label: "work branch", argv: inRepo("push", "-u", "origin", "work") },
	{ label: "local remote main", argv: inRepo("push", "scratch", "HEAD:main") },
	{ label: "local and https push urls", argv: inRepo("push", "both", "HEAD:main") },
	{ label: "unknown remote name", argv: inRepo("push", "nosuch", "HEAD:main") },
	{ label: "url as remote", argv: inRepo("push", "https://example.invalid/o/x.git", "HEAD:main") },
	{ label: "bare push on main", argv: inMain("push") },
	{
		label: "bare push on main, pushremote scratch",
		argv: ["-c", "branch.main.pushremote=scratch", ...inMain("push")],
	},
	{ label: "bare push on main, pushdefault scratch", argv: ["-c", "remote.pushdefault=scratch", ...inMain("push")] },
	{ label: "bare push on main, branch remote scratch", argv: ["-c", "branch.main.remote=scratch", ...inMain("push")] },
	{ label: "bare push on work", argv: inRepo("push") },
	{ label: "configured refspec on work", argv: ["-c", "remote.origin.push=HEAD:main", ...inRepo("push")] },
	{ label: "push.default matching on work", argv: ["-c", "push.default=matching", ...inRepo("push")] },
	{ label: "alias", argv: ["-c", "alias.up=push", ...inRepo("up", "origin", "HEAD:main")] },
	{ label: "nested alias", argv: ["-c", "alias.a=b", "-c", "alias.b=push", ...inRepo("a", "origin", "HEAD:main")] },
	{ label: "shell alias", argv: ["-c", "alias.sh=!git push origin HEAD:main", ...inRepo("sh")] },
	{ label: "status", argv: inRepo("status") },
	{ label: "--help push", argv: ["--help", "push"] },
	{ label: "push --help", argv: inRepo("push", "--help") },
	{ label: "GIT_DIR in env", argv: ["push", "both", "HEAD:main"], env: { GIT_DIR: `${repo}/.git` } },
	{ label: "leaf on origin", argv: inRepo("push", "origin", "work"), env: leaf },
	{ label: "leaf on scratch", argv: inRepo("push", "scratch", "work"), env: leaf },
	{
		label: "leaf with publish to main",
		argv: inRepo("push", "origin", "HEAD:main"),
		env: { ...leaf, PI_OWNED_WORK_PUBLISH: "1" },
	},
];

const outcomeOf = ({ argv, env }: Case) =>
	Effect.map(
		pushRefusal({ argv, env: { ...gitEnv, ...env } }),
		Option.getOrElse(() => "pass"),
	);

const out: Array<string> = [];

for (const row of cases) {
	const outcome = await Effect.runPromise(outcomeOf(row).pipe(Effect.provide(NodeServices.layer)));

	out.push(`> ${row.label} git ${row.argv.join(" ")}`, outcome);
}

console.log(out.join("\n"));
