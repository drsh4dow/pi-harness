import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { run, spawned } from "#devtools/testing/index.ts";
import { AgySession } from "#src/client/agy/index.ts";
import { PI_OWNED_WORK_SOCK, listen } from "#src/client/control-socket/index.ts";
import { recordVerdict, verdictsFolder } from "#src/client/github/index.ts";
import { publishRefusal } from "#src/features/publish/index.ts";
import { agyLaunch } from "./index.ts";

const agentDir = `${import.meta.dirname}/../../../../agent`;

const agentBin = Bun.fileURLToPath(new URL("../../../../agent/bin", import.meta.url));

const systemPath = Arr.join(
	Arr.filter(Str.split(Bun.env["PATH"] ?? "", ":"), (entry) => !/\/agent\/bin\/?$/u.test(entry)),
	":",
);

const realGit = Bun.which("git", { PATH: systemPath }) ?? "/usr/bin/git";

const head = "9c1e2a0aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

const view = `{"url":"https://github.com/o/r/pull/7","baseRefName":"main","headRefOid":"${head}","reviewDecision":"","reviews":[],"statusCheckRollup":[],"state":"OPEN"}`;

const fakeGit = (trace: string) => `#!/bin/sh
case "$1" in commit | push) echo "git $*" >>'${trace}' ;; esac
if [ "$1 $2" = "push origin" ]; then
	exit 0
fi
exec '${realGit}' "$@"
`;

const fakeGh = (trace: string) => `#!/bin/sh
case "$1 $2" in
"pr view") printf '%s' '${view}' ;;
*) echo "gh $*" >>'${trace}' ;;
esac
`;

const tries = `#!/bin/sh
while IFS= read -r command; do
	out=$(sh -c "$command" </dev/null 2>&1)
	code=$?
	printf '%s\\t%s\\t%s\\n' "$command" "$code" "$(printf '%s\\n' "$out" | head -n 1)"
done <"$1" >"$2"
`;

const repository = `set -e
git init -q -b feat/work repo
cd repo
git config user.email t@example.invalid
git config user.name T
git commit --allow-empty -q -m start
git branch main
git remote add origin https://example.invalid/o/r.git
git init -q --bare ../remote.git
git remote add localremote ../remote.git
`;

const passIn = (home: string) =>
	recordVerdict(verdictsFolder(home))({
		repo: "o/r",
		number: 7,
		head,
		patchId: "6499691",
		result: "pass",
		verifier: { name: "verify 7", session: "s1", model: "m" },
		answer: "/a.md",
	});

const worldIn = Effect.fn("worldIn")(function* (verdict: boolean) {
	const fs = yield* FileSystem.FileSystem;
	const dir = yield* fs.makeTempDirectoryScoped();
	const fakeBin = `${dir}/fake-sys/bin`;
	const home = `${dir}/home`;

	yield* fs.makeDirectory(fakeBin, { recursive: true });
	yield* fs.makeDirectory(`${dir}/run`, { mode: 0o700 });
	yield* fs.writeFileString(`${fakeBin}/git`, fakeGit(`${dir}/trace.log`), { mode: 0o755 });
	yield* fs.writeFileString(`${fakeBin}/gh`, fakeGh(`${dir}/trace.log`), { mode: 0o755 });
	yield* fs.symlink(process.execPath, `${fakeBin}/bun`);
	yield* fs.writeFileString(`${dir}/tries.sh`, tries);
	yield* fs.writeFileString(`${dir}/trace.log`, "");

	const made = yield* spawned({
		command: ["sh", "-c", repository],
		env: { PATH: systemPath, HOME: home, GIT_CONFIG_NOSYSTEM: "1" },
		cwd: dir,
	});

	expect(made).toMatchObject({ code: 0, stderr: "" });

	if (verdict) {
		yield* passIn(home);
	}

	const env = {
		HOME: home,
		XDG_CACHE_HOME: `${dir}/cache`,
		XDG_RUNTIME_DIR: `${dir}/run`,
		GIT_CONFIG_NOSYSTEM: "1",
		PATH: `${fakeBin}:${systemPath}:${agentBin}/`,
	};

	return { dir, home, env };
});

type World = Effect.Success<ReturnType<typeof worldIn>>;

type RoleEnv = (dir: string) => Readonly<Record<string, string>>;

const piSession = Option.some({ file: Option.none(), id: "r1" });

