import { afterAll, expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { scratchFolder, spawned } from "#devtools/testing/index.ts";
import { AgySession, agySessionInPi } from "#src/client/agy/index.ts";
import { PiCli, piCliLayer, readBriefFile, stageAgyContext } from "#src/client/pi/index.ts";
import { agyPromptOf, version } from "#src/features/prompt/index.ts";
import { atLevel, childExtensions, inheritedEnv, launch, selfFromEnv, withAgentBin } from "./child.ts";
import { agentFolderEnv } from "./index.ts";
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
	{
		name: "a PATH that holds the agent's bin folder behind system folders gets it first, once",
		path: "/fake/sbin:/fake/bin:/a/agent/bin",
		expect: "/a/agent/bin:/fake/sbin:/fake/bin",
	},
	{
		name: "a PATH that holds the agent's bin folder with a trailing slash behind system folders gets it first, once",
		path: "/fake/sbin:/fake/bin:/a/agent/bin/",
		expect: "/a/agent/bin:/fake/sbin:/fake/bin",
	},
	{ name: "no PATH becomes the agent's bin folder alone", path: undefined, expect: "/a/agent/bin" },
	{ name: "an empty PATH becomes the agent's bin folder alone", path: "", expect: "/a/agent/bin" },
];

test.each(binRows)("$name", (row) => {
	const env: Readonly<Record<string, string | undefined>> = withAgentBin("/a/agent")({
		HOME: "/h",
		PATH: row.path,
	});

	expect(env).toEqual({ HOME: "/h", PATH: row.expect });
});

test("an agent folder with a trailing slash puts its bin folder first, once", () => {
	const env = withAgentBin("/a/agent/")({ PATH: "/fake/bin:/a/agent/bin" });

	expect(env).toEqual({ PATH: "/a/agent/bin:/fake/bin" });
});

const startsEntry = `
import { userInfo } from "node:os";
import { agentFolderEnv } from "${import.meta.dirname}/index.ts";

const [cwd] = process.argv.slice(1);

console.log(JSON.stringify({ account: userInfo().homedir, started: agentFolderEnv({ env: process.env, cwd, owner: { pid: 42, uid: 1000 } }) }));
`;

const rootAt42 = { PI_OWNED_WORK_ROLE: "root", PI_OWNED_WORK_SOCK: "/tmp/pi-ow-1000/pi-ow-42.sock" };

const Started = Schema.Struct({
	account: Schema.String,
	started: Schema.Struct({ agentDir: Schema.String, env: Schema.Record(Schema.String, Schema.String) }),
});

const decodeStarted = Schema.decodeUnknownEffect(Schema.fromJsonString(Started));

const startedIn = (env: Readonly<Record<string, string>>, cwd: string) =>
	Effect.gen(function* () {
		const { stdout, stderr, code } = yield* spawned({ command: [process.execPath, "-e", startsEntry, cwd], env });

		return code === 0 ? yield* decodeStarted(stdout) : yield* Effect.die(stderr);
	});

