import * as Function from "effect/Function";
import * as Str from "effect/String";

type Zone = "runtime code" | "runtime tests" | "devtools code" | "devtools tests";

interface Ban {
	readonly id: string;
	readonly owner?: string;
	readonly holds: ReadonlyArray<Zone>;
	readonly message: string;
	readonly globals?: ReadonlyArray<string>;
	readonly properties?: ReadonlyArray<readonly [object: string, property: string]>;
	readonly methods?: ReadonlyArray<string>;
	readonly imports?: ReadonlyArray<readonly [module: string, names?: ReadonlyArray<string>]>;
	readonly patterns?: ReadonlyArray<string>;
	readonly offs?: ReadonlyArray<string>;
}

const runtimeCode: ReadonlyArray<Zone> = ["runtime code"];

const runtime: ReadonlyArray<Zone> = ["runtime code", "runtime tests"];

const tests: ReadonlyArray<Zone> = ["runtime tests", "devtools tests"];

const everywhere: ReadonlyArray<Zone> = ["runtime code", "runtime tests", "devtools code", "devtools tests"];

const client = "src/client/**";

const bans: ReadonlyArray<Ban> = [
	{
		id: "store",
		owner: client,
		holds: runtimeCode,
		message:
			"Read and write disk through the src/client/ folder that owns the file, such as Store from #src/client/web-cache/index.ts. Add a client for a new store.",
		imports: [
			["node:fs"],
			["node:fs/promises"],
			["fs"],
			["fs/promises"],
			["effect/FileSystem"],
			["bun", ["file", "write"]],
		],
		properties: [
			["Bun", "file"],
			["Bun", "write"],
		],
	},
	{
		id: "process",
		owner: client,
		holds: runtimeCode,
		message:
			"Run outside commands with stdoutOf or passthrough from #src/client/child-process/index.ts, or through the client of that system, such as #src/client/git/index.ts.",
		imports: [["node:child_process"], ["child_process"], ["bun", ["spawn", "spawnSync", "$"]]],
		patterns: ["effect/process/*"],
		properties: [
			["Bun", "spawn"],
			["Bun", "spawnSync"],
			["Bun", "$"],
		],
	},
	{
		id: "http",
		owner: client,
		holds: runtimeCode,
		message:
			"Call the src/client/ folder for that service, such as Web from #src/client/web/index.ts. Add a client for a new one.",
		imports: [["@effect/platform-node/NodeHttpClient"]],
		patterns: ["effect/http/*"],
	},
	{
		id: "fetch",
		owner: "src/client/{web,providers}/**",
		holds: runtime,
		message:
			"Call Web from #src/client/web/index.ts, or the provider's client from #src/client/providers/index.ts, instead of fetch.",
		globals: ["fetch"],
	},
	{
		id: "server",
		owner: "devtools/driver/scripted/**",
		holds: ["runtime code", "devtools code"],
		message:
			"In devtools, serve a fake provider with scripted, or answer each request body with fakeServer, from #devtools/driver/index.ts; in runtime code, put server code in a src/client/ folder instead of Bun.serve.",
		imports: [["bun", ["serve"]]],
		properties: [["Bun", "serve"]],
	},
	{
		id: "timers",
		holds: everywhere,
		message:
			"Wait with Effect.sleep or a Schedule, and in tests with eventually from #src/primitives/eventually.ts, instead of a raw timer.",
		globals: ["setTimeout", "setInterval", "requestAnimationFrame", "requestIdleCallback"],
	},
	{
		id: "env",
		owner: "{agent/extensions/*/index.ts,agent/bin/cmd/*.ts}",
		holds: runtimeCode,
		message: "Read the environment in the entry file and pass it in, or read one variable with Effect's Config.",
		imports: [
			["bun", ["env"]],
			["node:process", ["env"]],
			["process", ["env"]],
		],
		offs: ["node/no-process-env"],
		properties: [
			["process", "env"],
			["Bun", "env"],
		],
	},
	{
		id: "runners",
		owner: "src/client/pi/host/**",
		holds: runtimeCode,
		message:
			"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
		methods: [
			"runPromise",
			"runPromiseExit",
			"runPromiseWith",
			"runPromiseExitWith",
			"runFork",
			"runForkWith",
			"runSync",
			"runSyncExit",
			"runSyncWith",
			"runSyncExitWith",
			"runCallback",
			"runCallbackWith",
		],
	},
	{
		id: "sleep",
		holds: tests,
		message: "Wait on a condition, never a fixed time: call eventually from #src/primitives/eventually.ts.",
		properties: [
			["Effect", "sleep"],
			["Bun", "sleep"],
		],
	},
	{
		id: "frontmatter",
		owner: "src/primitives/frontmatter.test.ts",
		holds: runtime,
		message: "Call parseFrontmatter from #src/primitives/frontmatter.ts instead of pi's.",
		imports: [["@earendil-works/pi-coding-agent", ["parseFrontmatter"]]],
	},
	{
		id: "pi",
		owner: "src/client/pi/**",
		holds: runtime,
		message: "Reach pi's agent folder, settings and skills through #src/client/pi/index.ts.",
		imports: [["@earendil-works/pi-coding-agent", ["getAgentDir", "SettingsManager", "loadSkills"]]],
	},
	{
		id: "agy",
		owner: "src/client/agy/**",
		holds: runtime,
		message: "Reach the pi-antigravity-acp package through #src/client/agy/index.ts.",
		imports: [["pi-antigravity-acp"]],
		patterns: ["pi-antigravity-acp/**"],
	},
];

const sampleOf = (glob: string): string => {
	const path = Function.pipe(
		glob,
		Str.replace(/\{(?<first>[^,}]+)[^}]*\}/u, "$<first>"),
		Str.replaceAll("**", "x"),
		Str.replaceAll("*", "x"),
	);

	return Str.endsWith(".ts")(path) ? path : `${path}.ts`;
};

export { bans, sampleOf };

export type { Ban, Zone };
