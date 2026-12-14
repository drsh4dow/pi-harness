import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import { patchIdOf, recordVerdict, verdictsFolder } from "#src/client/github/index.ts";
import { publishRefusal } from "#src/features/publish/index.ts";

const scratch = scratchFolder("gh-wrapper-test");

const bin = Str.replace(/\/cmd$/u, "")(import.meta.dirname);

const systemPath = Arr.join(
	Arr.filter(Str.split(Bun.env["PATH"] ?? "", ":"), (entry) => !/\/agent\/bin\/?$/u.test(entry)),
	":",
);

const realGit = Bun.which("git", { PATH: systemPath }) ?? "/usr/bin/git";

const fakeMise = (which: number) =>
	`#!/bin/sh\ncase "$1" in which) exit ${String(which)} ;; esac\nprintf SHIM; printf '[%s]' "$@"\n`;

const worldIn = (root: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;

		for (const [where, name] of [
			["real", "REAL"],
			["star*", "GLOB"],
			["current", "CURRENT"],
		]) {
			yield* fs.makeDirectory(`${root}/${where}`, { recursive: true });
			yield* fs.writeFileString(`${root}/${where}/gh`, `#!/bin/sh\nprintf ${name}; printf '[%s]' "$@"\n`, {
				mode: 0o755,
			});
		}

		for (const [mise, which] of [
			["mise-active", 0],
			["mise-inactive", 1],
		] as const) {
			yield* fs.makeDirectory(`${root}/${mise}/shims`, { recursive: true });
			yield* fs.writeFileString(`${root}/${mise}/mise`, fakeMise(which), { mode: 0o755 });
			yield* fs.symlink("../mise", `${root}/${mise}/shims/gh`);
		}

		yield* fs.makeDirectory(`${root}/directory/gh`, { recursive: true });
		yield* fs.makeDirectory(`${root}/other`);
		const shim = yield* fs.readFileString(`${bin}/gh`);

		yield* fs.writeFileString(`${root}/other/gh`, shim, { mode: 0o755 });
		yield* fs.writeFileString(`${root}/other/merge-gate.ts`, "");
		yield* fs.makeDirectory(`${root}/other-cmd/cmd`, { recursive: true });
		yield* fs.writeFileString(`${root}/other-cmd/gh`, shim, { mode: 0o755 });
		yield* fs.writeFileString(`${root}/other-cmd/cmd/merge-gate.ts`, "");
		yield* fs.makeDirectory(`${root}/tools`);
		yield* fs.symlink(Bun.which("readlink") ?? "/usr/bin/readlink", `${root}/tools/readlink`);
		yield* fs.symlink(bin, `${root}/bin`);
	});

const freshRoot = Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeTempDirectory({ directory: scratch }));

const ghWith = (path: string) =>
	Effect.gen(function* () {
		const root = yield* freshRoot;

		yield* worldIn(root);

		const run = Bun.spawn([`${root}/bin/gh`, "a", "b c", "owner:branch", ""], {
			cwd: `${root}/current`,
			env: { PATH: `${root}/bin:${Str.replaceAll("<root>", root)(path)}:${root}/tools` },
			timeout: 15_000,
		});

		const out = yield* Effect.promise(() => new Response(run.stdout).text());

		return { code: yield* Effect.promise(() => run.exited), out: Str.trim(out) };
	});

const rows = [
	{
		name: "hands its arguments to the next gh on PATH",
		path: "<root>/real",
		expect: { code: 0, out: "REAL[a][b c][owner:branch][]" },
	},
	{
		name: "skips another harness checkout's gh on PATH",
		path: "<root>/other:<root>/real",
		expect: { code: 0, out: "REAL[a][b c][owner:branch][]" },
	},
	{
		name: "skips another harness checkout's gh on PATH in the agent/bin/cmd layout",
		path: "<root>/other-cmd:<root>/real",
		expect: { code: 0, out: "REAL[a][b c][owner:branch][]" },
	},
	{
		name: "skips mise's shim for a gh with no active version",
		path: "<root>/mise-inactive/shims:<root>/real",
		expect: { code: 0, out: "REAL[a][b c][owner:branch][]" },
	},
	{
		name: "runs mise's shim for a gh with an active version",
		path: "<root>/mise-active/shims:<root>/real",
		expect: { code: 0, out: "SHIM[a][b c][owner:branch][]" },
	},
	{
		name: "skips a folder named gh",
		path: "<root>/directory:<root>/real",
		expect: { code: 0, out: "REAL[a][b c][owner:branch][]" },
	},
	{
		name: "reads an empty entry as the current folder",
		path: ":<root>/real",
		expect: { code: 0, out: "CURRENT[a][b c][owner:branch][]" },
	},
	{ name: "never expands a pattern in PATH", path: "<root>/st*", expect: { code: 127, out: "" } },
];