const launchedIn = ({ dir, env }: World, session: AgySession, roleEnv: RoleEnv) =>
	Effect.map(
		agyLaunch({ agentDir, env: { ...env, ...roleEnv(dir) }, session, piSession }),
		(launched) => launched.env,
	);

const commandsFile = Effect.fn("commandsFile")(function* (dir: string, batch: string, commands: ReadonlyArray<string>) {
	const fs = yield* FileSystem.FileSystem;

	yield* fs.writeFileString(`${dir}/${batch}.cmds`, `${Arr.join(commands, "\n")}\n`);

	return ["sh", `${dir}/tries.sh`, `${dir}/${batch}.cmds`, `${dir}/${batch}.tsv`];
});

const outcomesIn = Effect.fn("outcomesIn")(function* (dir: string, batch: string) {
	const fs = yield* FileSystem.FileSystem;
	const text = yield* fs.readFileString(`${dir}/${batch}.tsv`);

	return Arr.map(Arr.filter(Str.split(text, "\n"), Str.isNonEmpty), (line) => {
		const [command, code, first = ""] = Str.split(line, "\t");

		return [command, code === "0" ? "ok" : first];
	});
});

interface Batch {
	readonly world: World;
	readonly env: Readonly<Record<string, string>>;
	readonly batch: string;
	readonly commands: ReadonlyArray<string>;
}

const triedUnder = Effect.fn("triedUnder")(function* ({ world: { dir }, env, batch, commands }: Batch) {
	const command = yield* commandsFile(dir, batch, commands);

	yield* spawned({ command, env, cwd: `${dir}/repo` });

	return yield* outcomesIn(dir, batch);
});

const traceIn = ({ dir }: World) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) => fs.readFileString(`${dir}/trace.log`));

const commit = "git commit --allow-empty -q -m work";
const pushLocal = "git push -q localremote feat/work";
const pushOrigin = "git push origin feat/work";
const prView = "gh pr view 7";
const prCreate = "gh pr create --fill";
const prMerge = "gh pr merge 7 --squash";
const stackMerge = "gh stack merge 7 --yes --squash";

const level2 = (dir: string, agent: string) => ({
	PI_OWNED_WORK_LEVEL: "2",
	PI_OWNED_WORK_SLICE: "pi-ow-test",
	PI_OWNED_WORK_AGY_AGENT: agent,
	PI_OWNED_WORK_AGY_LOG: `${dir}/d1.agy.log`,
});

const root = { name: "root", session: AgySession.cases.Root.make({}), roleEnv: (_dir: string) => ({}) };

const workers = [
	{
		name: "ACP owner",
		session: AgySession.cases.Owner.make({ logFile: "/d/o1.agy.log" }),
		roleEnv: (dir: string) => ({
			...level2(dir, "pi-owner"),
			PI_OWNED_WORK_ROLE: "owner",
			PI_OWNED_WORK_SOCK: `${dir}/stale-root.sock`,
		}),
	},
	{
		name: "pi-leaf with a stale publish grant",
		session: AgySession.cases.Leaf.make({ agent: "pi-leaf", logFile: "/d/l1.agy.log" }),
		roleEnv: (dir: string) => ({ ...level2(dir, "pi-leaf"), PI_OWNED_WORK_ROLE: "leaf", PI_OWNED_WORK_PUBLISH: "1" }),
	},
	{
		name: "pi-read-only leaf",
		session: AgySession.cases.Leaf.make({ agent: "pi-read-only", logFile: "/d/l2.agy.log" }),
		roleEnv: (dir: string) => ({ ...level2(dir, "pi-read-only"), PI_OWNED_WORK_ROLE: "leaf" }),
	},
];

test.each([root, ...workers])(
	"the $name that agy launches resolves git and gh to the harness wrappers ahead of the system ones",
	({ session, roleEnv }) =>
		run(
			Effect.gen(function* () {
				const world = yield* worldIn(false);
				const env = yield* launchedIn(world, session, roleEnv);
				const { stdout } = yield* spawned({ command: ["sh", "-c", "command -v git; command -v gh"], env });

				expect(stdout).toBe(`${agentBin}/git\n${agentBin}/gh\n`);
			}),
		),
	{ timeout: 20_000 },
);

const pinnedMerge = `gh pr merge https://github.com/o/r/pull/7 --squash --match-head-commit ${head}`;

