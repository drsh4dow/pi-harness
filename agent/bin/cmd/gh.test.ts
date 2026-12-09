import { afterAll, expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

import { patchIdOf, recordVerdict, verdictsFolder } from "#src/client/github/index.ts";
import { publishRefusal } from "#src/features/publish/index.ts";

const scratch = `${Bun.env["TMPDIR"] ?? "/tmp"}/gh-wrapper-test-${String(process.pid)}`;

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

const freshRoot = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;

	yield* fs.makeDirectory(scratch, { recursive: true });

	return yield* fs.makeTempDirectory({ directory: scratch });
});

const ghWith = (path: string) =>
	Effect.gen(function* () {
		const root = yield* freshRoot;

		yield* worldIn(root);

		const run = Bun.spawn([`${root}/bin/gh`, "a", "b c", "owner:branch", ""], {
			cwd: `${root}/current`,
			env: { PATH: `${root}/bin:${Str.replaceAll("<root>", root)(path)}:${root}/tools` },
			timeout: 3000,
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

test.each(rows)("the gh wrapper $name", (row) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const got = yield* ghWith(row.path);

			expect(got).toEqual(row.expect);
		}).pipe(Effect.provide(NodeServices.layer)),
	),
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

const refusedLeaf = { code: 1, out: "", firstLine: publishRefusal };

const pinnedMerge = { code: 0, out: `REAL[pr][merge][7][--squash][--match-head-commit][${head}]`, firstLine: "" };

const gatedRows: ReadonlyArray<GatedRow> = [
	{
		name: "refuses pr create to a leaf whose brief does not allow publishing",
		verdict: false,
		env: leaf,
		args: ["-R", "o/r", "pr", "create", "--fill"],
		expect: refusedLeaf,
	},
	{
		name: "refuses a merge with a pass at its head to a leaf whose brief does not allow publishing",
		verdict: true,
		env: leaf,
		args: ["pr", "merge", "7", "--squash"],
		expect: refusedLeaf,
	},
	{
		name: "hands a leaf's issue create to the real gh unchanged",
		verdict: false,
		env: leaf,
		args: ["issue", "create", "--title", "t"],
		expect: { code: 0, out: "REAL[issue][create][--title][t]", firstLine: "" },
	},
	{
		name: "hands pr create to the real gh for a leaf whose brief allows publishing",
		verdict: false,
		env: { ...leaf, PI_OWNED_WORK_PUBLISH: "1" },
		args: ["pr", "create", "--fill"],
		expect: { code: 0, out: "REAL[pr][create][--fill]", firstLine: "" },
	},
	{
		name: "hands a merge with a pass at its head to the real gh for a leaf whose brief allows publishing",
		verdict: true,
		env: { ...leaf, PI_OWNED_WORK_PUBLISH: "1" },
		args: ["pr", "merge", "7", "--squash"],
		expect: pinnedMerge,
	},
	{
		name: "hands an owner's pr create to the real gh",
		verdict: false,
		env: { PI_OWNED_WORK_ROLE: "owner" },
		args: ["pr", "create", "--fill"],
		expect: { code: 0, out: "REAL[pr][create][--fill]", firstLine: "" },
	},
	{
		name: "refuses a merge with no verdict before the real gh merges",
		verdict: false,
		args: ["pr", "merge", "7", "--squash"],
		expect: { code: 1, out: "", firstLine: "merge gate: merge refused." },
	},
	{
		name: "hands a merge with a pass at its head to the real gh, pinned to that head",
		verdict: true,
		args: ["pr", "merge", "7", "--squash"],
		expect: pinnedMerge,
	},
	{
		name: "hands a call that only names a merge to the real gh unchanged",
		verdict: false,
		args: ["issue", "view", "merge-1"],
		expect: { code: 0, out: "REAL[issue][view][merge-1]", firstLine: "" },
	},
];

test.each(gatedRows)("the gh wrapper $name", (row) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const got = yield* gatedRun(row);

			expect(got).toEqual(row.expect);
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);

const fixLineOf = (env: Readonly<Record<string, string>>) =>
	Effect.gen(function* () {
		const root = yield* freshRoot;

		yield* gatedWorld(root, false);

		const run = Bun.spawn([`${root}/bin/gh`, "pr", "merge", "7", "--squash"], {
			env: { ...env, PATH: `${root}/bin:${root}/real:${root}/tools`, HOME: `${root}/home` },
			stderr: "pipe",
		});

		const err = yield* Effect.promise(() => new Response(run.stderr).text());

		yield* Effect.promise(() => run.exited);

		return Arr.last(Str.split(Str.trim(err), "\n"));
	});

test("the merge gate's fix names the delegate tool in pi, ow-spawn and hc in agy, and ow delegate in agy inside pi", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fixes = yield* Effect.all({
				pi: fixLineOf({}),
				agy: fixLineOf({ ANTIGRAVITY_AGENT: "1" }),
				agyInPi: fixLineOf({ ANTIGRAVITY_AGENT: "1", PI_OWNED_WORK_SOCK: "/run/user/1000/pi-ow-42.sock" }),
			});

			expect(fixes).toEqual({
				pi: Option.some(
					'Fix: start a verifier with the delegate tool, with role "leaf" and reviews "https://github.com/o/r/pull/7". Merge again after it passes.',
				),
				agy: Option.some(
					"Fix: start a verifier with `ow-spawn --role leaf --model review --reviews https://github.com/o/r/pull/7` through `hc run --bg`, and wait for it with `hc wait --children all`. Merge again after it passes.",
				),
				agyInPi: Option.some(
					"Fix: start a verifier with `ow delegate --role leaf --model review --reviews https://github.com/o/r/pull/7`, and end your turn until pi wakes you with its result. Merge again after it passes.",
				),
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

afterAll(() => Effect.runPromise(Effect.promise(() => Bun.$`rm -rf ${scratch}`.quiet())));
