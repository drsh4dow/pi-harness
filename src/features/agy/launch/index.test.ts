import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { scratchFolder, spawned } from "#devtools/testing/index.ts";
import {
	AgySession,
	PI_OWNED_WORK_AGY_AGENT,
	PI_OWNED_WORK_AGY_LOG,
	agySessionInAgy,
	pluginFiles,
} from "#src/client/agy/index.ts";
import { PI_OWNED_WORK_SOCK } from "#src/client/control-socket/index.ts";
import { agyLaunch } from "./index.ts";

const scratch = scratchFolder("agy-launch");

const entry = `${import.meta.dirname}/../../../../agent/extensions/agy/index.ts`;

const loadsEntry = `
import { discoverAndLoadExtensions } from "@earendil-works/pi-coding-agent";

const [entry, cwd, agentDir] = process.argv.slice(1);
const { extensions, errors, runtime } = await discoverAndLoadExtensions([entry], cwd, agentDir);
const [extension] = extensions;

console.log(JSON.stringify({
	errors,
	providers: [
		...runtime.pendingProviderRegistrations.map(({ name }) => name),
		...runtime.pendingNativeProviderRegistrations.map(({ provider }) => provider.id),
	],
	events: [...extension.handlers.keys()],
	commands: [...extension.commands.keys()],
}));
`;

const Loaded = Schema.Struct({
	errors: Schema.Array(Schema.Unknown),
	providers: Schema.Array(Schema.String),
	events: Schema.Array(Schema.String),
	commands: Schema.Array(Schema.String),
});

const decodeLoaded = Schema.decodeUnknownEffect(Schema.fromJsonString(Loaded));

const loadedUnder = (name: string, env: Readonly<Record<string, string>>) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const world = `${scratch}/${name}`;

		yield* fs.makeDirectory(`${world}/agent`, { recursive: true });

		const { stdout, stderr, code } = yield* spawned({
			command: [process.execPath, "-e", loadsEntry, entry, world, `${world}/agent`],
			env: { HOME: world, XDG_CACHE_HOME: `${world}/cache`, PI_CODING_AGENT_DIR: `${world}/agent`, ...env },
		});

		const loaded = code === 0 ? yield* decodeLoaded(stdout) : yield* Effect.die(stderr);
		const cacheWritten = yield* fs.exists(`${world}/cache/pi-agent`);

		return { ...loaded, cacheWritten };
	});

const pi = `${import.meta.dirname}/../../../../node_modules/.bin/pi`;
const prompt = `${import.meta.dirname}/../../../../agent/extensions/prompt/index.ts`;

test.each([
	{ name: "before any turn", input: "/agy mode", extensions: [entry] },
	{ name: "before prompt", input: "hello", extensions: [entry, prompt] },
	{ name: "after prompt", input: "hello", extensions: [prompt, entry] },
])("agy receives only Pi's selected skills without native readers when loaded $name", ({ name, input, extensions }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const home = `${scratch}/${name}`;
			const skill = `${home}/local.md`;

			yield* fs.makeDirectory(`${home}/agent`, { recursive: true });
			yield* fs.writeFileString(`${home}/agent/SYSTEM.md`, "Shared instructions.");
			yield* fs.writeFileString(`${home}/agent/primary.md`, "Primary only.");
			yield* fs.writeFileString(`${home}/agent/settings.json`, '{"retry":{"enabled":false}}');
			yield* fs.writeFileString(skill, "---\nname: local\ndescription: Trusted.\n---\nBody.");
			yield* fs.writeFileString(
				`${home}/agy`,
				'#!/bin/sh\nprintf "%s" "$PI_AGY_PRIMARY_SKILLS" > "$HOME/seen"\nexit 1\n',
				{ mode: 0o755 },
			);

			const options = Arr.flatMap(extensions, (file) => ["-e", file]);

			yield* spawned({
				command: [
					pi,
					"--no-session",
					"--no-extensions",
					...options,
					"--tools",
					"edit",
					"--no-skills",
					"--skill",
					skill,
					"--model",
					"antigravity/gemini-4-neon",
					"-p",
					input,
				],
				cwd: home,
				env: {
					HOME: home,
					PATH: `${home}:${Bun.env["PATH"] ?? ""}`,
					PI_OFFLINE: "1",
					PI_CODING_AGENT_DIR: `${home}/agent`,
				},
			});

			const selected = yield* fs.readFileString(`${home}/seen`);
			const decoded = yield* Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))(selected);

			expect(decoded).toMatchObject({ cwd: home, skillRefs: [{ kind: "skill", name: "local", path: skill }] });
			expect(selected).toContain("Trusted.");
			expect(selected).toContain("Shared instructions.");
			expect(selected).toContain("Primary only.");
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);

const workerEnv = {
	PI_OWNED_WORK_LEVEL: "2",
	PI_OWNED_WORK_ROLE: "worker",
	PI_OWNED_WORK_SLICE: "pi-ow-test",
	PI_OWNED_WORK_BRIEF: "/d/w1.delegate-1.brief.json",
};

const agyWorkerEnv = {
	...workerEnv,
	[PI_OWNED_WORK_AGY_AGENT]: "pi-worker",
	[PI_OWNED_WORK_AGY_LOG]: "/d/w1.agy.log",
};

const readOnlyEnv = {
	...agyWorkerEnv,
	PI_OWNED_WORK_LEVEL: "3",
	[PI_OWNED_WORK_AGY_AGENT]: "pi-read-only",
	[PI_OWNED_WORK_AGY_LOG]: "/d/w2.agy.log",
	PI_OWNED_WORK_BRIEF: "/d/w2.delegate-1.brief.json",
};

const silent = { errors: [], providers: [], events: [], commands: [], cacheWritten: false };