test.each(rows)(
	"the gh wrapper $name",
	(row) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const got = yield* ghWith(row.path);

				expect(got).toEqual(row.expect);
			}).pipe(Effect.provide(NodeServices.layer)),
		),
	{ timeout: 20_000 },
);

const head = "9c1e2a0aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

const view = `{"url":"https://github.com/o/r/pull/7","headRefOid":"${head}","reviewDecision":"","reviews":[],"statusCheckRollup":[],"state":"OPEN"}`;

const diff = "diff --git a/f b/f\nindex 1..2 100644\n--- a/f\n+++ b/f\n@@ -1 +1 @@\n-a\n+b\n";

const fakeGh = `#!/bin/sh
case "$1 $2" in
"pr view") printf '%s' '${view}' ;;
"pr diff") printf '${diff}' ;;
*) printf REAL; printf '[%s]' "$@" ;;
esac
`;

const passIn = (home: string) =>
	Effect.gen(function* () {
		const patchId = yield* patchIdOf(diff);
		const verifier = { name: "verify 7", session: "s1", model: "m" };
		const record = { repo: "o/r", number: 7, head, patchId, result: "pass" as const, verifier, answer: "/a.md" };

		yield* recordVerdict(verdictsFolder(home))(record);
	});

const gatedWorld = (root: string, verdict: boolean) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const tools = { readlink: Bun.which("readlink") ?? "/usr/bin/readlink", git: realGit };

		yield* fs.makeDirectory(`${root}/real`, { recursive: true });
		yield* fs.makeDirectory(`${root}/tools`);
		yield* fs.writeFileString(`${root}/real/gh`, fakeGh, { mode: 0o755 });
		yield* fs.symlink(bin, `${root}/bin`);
		yield* fs.symlink(process.execPath, `${root}/tools/bun`);
		yield* Effect.forEach(Rec.toEntries(tools), ([name, path]) => fs.symlink(path, `${root}/tools/${name}`));

		if (verdict) {
			yield* passIn(`${root}/home`);
		}
	});

interface GatedRow {
	readonly name: string;
	readonly verdict: boolean;
	readonly args: ReadonlyArray<string>;
	readonly env?: Readonly<Record<string, string>>;
	readonly expect: { readonly code: number; readonly out: string; readonly firstLine: string };
}

const gatedRun = ({ verdict, args, env }: GatedRow) =>
	Effect.gen(function* () {
		const root = yield* freshRoot;

		yield* gatedWorld(root, verdict);

		const run = Bun.spawn([`${root}/bin/gh`, ...args], {
			env: { ...env, PATH: `${root}/bin:${root}/real:${root}/tools`, HOME: `${root}/home` },
			stderr: "pipe",
		});

		const out = yield* Effect.promise(() => new Response(run.stdout).text());
		const err = yield* Effect.promise(() => new Response(run.stderr).text());

		return { code: yield* Effect.promise(() => run.exited), out, firstLine: Str.split(Str.trim(err), "\n")[0] ?? "" };
	});

const leaf = { PI_OWNED_WORK_ROLE: "leaf" };

const refusedWorker = { code: 1, out: "", firstLine: publishRefusal };

const passed = (out: string) => ({ code: 0, out, firstLine: "" });

const handedOn = (args: ReadonlyArray<string>) => passed(`REAL[${Arr.join(args, "][")}]`);

const pinnedMerge = passed(`REAL[pr][merge][7][--squash][--match-head-commit][${head}]`);

const prCreate = ["pr", "create", "--fill"];

const prMerge = ["pr", "merge", "7", "--squash"];

const stackPush = ["stack", "push"];