test.each([
	{
		name: "a relative PI_CODING_AGENT_DIR resolves against cwd and updates PATH and PI_CODING_AGENT_DIR",
		env: { HOME: "/h", PATH: "/fake/bin:../agent/bin", PI_CODING_AGENT_DIR: "../agent" },
		cwd: "/a/b/sub",
		expect: () => ({
			agentDir: "/a/b/agent",
			env: { PATH: "/a/b/agent/bin:/fake/bin:../agent/bin", PI_CODING_AGENT_DIR: "/a/b/agent" },
		}),
	},
	{
		name: "a tilde PI_CODING_AGENT_DIR expands against HOME and updates PATH and PI_CODING_AGENT_DIR",
		env: { HOME: "/h", PATH: "/fake/bin", PI_CODING_AGENT_DIR: "~/custom-agent" },
		cwd: "/a/b",
		expect: () => ({
			agentDir: "/h/custom-agent",
			env: { PATH: "/h/custom-agent/bin:/fake/bin", PI_CODING_AGENT_DIR: "/h/custom-agent" },
		}),
	},
	{
		name: "a tilde PI_CODING_AGENT_DIR without HOME expands against the account's home",
		env: { PATH: "/fake/bin", PI_CODING_AGENT_DIR: "~/custom-agent" },
		cwd: "/a/b",
		expect: (account: string) => ({
			agentDir: `${account}/custom-agent`,
			env: { PATH: `${account}/custom-agent/bin:/fake/bin`, PI_CODING_AGENT_DIR: `${account}/custom-agent` },
		}),
	},
	{
		name: "a bare tilde PI_CODING_AGENT_DIR without HOME is the account's home",
		env: { PATH: "/fake/bin", PI_CODING_AGENT_DIR: "~" },
		cwd: "/a/b",
		expect: (account: string) => ({
			agentDir: account,
			env: { PATH: `${account}/bin:/fake/bin`, PI_CODING_AGENT_DIR: account },
		}),
	},
	{
		name: "a file URL PI_CODING_AGENT_DIR becomes its decoded path",
		env: { HOME: "/h", PATH: "/fake/bin", PI_CODING_AGENT_DIR: "file:///srv/my%20agent" },
		cwd: "/a/b",
		expect: () => ({
			agentDir: "/srv/my agent",
			env: { PATH: "/srv/my agent/bin:/fake/bin", PI_CODING_AGENT_DIR: "/srv/my agent" },
		}),
	},
	{
		name: "an empty PI_CODING_AGENT_DIR falls back to HOME's agent folder and leaves PI_CODING_AGENT_DIR out",
		env: { HOME: "/h", PATH: "/fake/bin:/h/.pi/agent/bin/", PI_CODING_AGENT_DIR: "" },
		cwd: "/a/b",
		expect: () => ({ agentDir: "/h/.pi/agent", env: { PATH: "/h/.pi/agent/bin:/fake/bin" } }),
	},
	{
		name: "an unset PI_CODING_AGENT_DIR falls back to HOME's agent folder and leaves PI_CODING_AGENT_DIR out",
		env: { HOME: "/h", PATH: "/fake/bin:/h/.pi/agent/bin" },
		cwd: "/a/b",
		expect: () => ({ agentDir: "/h/.pi/agent", env: { PATH: "/h/.pi/agent/bin:/fake/bin" } }),
	},
	{
		name: "an unset PI_CODING_AGENT_DIR without HOME falls back to the account's agent folder",
		env: { PATH: "/fake/bin" },
		cwd: "/a/b",
		expect: (account: string) => ({
			agentDir: `${account}/.pi/agent`,
			env: { PATH: `${account}/.pi/agent/bin:/fake/bin` },
		}),
	},
])("$name", (row) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { account, started } = yield* startedIn(row.env, row.cwd);
			const expected = row.expect(account);

			expect(started).toEqual({ ...expected, env: { ...expected.env, ...rootAt42 } });
		}),
	),
);

const sockOf42 = "/run/user/1000/pi-ow-42.sock";

const parentSock = "/run/user/1000/pi-ow-7.sock";

const parentRoot = { PI_OWNED_WORK_ROLE: "root", PI_OWNED_WORK_SOCK: parentSock };

const roots = [
	{ name: "a clean native root", env: { HOME: "/h" } },
	{ name: "a draft tab", env: { HOME: "/h", PI_OWNED_WORK_DRAFT: "draft text" } },
	{ name: "a reload of a stamped root", env: { PI_OWNED_WORK_ROLE: "root", PI_OWNED_WORK_SOCK: sockOf42 } },
	{ name: "a pi started under another root", env: parentRoot },
	{ name: "a draft tab started under another root", env: { ...parentRoot, PI_OWNED_WORK_DRAFT: "d" } },
];

const ownedWorkOf = (env: Readonly<Record<string, string>>) => {
	const started = agentFolderEnv({
		env: { XDG_RUNTIME_DIR: "/run/user/1000", ...env },
		cwd: "/a/b",
		owner: { pid: 42, uid: 1000 },
	});

	const stamped: Readonly<Record<string, string>> = started.env;

	return Rec.filter(stamped, (_value, key) => Str.startsWith("PI_OWNED_WORK_")(key));
};

test.each(roots)("$name is stamped as a root whose socket is its own pi's", ({ env }) => {
	expect(ownedWorkOf(env)).toEqual({ PI_OWNED_WORK_ROLE: "root", PI_OWNED_WORK_SOCK: sockOf42 });
});

