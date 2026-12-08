import { afterAll, expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { inheritedEnv } from "#src/features/owned-work/child.ts";
import { StartRequest, WorkRef } from "#src/features/owned-work/work.ts";
import { publishAllowed, publishRefusal } from "#src/features/publish-gate/index.ts";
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

const scratch = `${Bun.env["TMPDIR"] ?? "/tmp"}/watch-publish-test-${String(process.pid)}`;

const agentBin = `${import.meta.dirname}/../../../../agent/bin`;

const repository = `set -e
git init -q -b work repo
git -C repo -c user.name=t -c user.email=t@t commit -q --allow-empty -m first
git init -q --bare remote.git
git -C repo remote add origin "$1"
`;

interface PushRow {
	readonly parent: string;
	readonly env: Readonly<Record<string, string>>;
	readonly origin: "local" | "url";
	readonly expect: { readonly code: number; readonly refused: boolean; readonly pushed: Array<string> };
}

const leaf = { PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_ROLE: "leaf", PI_OWNED_WORK_SLICE: "pi-ow-test" };

const pushed = { code: 0, refused: false, pushed: ["work"] };

const pushRows: ReadonlyArray<PushRow> = [
	{ parent: "a root", env: {}, origin: "local", expect: pushed },
	{
		parent: "a leaf whose brief allows publishing",
		env: { ...leaf, PI_OWNED_WORK_PUBLISH: "1" },
		origin: "local",
		expect: pushed,
	},
	{
		parent: "a leaf whose brief does not allow publishing",
		env: leaf,
		origin: "url",
		expect: { code: 1, refused: true, pushed: [] },
	},
];

const watchPush = (row: PushRow) =>
	Effect.gen(function* () {
		yield* Effect.promise(() => Bun.$`mkdir -p ${scratch}`.quiet());

		const made = yield* Effect.promise(() => Bun.$`mktemp -d -p ${scratch}`.text());
		const root = Str.trim(made);
		const home = { HOME: root, GIT_CONFIG_NOSYSTEM: "1", PATH: `${agentBin}:${Bun.env["PATH"] ?? ""}` };
		const origin = row.origin === "local" ? `${root}/remote.git` : "https://127.0.0.1:9/x.git";

		yield* Effect.promise(() => Bun.$`sh -c ${repository} sh ${origin}`.cwd(root).env(home).quiet());

		const request = {
			...StartRequest.Watch({
				name: "push",
				command: "git push origin work",
				deadline: Option.none(),
				log: `${root}/push.log`,
			}),
			startTime: "10:00:00",
		};

		const passEnv = inheritedEnv({ ...row.env, ...home });

		const spec = commandSpec({ cwd: `${root}/repo`, passEnv, allowPublish: publishAllowed(row.env) })(
			WorkRef("watch-1"),
			request,
		);

		const child = Bun.spawn([...spec.argv], { cwd: spec.cwd, env: spec.env, stdout: "ignore", stderr: "ignore" });
		const code = yield* Effect.promise(() => child.exited);
		const log = yield* Effect.promise(() => Bun.file(request.log).text());

		const heads = yield* Effect.promise(() =>
			Bun.$`git -C ${root}/remote.git for-each-ref ${"--format=%(refname:short)"} refs/heads`.env(home).text(),
		);

		return {
			code,
			refused: Str.includes(publishRefusal)(log),
			pushed: Arr.filter(Str.split(Str.trim(heads), "\n"), Str.isNonEmpty),
		};
	});

test.each(pushRows)("a watch that $parent starts runs git push with its parent's right to publish", (row) =>
	Effect.runPromise(
		Effect.map(watchPush(row), (got) => {
			expect(got).toEqual(row.expect);
		}),
	),
);

afterAll(() => Effect.runPromise(Effect.promise(() => Bun.$`rm -rf ${scratch}`.quiet())));