const stackSubmit = ["stack", "submit"];

const stackSync = ["stack", "sync"];

const stackMerge = ["stack", "merge", "7", "--yes", "--squash"];

const extensionStackMerge = ["extension", "exec", "stack", "merge", "12"];

const apiPrCreate = ["api", "-X", "POST", "repos/o/r/pulls"];

const publications = [
	prCreate,
	prMerge,
	stackPush,
	stackSubmit,
	stackSync,
	stackMerge,
	["stack", "link"],
	["stack", "unstack"],
	["stack", "delete"],
	["pr", "new"],
	extensionStackMerge,
	["ext", "exec", "stack", "merge"],
	["extension", "exec", "stack", "push"],
	["ext", "exec", "stack", "submit"],
	["stack", "--remote", "origin", "push"],
	["stack", "--remote", "origin", "submit"],
	["stack", "--remote", "origin", "sync"],
	["pr", "--label", "bug", "create"],
	["pr", "-a", "@me", "create"],
	["pr", "-r", "alice", "create"],
	["pr", "-m", "v1", "create"],
	["pr", "merge", "-m", "7"],
	["pr", "-m", "7", "merge"],
	apiPrCreate,
	["api", "repos/o/r/pulls", "-f", "title=t"],
	["api", "graphql", "-f", "query=mutation { createPullRequest(input: {}) { pullRequest { number } } }"],
	["api", "-X", "POST", "repos/o/r/git/refs"],
];

const stackReads = [
	["stack", "status"],
	["stack", "list"],
	["stack", "view"],
	["api", "repos/o/r/pulls"],
	["api", "repos/o/r/pulls/12", "--jq", ".merged"],
	["api", "-X", "GET", "repos/o/r/pulls", "-f", "state=open"],
];

const watchOrServe = { ...leaf, PI_OWNED_WORK_LEVEL: "3", PI_OWNED_WORK_SLICE: "s" };

const workers = [
	{ worker: "an owner", env: { PI_OWNED_WORK_ROLE: "owner", PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_SLICE: "s" } },
	{ worker: "a leaf with a stale publish grant", env: { ...leaf, PI_OWNED_WORK_PUBLISH: "1" } },
	{ worker: "a watch or serve", env: watchOrServe },
];

const workerRows: ReadonlyArray<GatedRow> = Arr.flatMap(workers, ({ worker, env }) => [
	...Arr.map(publications, (args) => ({
		name: `refuses ${worker} \`gh ${Arr.join(args, " ")}\` with a pass at its head`,
		verdict: true,
		env,
		args,
		expect: refusedWorker,
	})),
	...Arr.map(stackReads, (args) => ({
		name: `hands ${worker}'s \`gh ${Arr.join(args, " ")}\` to the real gh`,
		verdict: false,
		env,
		args,
		expect: handedOn(args),
	})),
]);

const partialRows: ReadonlyArray<GatedRow> = Arr.map(
	[
		{ markers: "an empty role", env: { PI_OWNED_WORK_ROLE: "" } },
		{ markers: "an unknown role", env: { PI_OWNED_WORK_ROLE: "unknown" } },
		{ markers: "a root role without a socket", env: { PI_OWNED_WORK_ROLE: "root" } },
		{ markers: "a socket without a role", env: { PI_OWNED_WORK_SOCK: "/tmp/s.sock" } },
		{ markers: "a level alone", env: { PI_OWNED_WORK_LEVEL: "2" } },
		{ markers: "a publish grant alone", env: { PI_OWNED_WORK_PUBLISH: "1" } },
		{
			markers: "an ACP root's markers with a level",
			env: { PI_OWNED_WORK_ROLE: "root", PI_OWNED_WORK_SOCK: "/tmp/s.sock", PI_OWNED_WORK_LEVEL: "2" },
		},
	],
	({ markers, env }) => ({
		name: `refuses pr create under ${markers}`,
		verdict: false,
		env,
		args: prCreate,
		expect: refusedWorker,
	}),
);

const primaries = [
	{ primary: "a human shell", env: {} },
	{ primary: "an ACP root", env: { PI_OWNED_WORK_ROLE: "root", PI_OWNED_WORK_SOCK: "/tmp/s.sock" } },
];