test("a root started with no owner given gets the socket of the process that runs it", () => {
	const started = agentFolderEnv({ env: { XDG_RUNTIME_DIR: "/run/user/1000" }, cwd: "/a/b" });

	expect(started.env).toMatchObject({ PI_OWNED_WORK_SOCK: `/run/user/1000/pi-ow-${String(process.pid)}.sock` });
});

const level2 = { PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_SLICE: "pi-ow-1" };

const notRoots = [
	{ name: "a legacy direct owner", env: { ...level2, PI_OWNED_WORK_ROLE: "owner" } },
	{ name: "a direct worker", env: { ...level2, PI_OWNED_WORK_ROLE: "worker" } },
	{
		name: "an ACP worker with a socket",
		env: { ...level2, PI_OWNED_WORK_ROLE: "worker", PI_OWNED_WORK_SOCK: parentSock },
	},
	{ name: "a watch or serve", env: { PI_OWNED_WORK_ROLE: "worker", PI_OWNED_WORK_LEVEL: "3" } },
	{
		name: "an ACP worker",
		env: { PI_OWNED_WORK_ROLE: "worker", PI_OWNED_WORK_BRIEF: "/s/b.json", PI_OWNED_WORK_AGY_AGENT: "pi-worker" },
	},
	{ name: "a worker with a publish grant", env: { PI_OWNED_WORK_ROLE: "worker", PI_OWNED_WORK_PUBLISH: "1" } },
	{ name: "a root with a level", env: { ...parentRoot, PI_OWNED_WORK_LEVEL: "2" } },
	{ name: "a root with a slice", env: { ...parentRoot, PI_OWNED_WORK_SLICE: "s" } },
	{ name: "a root with a brief", env: { ...parentRoot, PI_OWNED_WORK_BRIEF: "/b" } },
	{ name: "a root with an agy log", env: { ...parentRoot, PI_OWNED_WORK_AGY_LOG: "/l" } },
	{ name: "a root with an unknown owned-work variable", env: { ...parentRoot, PI_OWNED_WORK_NEW: "x" } },
	{ name: "a root role without a socket", env: { PI_OWNED_WORK_ROLE: "root" } },
	{ name: "a root role with an empty socket", env: { PI_OWNED_WORK_ROLE: "root", PI_OWNED_WORK_SOCK: "" } },
	{ name: "a root role with a blank socket", env: { PI_OWNED_WORK_ROLE: "root", PI_OWNED_WORK_SOCK: " " } },
	{ name: "a socket without a role", env: { PI_OWNED_WORK_SOCK: parentSock } },
	{ name: "an owner role alone", env: { PI_OWNED_WORK_ROLE: "owner" } },
	{ name: "a worker role alone", env: { PI_OWNED_WORK_ROLE: "worker" } },
	{ name: "an empty role", env: { PI_OWNED_WORK_ROLE: "" } },
	{ name: "an unknown role with a socket", env: { PI_OWNED_WORK_ROLE: "other", PI_OWNED_WORK_SOCK: parentSock } },
	{ name: "a level alone", env: { PI_OWNED_WORK_LEVEL: "2" } },
	{ name: "an unknown owned-work variable alone", env: { PI_OWNED_WORK_NEW: "x" } },
];

test.each(notRoots)("$name is never stamped, and keeps the owned-work variables it has", ({ env }) => {
	expect(ownedWorkOf(env)).toEqual({});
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

const workerEnv = { ...atLevel(2).env, PI_OWNED_WORK_SLICE: "s", PI_OWNED_WORK_BRIEF: "/d/brief" };

test.each([2, 3] as const)("the worker at level %i knows its slice", (level) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const self = yield* selfFromEnv({ ...workerEnv, ...atLevel(level).env });

			expect(self).toMatchObject({ role: "worker", level, slice: "s" });
		}),
	),
);

test.each([
	...Arr.map(["1", "2.5", "4", "5", "", undefined], (level) => ({ ...workerEnv, PI_OWNED_WORK_LEVEL: level })),
	...Arr.map(["root", "owner", "leaf", "", undefined], (role) => ({ ...workerEnv, PI_OWNED_WORK_ROLE: role })),
	{ ...workerEnv, PI_OWNED_WORK_SLICE: "" },
	{ ...workerEnv, PI_OWNED_WORK_BRIEF: "" },
	{ PI_OWNED_WORK_BRIEF: "/d/brief" },
	{ PI_OWNED_WORK_SLICE: "s" },
	atLevel(3).env,
])("a malformed or incomplete worker never becomes the primary: %o", (env) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const self = yield* Effect.option(selfFromEnv(env));

			expect(self).toEqual(Option.none());
		}),
	),
);

