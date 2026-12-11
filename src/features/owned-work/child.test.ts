import { afterAll, expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import { AgySession, agySessionInPi } from "#src/client/agy/index.ts";
import { PiCli, piCliLayer, readBriefFile } from "#src/client/pi/index.ts";
import { type ChildRole, atLevel, childExtensions, inheritedEnv, launch, selfFromEnv, withAgentBin } from "./child.ts";
import type { Brief } from "./work.ts";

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

test("a child inherits its starter's env without the unset variables, the terminal's and the owned-work ones", () => {
	const env = inheritedEnv({
		HOME: "/h",
		EDITOR: undefined,
		HC_TERMINAL_ID: "t1",
		PI_OWNED_WORK_ROLE: "root",
	});

	expect(env).toEqual({ HOME: "/h" });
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

const levelsSeen = [{}, { PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_SLICE: "s" }];

const rolesSeen = [{}, ...Arr.map(["root", "owner", "leaf"], (role) => ({ PI_OWNED_WORK_ROLE: role }))];

const socketsSeen = [{}, { PI_OWNED_WORK_SOCK: "/x" }];

const envsSeen = Arr.flatMap(levelsSeen, (level) =>
	Arr.flatMap(rolesSeen, (role) => Arr.map(socketsSeen, (socket) => ({ ...level, ...role, ...socket }))),
);

test.each(envsSeen)("owned work and the agy extension agree whether %o is a root pi", (env) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const self = yield* Effect.option(selfFromEnv(env));
			const agyRoot = Option.exists(agySessionInPi(env), AgySession.guards.Root);

			expect(agyRoot).toBe(Option.exists(self, ({ role }) => role === "root"));
		}),
	),
);

test("every child extension is an entrypoint pi can load", () => {
	for (const entry of childExtensions) {
		expect(Bun.file(entry).size).toBeGreaterThan(0);
	}
});

const scratch = scratchFolder("owned-work-child");

const leafOn = (provider: string, fields: Partial<Extract<Brief, { role: "leaf" }>> = {}): Brief => ({
	name: "scout",
	role: "leaf",
	message: "Review it.",
	model: { provider, id: "gemini-4-neon" },
	thinking: Option.some("xhigh"),
	readOnly: false,
	goal: "Cap the retries.",
	state: Option.none(),
	facts: Option.none(),
	destinationFile: Option.none(),
	sharedDocuments: [],
	instructions: Option.none(),
	...fields,
});

const runtime = ManagedRuntime.make(piCliLayer([]).pipe(Layer.provideMerge(NodeServices.layer)));

afterAll(() => runtime.dispose());

const launchedEnv = (brief: Brief) =>
	Effect.gen(function* () {
		const pi = yield* PiCli;
		const childSession = { id: "child", cwd: "/", dir: `${scratch}/${brief.name}` };
		const spec = yield* launch(pi)({ brief, level: 2, childSession, passEnv: { HOME: "/h" } });

		return Rec.filter(
			spec.env,
			(_value, key) => Str.startsWith("PI_OWNED_WORK_")(key) && key !== "PI_OWNED_WORK_LEVEL",
		);
	});

const agyEnv = (name: string, agent: string) => ({
	PI_OWNED_WORK_ROLE: "leaf",
	PI_OWNED_WORK_BRIEF: `${scratch}/${name}/child.brief.json`,
	PI_OWNED_WORK_AGY_AGENT: agent,
	PI_OWNED_WORK_AGY_LOG: `${scratch}/${name}/child.agy.log`,
});

const review = { repo: "o/r", number: 9, head: "h9", patchId: "p" };

test.each([
	{
		name: "a writable leaf on antigravity starts as pi-leaf, with its staged brief and agy log beside its child session",
		brief: leafOn("antigravity", { name: "writer" }),
		env: agyEnv("writer", "pi-leaf"),
	},
	{
		name: "a read-only leaf on antigravity starts as pi-read-only",
		brief: leafOn("antigravity", { name: "reader", readOnly: true }),
		env: agyEnv("reader", "pi-read-only"),
	},
	{
		name: "a leaf on antigravity that reviews a PR starts as pi-read-only",
		brief: leafOn("antigravity", { name: "verifier", review }),
		env: agyEnv("verifier", "pi-read-only"),
	},
	{
		name: "a leaf on antigravity allowed to publish starts as pi-leaf with PI_OWNED_WORK_PUBLISH",
		brief: leafOn("antigravity", { name: "pusher", allowPublish: true }),
		env: { ...agyEnv("pusher", "pi-leaf"), PI_OWNED_WORK_PUBLISH: "1" },
	},
	{
		name: "a leaf on google-ai-ultra gets no agy variables",
		brief: leafOn("google-ai-ultra", { name: "direct" }),
		env: { PI_OWNED_WORK_ROLE: "leaf" },
	},
])("$name", ({ brief, env }) =>
	runtime.runPromise(
		Effect.gen(function* () {
			const got = yield* launchedEnv(brief);

			expect(got).toEqual(env);
		}),
	),
);

test("the brief file an ACP leaf's env names is the brief its launch staged", () =>
	runtime.runPromise(
		Effect.gen(function* () {
			const pi = yield* PiCli;
			const brief = leafOn("antigravity", { name: "staged" });
			const childSession = { id: "child", cwd: "/", dir: `${scratch}/staged` };
			const spec = yield* launch(pi)({ brief, level: 2, childSession, passEnv: {} });
			const staged = yield* readBriefFile(spec.env["PI_OWNED_WORK_BRIEF"] ?? "");

			expect({ role: staged.role, goal: staged.goal }).toEqual({ role: "leaf", goal: "Cap the retries." });
		}),
	));
