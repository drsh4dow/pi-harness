import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";

import { scratchFolder, spawned } from "#devtools/testing/index.ts";
import { PI_OWNED_WORK_AGY_AGENT, PI_OWNED_WORK_AGY_LOG, pluginFiles } from "#src/client/agy/index.ts";
import { leafLaunch } from "./index.ts";

const scratch = scratchFolder("agy-leaf");

const entry = `${import.meta.dirname}/../../../../agent/extensions/agy-leaf/index.ts`;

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

const agyLeafEnv = {
	PI_OWNED_WORK_ROLE: "leaf",
	[PI_OWNED_WORK_AGY_AGENT]: "pi-leaf",
	[PI_OWNED_WORK_AGY_LOG]: "/d/leaf.agy.log",
};

const silent = { errors: [], providers: [], events: [], commands: [], cacheWritten: false };

test.each([
	{ name: "the root", env: {} },
	{ name: "an owner", env: { ...agyLeafEnv, PI_OWNED_WORK_ROLE: "owner" } },
	{ name: "a leaf on another model", env: { PI_OWNED_WORK_ROLE: "leaf" } },
])("in $name, the agy-leaf extension registers nothing, so /model never offers antigravity", ({ name, env }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const loaded = yield* loadedUnder(name, env);

			expect(loaded).toEqual(silent);
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);

test("in an ACP leaf, the agy-leaf extension registers the antigravity provider and writes nothing until agy starts", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { providers, cacheWritten } = yield* loadedUnder("acp-leaf", agyLeafEnv);

			expect({ providers, cacheWritten }).toEqual({ providers: ["antigravity"], cacheWritten: false });
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("an ACP leaf's launch writes the pi-harness plugin into the isolated gemini dir and starts agy on it, the skill mask and the agent's bin", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const world = `${scratch}/launch`;
			const cache = `${world}/cache`;
			const plugin = `${cache}/pi-agent/agy/gemini/config/plugins/pi-harness`;

			const { args, env } = yield* leafLaunch({
				agentDir: `${world}/pi/agent/extensions/agy-leaf/../..`,
				env: { HOME: `${world}/home`, XDG_CACHE_HOME: cache, PATH: "/usr/bin" },
				session: { agent: "pi-read-only", logFile: "/d/leaf.agy.log" },
			});

			const written = yield* Effect.forEach(pluginFiles, ({ path }) =>
				Effect.map(fs.readFileString(`${plugin}/${path}`), (content) => ({ path, content })),
			);

			expect({ args, path: env["PATH"], written }).toEqual({
				args: [
					"acp",
					"--gemini-dir",
					`${cache}/pi-agent/agy/gemini`,
					"--dangerously-skip-permissions",
					"--agent",
					"pi-read-only",
					"--add-dir",
					`${cache}/pi-agent/agy/skill-mask`,
					"--log-file",
					"/d/leaf.agy.log",
				],
				path: `${world}/pi/agent/bin:/usr/bin`,
				written: [...pluginFiles],
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("an ACP leaf without HOME fails its launch with the cause, so pi shows it instead of starting agy", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const failure = yield* Effect.flip(
				leafLaunch({
					agentDir: `${scratch}/agent`,
					env: { PATH: "/usr/bin" },
					session: { agent: "pi-leaf", logFile: "/d/leaf.agy.log" },
				}),
			);

			expect(failure).toBe("pi cannot start agy: HOME is not set");
		}).pipe(Effect.provide(NodeServices.layer)),
	));