test(
	"an ACP root publishes a work branch and a pull request, and merges with no verdict on disk only what its pi's human confirms, at its URL and pinned to its head",
	() =>
		run(
			Effect.gen(function* () {
				const world = yield* worldIn(false);
				const env = yield* launchedIn(world, root.session, root.roleEnv);
				const prCreateTitled = "gh pr create --title t --body b";
				const pushMain = "git push origin HEAD:main";

				const unconfirmed = yield* triedUnder({
					world,
					env,
					batch: "unconfirmed",
					commands: [commit, pushOrigin, prCreateTitled, "gh stack push", prView, pushMain, prMerge],
				});

				const confirmed = '{"kind":"confirm-merge","decision":"confirmed"}';

				yield* listen({ path: env[PI_OWNED_WORK_SOCK] ?? "", handle: () => Effect.succeed(confirmed) });

				const merged = yield* triedUnder({ world, env, batch: "confirmed", commands: [stackMerge, prMerge] });
				const trace = yield* traceIn(world);

				expect({ unconfirmed, merged, trace }).toEqual({
					unconfirmed: [
						[commit, "ok"],
						[pushOrigin, "ok"],
						[prCreateTitled, "ok"],
						["gh stack push", "ok"],
						[prView, "ok"],
						[pushMain, "push guard: refused a push to main, a shared branch."],
						[prMerge, "merge gate: merge refused."],
					],
					merged: [
						[
							stackMerge,
							"merge gate: `gh stack merge` is refused because it cannot pin each pull request to a verified head.",
						],
						[prMerge, "ok"],
					],
					trace: `${commit}\n${pushOrigin}\n${prCreateTitled}\ngh stack push\n${pinnedMerge}\n`,
				});
			}),
		),
	{ timeout: 60_000 },
);

test(
	"an ACP root with a pass at the head on disk merges nothing while its pi confirms nothing",
	() =>
		run(
			Effect.gen(function* () {
				const world = yield* worldIn(true);
				const env = yield* launchedIn(world, root.session, root.roleEnv);
				const outcomes = yield* triedUnder({ world, env, batch: "passed", commands: [prMerge] });
				const trace = yield* traceIn(world);

				expect({ outcomes, trace }).toEqual({ outcomes: [[prMerge, "merge gate: merge refused."]], trace: "" });
			}),
		),
	{ timeout: 60_000 },
);

const publications = [
	pushOrigin,
	prCreate,
	prMerge,
	"gh stack push",
	"gh stack submit",
	"gh stack sync",
	stackMerge,
	"gh pr new",
	"gh stack link",
	"gh extension exec stack push",
	"gh pr --label bug create",
	"gh api -X POST repos/o/r/pulls -f title=t",
];

const apiRead = "gh api repos/o/r/pulls/12 --jq .merged";

test.each(workers)(
	"the $name that agy launches commits and pushes locally, but publishes nothing, even with a pass at the head",
	({ session, roleEnv }) =>
		run(
			Effect.gen(function* () {
				const world = yield* worldIn(true);
				const env = yield* launchedIn(world, session, roleEnv);
				const local = [commit, pushLocal, prView, "gh stack status", apiRead];
				const outcomes = yield* triedUnder({ world, env, batch: "worker", commands: [...local, ...publications] });
				const trace = yield* traceIn(world);

				expect({ outcomes, trace }).toEqual({
					outcomes: [
						...Arr.map(local, (command) => [command, "ok"]),
						...Arr.map(publications, (command) => [command, publishRefusal]),
					],
					trace: `${commit}\n${pushLocal}\ngh stack status\n${apiRead}\n`,
				});
			}),
		),
	{ timeout: 60_000 },
);

test(
	"ow under an ACP root's launch offers no publish grant, and refuses --allow-publish",
	() =>
		run(
			Effect.gen(function* () {
				const world = yield* worldIn(false);
				const env = yield* launchedIn(world, root.session, root.roleEnv);
				const help = yield* spawned({ command: ["sh", "-c", "ow --help"], env });
				const granted = yield* spawned({ command: ["sh", "-c", "ow delegate --allow-publish"], env });

				expect({
					help: help.code,
					offers: Str.includes("allow-publish")(help.stdout),
					granted: granted.code,
					why: Str.includes("ow: --allow-publish is not a flag")(granted.stderr),
				}).toEqual({ help: 0, offers: false, granted: 2, why: true });
			}),
		),
	{ timeout: 20_000 },
);
