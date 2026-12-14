import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import { publishRefusal } from "#src/features/publish/index.ts";

const scratch = scratchFolder("git-wrapper-test");

const bin = Str.replace(/\/cmd$/u, "")(import.meta.dirname);

const systemPath = Arr.join(
	Arr.filter(Str.split(Bun.env["PATH"] ?? "", ":"), (entry) => !/\/agent\/bin\/?$/u.test(entry)),
	":",
);

const realGit = Bun.which("git", { PATH: systemPath }) ?? "/usr/bin/git";

const fakeGit = `#!/bin/sh
for arg; do
	if [ "$arg" = push ]; then printf REAL; printf '[%s]' "$@"; exit 0; fi
done
exec ${realGit} "$@"
`;

const fakeMise = (which: number) =>
	`#!/bin/sh\ncase "$1" in which) exit ${String(which)} ;; esac\nprintf SHIM; printf '[%s]' "$@"\n`;

const repository = `set -e
git init -q -b work repo
cd repo
git -c user.name=t -c user.email=t@t commit -q --allow-empty -m first
git branch main
git remote add origin https://example.invalid/o/r.git
git init -q --bare ../remote.git
git remote add scratch ../remote.git
git config branch.main.remote origin
git config branch.main.merge refs/heads/main
`;

const freshRoot = Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeTempDirectory({ directory: scratch }));

const worldIn = (root: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;

		yield* Effect.forEach(
			["real", "tools", "bun", "home", "other", "other-cmd/cmd", "star*", "current", "directory/git"],
			(folder) => fs.makeDirectory(`${root}/${folder}`, { recursive: true }),
		);
		yield* fs.writeFileString(`${root}/real/git`, fakeGit, { mode: 0o755 });
		yield* Effect.forEach(
			[
				["star*", "GLOB"],
				["current", "CURRENT"],
			],
			([where, name]) =>
				fs.writeFileString(`${root}/${where}/git`, `#!/bin/sh\nprintf ${name}; printf '[%s]' "$@"\n`, {
					mode: 0o755,
				}),
		);

		for (const [mise, which] of [
			["mise-active", 0],
			["mise-inactive", 1],
		] as const) {
			yield* fs.makeDirectory(`${root}/${mise}/shims`, { recursive: true });
			yield* fs.writeFileString(`${root}/${mise}/mise`, fakeMise(which), { mode: 0o755 });
			yield* fs.symlink("../mise", `${root}/${mise}/shims/git`);
		}

		const shim = yield* fs.readFileString(`${bin}/git`);

		yield* fs.writeFileString(`${root}/other/git`, shim, { mode: 0o755 });
		yield* fs.writeFileString(`${root}/other/git.ts`, "");
		yield* fs.writeFileString(`${root}/other-cmd/git`, shim, { mode: 0o755 });
		yield* fs.writeFileString(`${root}/other-cmd/cmd/git.ts`, "");
		yield* fs.symlink(Bun.which("readlink") ?? "/usr/bin/readlink", `${root}/tools/readlink`);
		yield* fs.symlink(process.execPath, `${root}/bun/bun`);
		yield* fs.symlink(bin, `${root}/bin`);
		yield* fs.symlink(bin, `${root}/again`);
		yield* Effect.promise(() =>
			Bun.$`sh -c ${repository}`
				.cwd(root)
				.env({ HOME: `${root}/home`, PATH: `${Str.replace(/\/[^/]*$/u, "")(realGit)}:${Bun.env["PATH"] ?? ""}` })
				.quiet(),
		);
	});

interface Row {
	readonly name: string;
	readonly on: "work" | "main";
	readonly args: ReadonlyArray<string>;
	readonly cwd?: string;
	readonly setup?: string;
	readonly path?: string;
	readonly env?: Readonly<Record<string, string>>;
	readonly expect: { readonly code: number; readonly out: string; readonly firstLine: string };
}