test.each([
	{ name: "a worker on another model", env: workerEnv },
	{ name: "a worker with no brief", env: { ...agyWorkerEnv, PI_OWNED_WORK_BRIEF: "" } },
	{ name: "a worker with its parent's socket", env: { ...agyWorkerEnv, [PI_OWNED_WORK_SOCK]: "/run/stale" } },
	{ name: "a pi with a level and no role", env: { PI_OWNED_WORK_LEVEL: "2" } },
])("in $name, the agy extension registers nothing, so /model never offers antigravity", ({ name, env }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const loaded = yield* loadedUnder(name, env);

			expect(loaded).toEqual(silent);
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);

test.each([
	{ name: "the root", env: {} },
	{ name: "a level 2 ACP worker", env: agyWorkerEnv },
	{ name: "a read-only level 3 ACP worker", env: readOnlyEnv },
])(
	"in $name, the agy extension registers the antigravity provider and writes nothing until agy starts",
	({ name, env }) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const { providers, cacheWritten } = yield* loadedUnder(name, env);

				expect({ providers, cacheWritten }).toEqual({ providers: ["antigravity"], cacheWritten: false });
			}).pipe(Effect.provide(NodeServices.layer)),
		),
);

const readOnly = AgySession.cases.Worker.make({ agent: "pi-read-only", logFile: "/d/w2.agy.log" });

const root = AgySession.cases.Root.make({});

const worker = AgySession.cases.Worker.make({ agent: "pi-worker", logFile: "/d/w1.agy.log" });

const rootSession = Option.some({ file: Option.some("/s/--repo--/2026-12-10_r1.jsonl"), id: "r1" });

const launchArgs = ({
	cache,
	agent,
	log,
}: {
	readonly cache: string;
	readonly agent: string;
	readonly log: string;
}) => [
	"acp",
	"--gemini-dir",
	`${cache}/pi-agent/agy/gemini`,
	"--dangerously-skip-permissions",
	"--agent",
	agent,
	"--add-dir",
	`${cache}/pi-agent/agy/skill-mask`,
	"--log-file",
	log,
];

const piSocket = `/run/user/1000/pi-ow-${String(process.pid)}.sock`;

test.each([
	{
		name: "read-only worker",
		session: readOnly,
		agent: "pi-read-only",
		log: "/d/w2.agy.log",
		role: "worker",
		markers: readOnlyEnv,
	},
	{ name: "root", session: root, agent: "pi-root", log: "/s/--repo--/r1.agy.log", role: "root", markers: {} },
	{ name: "worker", session: worker, agent: "pi-worker", log: "/d/w1.agy.log", role: "worker", markers: agyWorkerEnv },
])(
	"the $name's launch writes the isolated plugin and starts agy as $agent with the skill mask, the agent's bin and its own Pi's socket",
	({ name, session, agent, log, role, markers }) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const world = `${scratch}/launch-${name}`;
				const cache = `${world}/cache`;
				const plugin = `${cache}/pi-agent/agy/gemini/config/plugins/pi-harness`;

				const { args, env } = yield* agyLaunch({
					agentDir: `${world}/pi/agent/extensions/agy/../..`,
					env: {
						...markers,
						HOME: `${world}/home`,
						XDG_CACHE_HOME: cache,
						XDG_RUNTIME_DIR: "/run/user/1000",
						PATH: "/usr/bin",
					},
					session,
					piSession: rootSession,
				});

				const launchId = env["PI_AGY_LAUNCH_ID"];

				expect(launchId).toBeTruthy();
				expect(env["PI_AGY_PI_SESSION_ID"]).toBe("r1");
				expect(env["PI_AGY_STARTED_AT"]).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u);
				expect(env["PI_AGY_RECEIPT_PATH"]).toBe(`${log}.${launchId ?? ""}.offers.json`);
				expect(agySessionInAgy(env)).toEqual(Option.some(session));

				const written = yield* Effect.forEach(pluginFiles, ({ path }) =>
					Effect.map(fs.readFileString(`${plugin}/${path}`), (content) => ({ path, content })),
				);

				expect({
					args,
					role: env["PI_OWNED_WORK_ROLE"],
					socket: env[PI_OWNED_WORK_SOCK],
					path: env["PATH"],
					written,
				}).toEqual({
					args: launchArgs({ cache, agent, log }),
					role,
					socket: piSocket,
					path: `${world}/pi/agent/bin:/usr/bin`,
					written: [...pluginFiles],
				});
			}).pipe(Effect.provide(NodeServices.layer)),
		),
);

test("a root on an unsaved session logs agy in the agy cache, under its session id", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const world = `${scratch}/launch-unsaved`;

			const { args } = yield* agyLaunch({
				agentDir: `${world}/agent`,
				env: { HOME: `${world}/home`, XDG_CACHE_HOME: `${world}/cache` },
				session: root,
				piSession: Option.some({ file: Option.none(), id: "r2" }),
			});

			expect(args.at(-1)).toBe(`${world}/cache/pi-agent/agy/root/r2.agy.log`);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test.each([
	{
		name: "an ACP worker without HOME",
		env: { PATH: "/usr/bin" },
		session: worker,
		failure: "pi cannot start agy: HOME is not set",
	},
	{
		name: "a root before its session starts",
		env: { HOME: `${scratch}/home`, XDG_CACHE_HOME: `${scratch}/cache` },
		session: root,
		failure: "pi cannot start agy before its session starts",
	},
])("$name fails its launch with the cause, so pi shows it instead of starting agy", ({ env, session, failure }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const failed = yield* Effect.flip(
				agyLaunch({ agentDir: `${scratch}/agent`, env, session, piSession: Option.none() }),
			);

			expect(failed).toBe(failure);
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);