const levelsSeen = [{}, { PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_SLICE: "s" }];

const rolesSeen = [{}, ...Arr.map(["root", "worker", "owner", "leaf"], (role) => ({ PI_OWNED_WORK_ROLE: role }))];

const socketsSeen = [{}, { PI_OWNED_WORK_SOCK: "/x" }];

const envsSeen = Arr.flatMap(levelsSeen, (level) =>
	Arr.flatMap(rolesSeen, (role) => Arr.map(socketsSeen, (socket) => ({ ...level, ...role, ...socket }))),
);

test.each(envsSeen)("the agy extension takes %o as a root pi only when owned work does", (env) =>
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

const workerOn = (provider: string, fields: Partial<Brief>): Brief => ({
	model: { provider, id: "gemini-4-neon" },
	thinking: Option.some("xhigh"),
	readOnly: false,
	instructions: Option.none(),
	name: "scout",
	message: "Review it.",
	...fields,
});

const runtime = ManagedRuntime.make(piCliLayer([]).pipe(Layer.provideMerge(NodeServices.layer)));

afterAll(() => runtime.dispose());

const sessionFor = (name: string) => ({ id: "child", cwd: "/", dir: `${scratch}/${name}` });

const launchChild = ({
	brief,
	level = 2,
	ref = "delegate-1",
	passEnv = {},
}: {
	readonly brief: Brief;
	readonly level?: 2 | 3;
	readonly ref?: string;
	readonly passEnv?: Readonly<Record<string, string>>;
}) => Effect.flatMap(PiCli, (pi) => launch(pi)({ brief, level, childSession: sessionFor(brief.name), ref, passEnv }));

const launchedEnv = (brief: Brief) =>
	Effect.map(launchChild({ brief, passEnv: { HOME: "/h" } }), (spec) =>
		Rec.filter(spec.env, (_value, key) => Str.startsWith("PI_OWNED_WORK_")(key) && key !== "PI_OWNED_WORK_LEVEL"),
	);

const briefOf = (name: string, ref = "delegate-1") => `${scratch}/${name}/child.${ref}.brief.json`;

const agyEnv = (name: string, agent: string) => ({
	PI_OWNED_WORK_ROLE: "worker",
	PI_OWNED_WORK_BRIEF: briefOf(name),
	PI_OWNED_WORK_AGY_AGENT: agent,
	PI_OWNED_WORK_AGY_LOG: `${scratch}/${name}/child.agy.log`,
});

test.each([
	{
		name: "a writable worker on antigravity starts as pi-worker, with its staged brief and agy log beside its child session",
		brief: workerOn("antigravity", { name: "writer" }),
		env: agyEnv("writer", "pi-worker"),
	},
	{
		name: "a read-only worker on antigravity starts as pi-read-only",
		brief: workerOn("antigravity", { name: "reader", readOnly: true }),
		env: agyEnv("reader", "pi-read-only"),
	},
	{
		name: "a worker on antigravity whose older brief still says allowPublish starts as pi-worker with no PI_OWNED_WORK_PUBLISH",
		brief: Object.assign(workerOn("antigravity", { name: "pusher" }), { allowPublish: true }),
		env: agyEnv("pusher", "pi-worker"),
	},
	{
		name: "a worker on google-ai-ultra gets its staged brief and no agy variables",
		brief: workerOn("google-ai-ultra", { name: "direct" }),
		env: { PI_OWNED_WORK_ROLE: "worker", PI_OWNED_WORK_BRIEF: briefOf("direct") },
	},
])("$name", ({ brief, env }) =>
	runtime.runPromise(
		Effect.gen(function* () {
			const got = yield* launchedEnv(brief);

			expect(got).toEqual(env);
		}),
	),
);

test("the brief file an ACP worker's env names is the brief its launch staged", () =>
	runtime.runPromise(
		Effect.gen(function* () {
			const spec = yield* launchChild({ brief: workerOn("antigravity", { name: "staged" }) });
			const staged = yield* readBriefFile(spec.env["PI_OWNED_WORK_BRIEF"] ?? "");

			expect(staged).toEqual({
				model: { provider: "antigravity", id: "gemini-4-neon" },
				thinking: Option.some("xhigh"),
				readOnly: false,
				instructions: Option.none(),
			});
		}),
	));

const staleOwnedWork = {
	HOME: "/h",
	HC_TERMINAL_ID: "t1",
	HC_TERMINAL_SOCKET: "/run/hc.sock",
	PI_OWNED_WORK_LEVEL: "2",
	PI_OWNED_WORK_ROLE: "owner",
	PI_OWNED_WORK_SLICE: "pi-ow-root",
	PI_OWNED_WORK_SOCK: "/run/user/1000/pi-ow-42.sock",
	PI_OWNED_WORK_AGY_AGENT: "pi-owner",
	PI_OWNED_WORK_AGY_LOG: "/d/owner.agy.log",
	PI_OWNED_WORK_BRIEF: "/d/owner.brief.json",
	PI_OWNED_WORK_PUBLISH: "1",
};

test.each([
	{
		name: "an ACP worker's level-2 env, from a parent env with a stale socket, log, brief, agent and grant",
		brief: workerOn("antigravity", { name: "stale-worker" }),
		level: 2,
		env: { HOME: "/h", PI_OWNED_WORK_LEVEL: "2", ...agyEnv("stale-worker", "pi-worker") },
	},
	{
		name: "a direct worker's level-3 env, from an ACP worker's env",
		brief: workerOn("ultra-a", { name: "stale-leaf" }),
		level: 3,
		env: {
			HOME: "/h",
			PI_OWNED_WORK_BRIEF: briefOf("stale-leaf"),
			PI_OWNED_WORK_LEVEL: "3",
			PI_OWNED_WORK_ROLE: "worker",
		},
	},
] as const)("$name keeps none of the inherited terminal or owned-work variables", ({ brief, level, env }) =>
	runtime.runPromise(
		Effect.gen(function* () {
			const spec = yield* launchChild({ brief, level, passEnv: inheritedEnv(staleOwnedWork) });

			expect(spec.env).toEqual(env);
		}),
	),
);

const agentDir = `${scratch}/agent`;

const agyWorkerPrompt = (env: Readonly<Record<string, string>>) =>
	agyPromptOf({ agentDir, cwd: "/", env: { ...env, PI_OWNED_WORK_SLICE: "s" }, role: "worker" });

test("each launch of one ACP worker session hands agy-hook its own brief, and unstaging the first launch leaves the second's prompt whole", () =>
	runtime.runPromise(
		Effect.gen(function* () {
			const pi = yield* PiCli;
			const childSession = sessionFor("relaunched");
			const first = workerOn("antigravity", { name: "relaunched" });
			const second = { ...first, instructions: Option.some({ file: "/p", text: "Cap the retries at three." }) };

			const stage = (ref: string) => {
				const brief = briefOf("relaunched", ref);

				return stageAgyContext(brief, {
					cwd: "/",
					role: "worker",
					level: 2,
					readOnly: false,
					brief,
					preamble: `Worker ${ref}.\n\n${version}`,
					skillRefs: [],
				});
			};

			const firstSpec = yield* launchChild({ brief: first, ref: "delegate-1" });
			const secondSpec = yield* launchChild({ brief: second, ref: "delegate-2" });

			yield* stage("delegate-1");
			yield* stage("delegate-2");
			yield* pi.unstage({ dir: childSession.dir, id: childSession.id, ref: "delegate-1" });

			const firstPrompt = yield* Effect.flip(agyWorkerPrompt(firstSpec.env));
			const { prompt: secondPrompt } = yield* agyWorkerPrompt(secondSpec.env);

			expect({
				briefs: [firstSpec.env["PI_OWNED_WORK_BRIEF"], secondSpec.env["PI_OWNED_WORK_BRIEF"]],
				first: firstPrompt._tag,
				second: Str.startsWith("Worker delegate-2.")(secondPrompt),
				profile: Str.includes("Cap the retries at three.")(secondPrompt),
			}).toEqual({
				briefs: [briefOf("relaunched", "delegate-1"), briefOf("relaunched", "delegate-2")],
				first: "BriefUnreadable",
				second: true,
				profile: false,
			});
		}),
	));