const gitRun = (row: Row) =>
	Effect.gen(function* () {
		const root = yield* freshRoot;

		yield* worldIn(root);
		yield* Effect.promise(() => Bun.$`${realGit} -C repo checkout -q ${row.on}`.cwd(root).quiet());
		yield* Effect.promise(() =>
			Bun.$`sh -c ${row.setup ?? ""}`
				.cwd(`${root}/repo`)
				.env({ HOME: `${root}/home`, PATH: Str.replace(/\/[^/]*$/u, "")(realGit) })
				.quiet(),
		);

		const path = row.path ?? "<root>/bin:<root>/real:<root>/tools:<root>/bun";

		const run = Bun.spawn([`${root}/bin/git`, ...row.args], {
			cwd: `${root}/${row.cwd ?? "repo"}`,
			env: {
				...row.env,
				PATH: Str.replaceAll("<root>", root)(path),
				HOME: `${root}/home`,
				GIT_CONFIG_NOSYSTEM: "1",
			},
			stderr: "pipe",
			timeout: 15_000,
		});

		const out = yield* Effect.promise(() => new Response(run.stdout).text());
		const err = yield* Effect.promise(() => new Response(run.stderr).text());

		return {
			code: yield* Effect.promise(() => run.exited),
			out: Str.trim(out),
			firstLine: Str.split(Str.trim(err), "\n")[0] ?? "",
		};
	});

const refusedMain = { code: 1, out: "", firstLine: "push guard: refused a push to main, a shared branch." };

const command = { PI_OWNED_WORK_ROLE: "worker", PI_OWNED_WORK_LEVEL: "3", PI_OWNED_WORK_SLICE: "s" };

const nested = { ...command, PI_OWNED_WORK_BRIEF: "/s/id.delegate-1.brief.json" };

const direct = { ...nested, PI_OWNED_WORK_LEVEL: "2" };

const acp = {
	...nested,
	PI_OWNED_WORK_AGY_AGENT: "pi-worker",
	PI_OWNED_WORK_AGY_LOG: "/s/id.agy.log",
	PI_OWNED_WORK_SOCK: "/run/pi.sock",
};

const acpRoot = { PI_OWNED_WORK_ROLE: "root", PI_OWNED_WORK_SOCK: "/tmp/s.sock" };

const refusedWorker = { code: 1, out: "", firstLine: publishRefusal };

const localPath = `<root>/bin:<root>/tools:<root>/bun:${Str.replace(/\/[^/]*$/u, "")(realGit)}`;

const landed = { code: 0, out: "", firstLine: "To ../remote.git" };

const soleUpstream =
	"git remote remove origin && git remote remove scratch && git remote add upstream https://example.invalid/o/r.git";

const commit = ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "second"];

const workerRows: ReadonlyArray<Row> = Arr.flatMap(
	[
		{ worker: "a level 2 worker", env: direct },
		{ worker: "a level 3 worker", env: nested },
		{ worker: "an ACP worker", env: acp },
		{ worker: "a worker with a stale publish grant", env: { ...nested, PI_OWNED_WORK_PUBLISH: "1" } },
		{ worker: "a watch or serve", env: command },
	],
	({ worker, env }) => [
		{
			name: `lets ${worker} commit`,
			on: "work",
			env,
			args: commit,
			expect: { code: 0, out: "", firstLine: "" },
		},
		{
			name: `refuses ${worker} a push of a work branch to a remote on another host`,
			on: "work",
			env,
			args: ["push", "-u", "origin", "work"],
			expect: refusedWorker,
		},
		{
			name: `lands ${worker}'s push of a work branch to a local path remote`,
			on: "work",
			path: localPath,
			env,
			args: ["push", "scratch", "work"],
			expect: landed,
		},
	],
);