const primaryRows: ReadonlyArray<GatedRow> = Arr.flatMap(primaries, ({ primary, env }) => [
	{
		name: `hands ${primary}'s pr create to the real gh`,
		verdict: false,
		env,
		args: prCreate,
		expect: passed("REAL[pr][create][--fill]"),
	},
	...Arr.map([stackPush, stackSubmit, stackSync, ["pr", "new"], apiPrCreate], (args) => ({
		name: `hands ${primary}'s \`gh ${Arr.join(args, " ")}\` to the real gh`,
		verdict: false,
		env,
		args,
		expect: handedOn(args),
	})),
	{
		name: `refuses ${primary} a merge with no verdict before the real gh merges`,
		verdict: false,
		env,
		args: prMerge,
		expect: { code: 1, out: "", firstLine: "merge gate: merge refused." },
	},
	{
		name: `hands ${primary}'s merge with a pass at its head to the real gh, pinned to that head`,
		verdict: true,
		env,
		args: prMerge,
		expect: pinnedMerge,
	},
	{
		name: `hands ${primary}'s merge with a boolean -m and a pass at its head to the real gh, pinned to that head`,
		verdict: true,
		env,
		args: ["pr", "merge", "-m", "7"],
		expect: passed(`REAL[pr][merge][-m][7][--match-head-commit][${head}]`),
	},
	...Arr.map([stackMerge, extensionStackMerge], (args) => ({
		name: `refuses ${primary} \`gh ${Arr.join(args, " ")}\` with a pass at its head, since it cannot pin each head`,
		verdict: true,
		env,
		args,
		expect: {
			code: 1,
			out: "",
			firstLine:
				"merge gate: `gh stack merge` is refused because it cannot pin each pull request to a verified head.",
		},
	})),
]);

const gatedRows: ReadonlyArray<GatedRow> = [
	...workerRows,
	...partialRows,
	...primaryRows,
	{
		name: "refuses a leaf pr create with its flags before and between its words",
		verdict: false,
		env: leaf,
		args: ["-R", "o/r", "pr", "--base", "main", "create", "--title", "t"],
		expect: refusedWorker,
	},
	{
		name: "hands a watch or serve's pr view to the real gh",
		verdict: false,
		env: watchOrServe,
		args: ["pr", "view", "7", "--json", "state"],
		expect: passed(view),
	},
	{
		name: "hands a leaf's issue create to the real gh unchanged",
		verdict: false,
		env: leaf,
		args: ["issue", "create", "--title", "t"],
		expect: passed("REAL[issue][create][--title][t]"),
	},
	{
		name: "hands a call that only names a merge to the real gh unchanged",
		verdict: false,
		args: ["issue", "view", "merge-1"],
		expect: passed("REAL[issue][view][merge-1]"),
	},
];

test.each(gatedRows)(
	"the gh wrapper $name",
	(row) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const got = yield* gatedRun(row);

				expect(got).toEqual(row.expect);
			}).pipe(Effect.provide(NodeServices.layer)),
		),
	{ timeout: 20_000 },
);

const fixLine = Effect.gen(function* () {
	const root = yield* freshRoot;

	yield* gatedWorld(root, false);

	const run = Bun.spawn([`${root}/bin/gh`, "pr", "merge", "7", "--squash"], {
		env: { PATH: `${root}/bin:${root}/real:${root}/tools`, HOME: `${root}/home` },
		stderr: "pipe",
	});

	const err = yield* Effect.promise(() => new Response(run.stderr).text());

	yield* Effect.promise(() => run.exited);

	return Arr.last(Str.split(Str.trim(err), "\n"));
});

test(
	"the merge gate's fix names the delegate tool",
	() =>
		Effect.runPromise(
			Effect.gen(function* () {
				const fix = yield* fixLine;

				expect(fix).toEqual(
					Option.some(
						'Fix: start a fresh leaf with the delegate tool, with instructionsFile "~/.pi/agent/instructions/code-reviewer.md", reviews "https://github.com/o/r/pull/7" and a model from a family that edited none of the patch. Merge only after it passes.',
					),
				);
			}).pipe(Effect.provide(NodeServices.layer)),
		),
	{ timeout: 20_000 },
);
