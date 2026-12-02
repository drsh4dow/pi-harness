import { expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import type { PiCli } from "#src/client/pi/index.ts";
import type { Standing } from "#src/features/phi/index.ts";
import { atLevel, type Brief, type ChildRole, childExtensions, launch, selfFromEnv, withAgentBin } from "./child.ts";

const binRows = [
	{
		name: "a PATH without the agent's bin folder gets it first",
		path: "/usr/bin:/bin",
		expect: "/a/agent/bin:/usr/bin:/bin",
	},
	{
		name: "a PATH that holds the agent's bin folder later gets it first, once",
		path: "/usr/bin:/a/agent/bin:/bin",
		expect: "/a/agent/bin:/usr/bin:/bin",
	},
	{ name: "no PATH becomes the agent's bin folder alone", path: undefined, expect: "/a/agent/bin" },
];

test.each(binRows)("$name", (row) => {
	const env: Readonly<Record<string, string | undefined>> = withAgentBin("/a/agent")({
		HOME: "/h",
		PATH: row.path,
	});

	expect(env).toEqual({ HOME: "/h", PATH: row.expect });
});

const envRows: ReadonlyArray<{
	name: string;
	env: Readonly<Record<string, string>>;
	reads: { role: ChildRole; level: number } | undefined;
}> = [
	{
		name: "an owner's env runs at its level as an owner",
		env: atLevel({ level: 2, role: "owner" }).env,
		reads: { role: "owner", level: 2 },
	},
	{
		name: "a leaf's env runs at its level as a leaf, down to level 4",
		env: atLevel({ level: 4, role: "leaf" }).env,
		reads: { role: "leaf", level: 4 },
	},
	{ name: "an env at level 1 is refused", env: atLevel({ level: 1, role: "owner" }).env, reads: undefined },
	{ name: "an owner's env at level 4 is refused", env: atLevel({ level: 4, role: "owner" }).env, reads: undefined },
	{ name: "a leaf's env at level 5 is refused", env: atLevel({ level: 5, role: "leaf" }).env, reads: undefined },
	{ name: "an env with a level and no role is refused", env: { PI_OWNED_WORK_LEVEL: "2" }, reads: undefined },
	{
		name: "an env with the root's role is refused",
		env: { PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_ROLE: "root" },
		reads: undefined,
	},
];

test.each(envRows)("$name", (row) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const self = yield* Effect.option(selfFromEnv({ ...row.env, PI_OWNED_WORK_SLICE: "s" }));

			expect(
				self.pipe(
					Option.map(({ role, level }) => ({ role, level })),
					Option.getOrUndefined,
				),
			).toEqual(row.reads);
		}),
	),
);

test("every child extension is an entrypoint pi can load", () => {
	for (const entry of childExtensions) {
		expect(Bun.file(entry).size).toBeGreaterThan(0);
	}
});

const unstagedCli: (typeof PiCli)["Service"] = {
	launch: () => Effect.succeed(["pi"] as const),
	unstage: () => Effect.void,
	release: Effect.void,
	adopt: () => Effect.void,
};

const leafWith = (lineage: Standing): Brief => ({
	name: "scout",
	role: "leaf",
	model: { provider: "ent", id: "claude-opus-5-5" },
	message: "Read it.",
	goal: "Cap the retries.",
	thinking: Option.none(),
	readOnly: false,
	state: Option.none(),
	facts: Option.none(),
	destinationFile: Option.none(),
	sharedDocuments: [],
	instructions: Option.none(),
	lineage,
});

const standingLaunched = (passEnv: Readonly<Record<string, string>>, lineage: Standing) =>
	Effect.map(
		launch(unstagedCli)({
			brief: leafWith(lineage),
			level: 2,
			childSession: { id: "c", cwd: "/", dir: "/d" },
			passEnv,
		}),
		({ env }) => env["PHI_STANDING"],
	);

test("a launch never loosens an inherited PHI_STANDING: held stays held under an open brief, and with none inherited the brief's routing is written", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const underHeld = yield* standingLaunched({ PATH: "/bin", PHI_STANDING: "held" }, "open");
			const fromBrief = yield* standingLaunched({ PATH: "/bin" }, "routing");

			expect({ underHeld, fromBrief }).toEqual({ underHeld: "held", fromBrief: "routing" });
		}),
	));