const malformedRows: ReadonlyArray<Row> = Arr.map(
	[
		{ markers: "an empty role", env: { PI_OWNED_WORK_ROLE: "" } },
		{ markers: "a worker role alone", env: { PI_OWNED_WORK_ROLE: "worker" } },
		{ markers: "a worker claiming root", env: { ...direct, ...acpRoot } },
		{ markers: "a root with a stale grant", env: { ...acpRoot, PI_OWNED_WORK_PUBLISH: "1" } },
		{ markers: "a level alone", env: { PI_OWNED_WORK_LEVEL: "2" } },
		{ markers: "a root role with a level", env: { PI_OWNED_WORK_ROLE: "root", PI_OWNED_WORK_LEVEL: "2" } },
		{ markers: "a publish grant alone", env: { PI_OWNED_WORK_PUBLISH: "1" } },
	],
	({ markers, env }) => ({
		name: `refuses a push under ${markers}`,
		on: "work",
		env,
		args: ["push", "-u", "origin", "work"],
		expect: refusedWorker,
	}),
);

const rows: ReadonlyArray<Row> = [
	{
		name: "refuses a worker's push through -C and an alias",
		on: "work",
		cwd: ".",
		env: direct,
		args: ["-C", "repo", "-c", "alias.up=push", "up", "origin", "work"],
		expect: refusedWorker,
	},
	...workerRows,
	...malformedRows,
	{
		name: "refuses a worker's bare push to the sole remote, on another host",
		on: "work",
		setup: soleUpstream,
		env: nested,
		args: ["push"],
		expect: refusedWorker,
	},
	{
		name: "refuses a human shell's bare push on main to the sole remote",
		on: "main",
		setup: soleUpstream,
		args: ["push"],
		expect: refusedMain,
	},
	{
		name: "refuses a worker's push to a URL that insteadOf rewrites to another host",
		on: "work",
		env: nested,
		args: ["-c", "url.ssh://host.invalid/.insteadOf=work.example/", "push", "work.example/test", "topic"],
		expect: refusedWorker,
	},
	{
		name: "refuses a worker's push to a local path that pushInsteadOf rewrites to another host",
		on: "work",
		env: nested,
		args: ["-c", "url.https://example.invalid/.pushInsteadOf=./up/", "push", "./up/r", "topic"],
		expect: refusedWorker,
	},
	{
		name: "refuses a push of HEAD on main beside a tag named main",
		on: "main",
		setup: "git tag main",
		args: ["push", "origin", "HEAD"],
		expect: refusedMain,
	},
	{
		name: "hands an ACP root's push of a work branch to the real git",
		on: "work",
		env: acpRoot,
		args: ["push", "-u", "origin", "work"],
		expect: { code: 0, out: "REAL[push][-u][origin][work]", firstLine: "" },
	},
	{
		name: "refuses an ACP root's push to main",
		on: "work",
		env: acpRoot,
		args: ["push", "origin", "HEAD:main"],
		expect: refusedMain,
	},
	{
		name: "refuses a human shell's HEAD:main to a remote on another host",
		on: "work",
		args: ["push", "origin", "HEAD:main"],
		expect: refusedMain,
	},
	{
		name: "refuses a force push to main",
		on: "work",
		args: ["push", "--force", "origin", "work:main"],
		expect: refusedMain,
	},
	{ name: "refuses a bare push on main, whose upstream is main", on: "main", args: ["push"], expect: refusedMain },
	{
		name: "refuses --all",
		on: "work",
		args: ["push", "--all", "origin"],
		expect: { code: 1, out: "", firstLine: "push guard: refused --all, which pushes the shared branches too." },
	},
	{
		name: "reads the repository that -C names",
		on: "work",
		cwd: ".",
		args: ["-C", "repo", "push", "origin", "HEAD:main"],
		expect: refusedMain,
	},
	{
		name: "refuses a push through an alias",
		on: "work",
		args: ["-c", "alias.up=push --force", "up", "origin", "HEAD:main"],
		expect: refusedMain,
	},
	{
		name: "hands a push of main to a local path remote to the real git",
		on: "main",
		args: ["push", "scratch", "main"],
		expect: { code: 0, out: "REAL[push][scratch][main]", firstLine: "" },
	},
	{
		name: "hands a human shell's push of a work branch to the real git unchanged",
		on: "work",
		args: ["push", "-u", "origin", "work"],
		expect: { code: 0, out: "REAL[push][-u][origin][work]", firstLine: "" },
	},
	{
		name: "runs a builtin other than push in the real git without bun, since git never lets an alias stand for a builtin",
		on: "work",
		path: "<root>/bin:<root>/real:<root>/tools",
		args: ["-c", "core.pager=cat", "log", "--format=%s", "-1"],
		expect: { code: 0, out: "first", firstLine: "" },
	},
	{
		name: "skips its own folder when it appears twice on PATH",
		on: "work",
		path: "<root>/bin:<root>/again:<root>/real:<root>/tools:<root>/bun",
		args: ["push", "origin", "work"],
		expect: { code: 0, out: "REAL[push][origin][work]", firstLine: "" },
	},
	{
		name: "skips another harness checkout's git on PATH and runs the real git",
		on: "work",
		path: "<root>/bin:<root>/other:<root>/real:<root>/tools",
		args: ["-c", "core.pager=cat", "log", "--format=%s", "-1"],
		expect: { code: 0, out: "first", firstLine: "" },
	},
	{
		name: "skips another harness checkout's git on PATH in the agent/bin/cmd layout and runs the real git",
		on: "work",
		path: "<root>/bin:<root>/other-cmd:<root>/real:<root>/tools",
		args: ["-c", "core.pager=cat", "log", "--format=%s", "-1"],
		expect: { code: 0, out: "first", firstLine: "" },
	},
	{
		name: "skips mise's shim for a git with no active version",
		on: "work",
		path: "<root>/bin:<root>/mise-inactive/shims:<root>/real:<root>/tools",
		args: ["-c", "core.pager=cat", "log", "--format=%s", "-1"],
		expect: { code: 0, out: "first", firstLine: "" },
	},
	{
		name: "runs mise's shim for a git with an active version",
		on: "work",
		path: "<root>/bin:<root>/mise-active/shims:<root>/real:<root>/tools",
		args: ["-c", "core.pager=cat", "log", "--format=%s", "-1"],
		expect: { code: 0, out: "SHIM[-c][core.pager=cat][log][--format=%s][-1]", firstLine: "" },
	},
	{
		name: "skips a folder named git",
		on: "work",
		path: "<root>/bin:<root>/directory:<root>/real:<root>/tools",
		args: ["-c", "core.pager=cat", "log", "--format=%s", "-1"],
		expect: { code: 0, out: "first", firstLine: "" },
	},
	{
		name: "reads an empty entry as the current folder",
		on: "work",
		cwd: "current",
		path: "<root>/bin::<root>/real:<root>/tools",
		args: ["status"],
		expect: { code: 0, out: "CURRENT[status]", firstLine: "" },
	},
	{
		name: "never expands a pattern in PATH",
		on: "work",
		path: "<root>/bin:<root>/st*:<root>/tools",
		args: ["status"],
		expect: { code: 127, out: "", firstLine: `git: no git on PATH but ${bin}/git` },
	},
	{
		name: "exits 127 when no other git is on PATH",
		on: "work",
		path: "<root>/bin:<root>/again:<root>/tools",
		args: ["status"],
		expect: { code: 127, out: "", firstLine: `git: no git on PATH but ${bin}/git` },
	},
];

test.each(rows)(
	"the git wrapper $name",
	(row) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const got = yield* gitRun(row);

				expect(got).toEqual(row.expect);
			}).pipe(Effect.provide(NodeServices.layer)),
		),
	{ timeout: 20_000 },
);
