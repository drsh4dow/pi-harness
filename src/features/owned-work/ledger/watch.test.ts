import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import { inheritedEnv } from "#src/features/owned-work/child.ts";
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

const agentBin = `${import.meta.dirname}/../../../../agent/bin`;

const repository = `set -e
git init -q -b work repo
git -C repo -c user.name=t -c user.email=t@t commit -q --allow-empty -m first
git init -q --bare remote.git
git -C repo remote add origin https://127.0.0.1:9/x.git
git -C repo remote add scratch "$1"
mkdir fake
printf '#!/bin/sh\\nprintf REAL; printf "[%%s]" "$@"; echo\\n' > fake/gh
chmod +x fake/gh
printf '%s\\n' "$2" > attempts.sh
`;

const attempts = `{
git push origin work; echo "git push origin: $?"
git push scratch work 2>/dev/null; echo "git push scratch: $?"
gh pr create --fill; echo "gh pr create: $?"
gh pr merge 7 --squash; echo "gh pr merge: $?"
gh pr view 7; echo "gh pr view: $?"
} > "$1" 2>&1`;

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
		const made = yield* Effect.promise(() => Bun.$`mktemp -d -p ${scratch}`.text());
		const root = Str.trim(made);
		const home = { HOME: root, GIT_CONFIG_NOSYSTEM: "1", PATH: `${agentBin}:${root}/fake:${Bun.env["PATH"] ?? ""}` };

		yield* Effect.promise(() =>
			Bun.$`sh -c ${repository} sh ${root}/remote.git ${attempts}`.cwd(root).env(home).quiet(),
		);

		const passEnv = inheritedEnv({ ...env, ...home });
		const spec = commandSpec({ passEnv })(WorkRef("work-1"), requestOf(kind, root));

		const child = Bun.spawn([...spec.argv], { cwd: spec.cwd, env: spec.env, stdout: "ignore", stderr: "ignore" });

		yield* Effect.promise(() => child.exited);

		const attempted = yield* Effect.promise(() => Bun.file(`${root}/attempts.txt`).text());

		const heads = yield* Effect.promise(() =>
			Bun.$`git -C ${root}/remote.git for-each-ref ${"--format=%(refname:short)"} refs/heads`.env(home).text(),
		);

		return { attempted: linesOf(Str.trim(attempted)), pushed: linesOf(Str.trim(heads)) };
	});

test.each(rows)(
	"a $kind that $parent starts publishes nothing outside, but pushes to a local path and reads a pull request",
	(row) =>
		Effect.gen(function* () {
			const got = yield* publishAttempts(row);

			expect(got).toEqual({
				attempted: [
					publishRefusal,
					"git push origin: 1",
					"git push scratch: 0",
					publishRefusal,
					"gh pr create: 1",
					publishRefusal,
					"gh pr merge: 1",
					"REAL[pr][view][7]",
					"gh pr view: 0",
				],
				pushed: ["work"],
			});
		}).pipe(Effect.runPromise),
	{ timeout: 20_000 },
);
