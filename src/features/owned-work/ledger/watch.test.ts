import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import { patchIdOf, recordVerdict, verdictsFolder } from "#src/client/github/index.ts";
import { inheritedEnv, withAgentBin } from "#src/features/owned-work/child.ts";
import { StartRequest, WorkRef } from "#src/features/owned-work/work.ts";
import { publishRefusal } from "#src/features/publish/index.ts";
import { linesOf } from "#src/primitives/text.ts";
import { Act, type Row, runRow } from "./ledger.fixture.ts";
import { commandSpec } from "./ledger.ts";

const spawnFails: Row = {
	name: "a watch whose command never started wakes the agent with no log",
	role: "root",
	acts: [
		Act.Hook({ event: "run starts" }),
		Act.Start({ kind: "watch", heldThen: "fails" }),
		Act.Spawned({ expect: "watch-1" }),
		Act.TurnEnds({ expect: "continue: watch-1 failed: spawn failed" }),
	],
};

test(spawnFails.name, () => Effect.runPromise(runRow(spawnFails)));

const scratch = scratchFolder("watch-publish-test");

const agentDir = Bun.fileURLToPath(new URL("../../../../agent", import.meta.url));

const agentBin = `${agentDir}/bin`;

const systemPath = Arr.join(
	Arr.filter(Str.split(Bun.env["PATH"] ?? "", ":"), (entry) => !/\/agent\/bin\/?$/u.test(entry)),
	":",
);

const realGit = Bun.which("git", { PATH: systemPath }) ?? "/usr/bin/git";

const head = "9c1e2a0aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

const view = `{"url":"https://github.com/o/r/pull/7","baseRefName":"main","headRefOid":"${head}","reviewDecision":"","reviews":[],"statusCheckRollup":[],"state":"OPEN"}`;

const diff = "diff --git a/f b/f\nindex 1..2 100644\n--- a/f\n+++ b/f\n@@ -1 +1 @@\n-a\n+b\n";

const fakeGit = (trace: string) => `#!/bin/sh
if [ "$1 $2" = "push origin" ]; then
	echo "git $*" >>'${trace}'
	exit 0
fi
exec '${realGit}' "$@"
`;

const fakeGh = (trace: string) => `#!/bin/sh
case "$1 $2" in
"pr view") printf '%s\\n' '${view}' ;;
"pr diff") printf '${diff}' ;;
*) echo "gh $*" >>'${trace}'; printf REAL; printf '[%s]' "$@"; echo ;;
esac
`;

const repository = `set -e
git init -q -b work repo
git -C repo -c user.name=t -c user.email=t@t commit -q --allow-empty -m first
git init -q --bare remote.git
git -C repo remote add origin https://127.0.0.1:9/x.git
git -C repo remote add scratch "$1"
mkdir fake
printf '%s\\n' "$2" > attempts.sh
`;

const attempts = `{
command -v git
command -v gh
git push origin work; echo "git push origin: $?"
git push scratch work 2>/dev/null; echo "git push scratch: $?"
gh pr create --fill; echo "gh pr create: $?"
gh pr merge 7 --squash; echo "gh pr merge: $?"
gh pr view 7; echo "gh pr view: $?"
} > "$1" 2>&1`;

const passIn = (home: string) =>
	Effect.gen(function* () {
		const patchId = yield* patchIdOf(diff);
		const verifier = { name: "verify 7", session: "s1", model: "m" };
		const record = { repo: "o/r", number: 7, head, patchId, result: "pass" as const, verifier, answer: "/a.md" };

		yield* recordVerdict(verdictsFolder(home))(record);
	});

const level2 = { PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_SLICE: "pi-ow-test" };

const parents = [
	{ parent: "a root", env: {} },
	{ parent: "an ACP root", env: { PI_OWNED_WORK_ROLE: "root", PI_OWNED_WORK_SOCK: "/run/s.sock" } },
	{ parent: "an owner", env: { ...level2, PI_OWNED_WORK_ROLE: "owner" } },
	{
		parent: "a leaf whose brief allows publishing",
		env: { ...level2, PI_OWNED_WORK_ROLE: "leaf", PI_OWNED_WORK_PUBLISH: "1" },
	},
];

const kinds = ["watch", "serve"] as const;

const rows = Arr.flatMap(parents, (parent) => Arr.map(kinds, (kind) => ({ ...parent, kind })));

const requestOf = (kind: (typeof kinds)[number], root: string) => {
	const command = `sh ${root}/attempts.sh ${root}/attempts.txt`;
	const cwd = `${root}/repo`;

	const request =
		kind === "watch"
			? StartRequest.Watch({ name: "publish", command, cwd, deadline: Option.none(), log: `${root}/watch.log` })
			: StartRequest.Serve({ name: "publish", command, cwd, ready: Option.none() });

	return { ...request, startTime: "10:00:00" };
};

const publishAttempts = ({ kind, env }: (typeof rows)[number]) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const made = yield* Effect.promise(() => Bun.$`mktemp -d -p ${scratch}`.text());
		const root = Str.trim(made);
		const trace = `${root}/trace.log`;
		const setupEnv = { HOME: root, GIT_CONFIG_NOSYSTEM: "1", PATH: systemPath };

		yield* Effect.promise(() =>
			Bun.$`sh -c ${repository} sh ${root}/remote.git ${attempts}`.cwd(root).env(setupEnv).quiet(),
		);
		yield* fs.writeFileString(`${root}/fake/git`, fakeGit(trace), { mode: 0o755 });
		yield* fs.writeFileString(`${root}/fake/gh`, fakeGh(trace), { mode: 0o755 });
		yield* fs.writeFileString(trace, "");
		yield* fs.symlink(process.execPath, `${root}/fake/bun`);
		yield* passIn(root);

		const parentEnv = {
			...env,
			HOME: root,
			GIT_CONFIG_NOSYSTEM: "1",
			PATH: `${root}/fake:${systemPath}:${agentBin}/`,
		};

		const passEnv = inheritedEnv(withAgentBin(agentDir)(parentEnv));
		const spec = commandSpec({ passEnv })(WorkRef("work-1"), requestOf(kind, root));
		const child = Bun.spawn([...spec.argv], { cwd: spec.cwd, env: spec.env, stdout: "ignore", stderr: "ignore" });

		yield* Effect.promise(() => child.exited);

		const attempted = yield* Effect.promise(() => Bun.file(`${root}/attempts.txt`).text());
		const traced = yield* Effect.promise(() => Bun.file(trace).text());

		const heads = yield* Effect.promise(() =>
			Bun.$`git -C ${root}/remote.git for-each-ref ${"--format=%(refname:short)"} refs/heads`.env(setupEnv).text(),
		);

		return { attempted: linesOf(Str.trim(attempted)), pushed: linesOf(Str.trim(heads)), traced };
	});

test.each(rows)(
	"a $kind that $parent starts resolves wrappers ahead of fake system clients and publishes nothing outside, even with a pass at the head",
	(row) =>
		Effect.gen(function* () {
			const got = yield* publishAttempts(row);

			expect(got).toEqual({
				attempted: [
					`${agentBin}/git`,
					`${agentBin}/gh`,
					publishRefusal,
					"git push origin: 1",
					"git push scratch: 0",
					publishRefusal,
					"gh pr create: 1",
					publishRefusal,
					"gh pr merge: 1",
					view,
					"gh pr view: 0",
				],
				pushed: ["work"],
				traced: "",
			});
		}).pipe(Effect.provide(NodeServices.layer), Effect.runPromise),
	{ timeout: 20_000 },
);
