import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Order from "effect/Order";
import * as Regex from "effect/RegExp";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import {
	PI_OWNED_WORK_AGY_AGENT,
	PI_OWNED_WORK_AGY_LOG,
	PI_OWNED_WORK_BRIEF,
	agyRootProvider,
	hookFiles,
} from "#src/client/agy/index.ts";
import { ownProcess } from "#src/client/pi/index.ts";

const scratch = scratchFolder("agy-root");

const repoRoot = `${import.meta.dirname}/../../../..`;

const fakeAgy = (validate: string) => `#!/bin/sh
world=\${0%/*}/..
case "$1 $2" in
"plugin validate")
	printf '%s\\n' "$1 $2" >> "$world/calls"
	${validate}
	;;
"plugin install") printf '%s\\n' "$1 $2" >> "$world/calls" ;;
*)
	printf '%s\\n' "$*" >> "$world/calls"
	env > "$world/env"
	exit 1
	;;
esac
`;

const piScript = `
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";

import { controlSocketOf, listen, ownProcess } from "#src/client/pi/index.ts";
import { agyRoot } from "#src/features/agy/index.ts";

const [world, ...steps] = process.argv.slice(1);
const handlers = new Map();
const notices = [];
let provider;

const pi = {
	on: (name, handler) => handlers.set(name, handler),
	registerProvider: (config) => {
		provider = config;
	},
	registerTool() {},
	registerFlag() {},
	registerCommand() {},
	getFlag: () => undefined,
	getActiveTools: () => [],
	setActiveTools() {},
};

const ctx = {
	hasUI: false,
	cwd: world,
	model: undefined,
	ui: { notify: (...notice) => notices.push(notice) },
	sessionManager: { getSessionId: () => "pi-session" },
	isProjectTrusted: () => true,
};

const made = async () => ({
	agyCalled: await Bun.file(world + "/calls").exists(),
	bundled: await Bun.file(world + "/agent/build/cmd/agy-hook.js").exists(),
});

const turn = async () => {
	const context = { messages: [{ role: "user", content: "hi", timestamp: 1 }] };
	const reply = await provider.stream(provider.getModels()[0], context, { sessionId: "pi-session" }).result();

	return { error: reply.errorMessage, ...(await made()) };
};

const session = async () => {
	agyRoot({ agentDir: world + "/agent/bin/..", env: process.env })(pi);
	await handlers.get("session_start")({}, ctx);

	const idle = { ...(await made()), models: provider.getModels().map(({ id }) => id) };
	const turns = [];

	await handlers.get("agent_start")({}, ctx);

	for (const step of steps) {
		if (step === "turn") turns.push(await turn());
		else await Bun.write(step, "");
	}

	return { provider: provider.id, idle, turns, notices, ownRole: process.env.PI_OWNED_WORK_ROLE ?? "unset" };
};

const control = listen({ path: controlSocketOf(process.env, ownProcess()), handle: (line) => Effect.succeed(line) });

const got = await Effect.runPromise(
	Effect.andThen(Effect.ignore(control), Effect.promise(session)).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

console.log(JSON.stringify(got));
`;

const builds = "console.log('{}');\n";

const linesOf = (text: string) => Arr.filter(Str.split(text, "\n"), Str.isNonEmpty);

const settingsIn = (world: string) => `${world}/home/.gemini/antigravity-cli/settings.json`;

const worldWith = ({
	name,
	entry = builds,
	rule = "",
	settings = "{}",
	validate = ":",
}: {
	readonly name: string;
	readonly entry?: string;
	readonly rule?: string;
	readonly settings?: string;
	readonly validate?: string;
}) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const world = `${yield* fs.realPath(scratch)}/${name}`;

		yield* Effect.forEach(
			["agent/bin/cmd", "fake", "home/.gemini/config", "home/.gemini/antigravity-cli"],
			(folder) => fs.makeDirectory(`${world}/${folder}`, { recursive: true }),
		);
		yield* fs.writeFileString(hookFiles(`${world}/agent`).entry, entry);
		yield* fs.writeFileString(`${world}/fake/agy`, fakeAgy(validate), { mode: 0o755 });
		yield* fs.writeFileString(`${world}/home/.gemini/config/AGENTS.md`, rule);
		yield* fs.writeFileString(settingsIn(world), settings);

		return world;
	});

const piIn = (world: string, steps: ReadonlyArray<string>, env: Readonly<Record<string, string>> = {}) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;

		const run = Bun.spawn(["bun", "--no-env-file", "-e", piScript, world, ...steps], {
			cwd: repoRoot,
			env: {
				PATH: `${world}/fake:${Bun.env["PATH"] ?? ""}`,
				HOME: `${world}/home`,
				PI_OWNED_WORK_LEVEL: "3",
				...env,
			},
			stdout: "pipe",
		});

		const printed = yield* Effect.promise(() => new Response(run.stdout).text());

		const logged = (file: string) =>
			Effect.map(
				Effect.orElseSucceed(fs.readFileString(`${world}/${file}`), () => ""),
				linesOf,
			);

		return {
			pi: yield* Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))(printed),
			calls: yield* logged("calls"),
			env: yield* logged("env"),
			pid: run.pid,
		};
	});

const fakeAgyDied: unknown = expect.any(String);

const idle = { agyCalled: false, bundled: false, models: ["default", "gemini-4-neon"] };

const launched = (world: string) => [
	"plugin validate",
	"plugin install",
	`acp --agent pi-root --add-dir ${world}/home/.cache/pi-agent/agy/skill-mask`,
];

const maskStub = `---
description: Left out by the pi harness, which leaves ~/.agents/skills out of every agy session as pi does.
disable-model-invocation: true
---
`;

test.concurrent(
	"a Pi session on a fresh agent dir lists antigravity/gemini-4-neon, builds no hook bundle and runs no agy until a turn on an antigravity model, which installs the plugin, sets the harness keys in agy's settings, masks the user's skills and starts agy acp as the root, with agent/bin first on PATH",
	() =>
		Effect.runPromise(
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const world = yield* worldWith({ name: "launched" });

				yield* fs.makeDirectory(`${world}/home/.agents/skills/omarchy`, { recursive: true });
				yield* fs.writeFileString(`${world}/home/.agents/skills/omarchy/SKILL.md`, "---\nname: omarchy\n---\n");

				const got = yield* piIn(world, ["turn"]);

				const masked = yield* fs.readFileString(
					`${world}/home/.cache/pi-agent/agy/skill-mask/.agents/skills/omarchy/SKILL.md`,
				);

				const marked = Arr.filter(got.env, Str.startsWith("PI_OWNED_WORK_"));

				expect({
					pi: got.pi,
					calls: got.calls,
					marked: Arr.sort(marked, Order.String),
					path: Arr.filter(got.env, Str.startsWith(`PATH=${world}/agent/bin:${world}/fake:`)).length,
					masked,
					settings: yield* fs.readFileString(settingsIn(world)),
				}).toEqual({
					pi: {
						provider: agyRootProvider,
						idle,
						turns: [{ error: fakeAgyDied, agyCalled: true, bundled: true }],
						notices: [],
						ownRole: "unset",
					},
					calls: launched(world),
					marked: [
						"PI_OWNED_WORK_ROLE=root",
						`PI_OWNED_WORK_SOCK=/tmp/pi-ow-${String(ownProcess().uid)}/pi-ow-${String(got.pid)}.sock`,
					],
					path: 1,
					masked: maskStub,
					settings: '{\n  "toolPermission": "always-proceed"\n}\n',
				});
			}).pipe(Effect.provide(NodeServices.layer)),
		),
	{ timeout: 60_000 },
);

test.concurrent(
	"a root whose control socket does not open, as under an XDG_RUNTIME_DIR other users can reach, starts agy acp as the root without PI_OWNED_WORK_SOCK, even one pi inherited",
	() =>
		Effect.runPromise(
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const world = yield* worldWith({ name: "no-control-socket" });
				const runtime = `${world}/run`;

				yield* fs.makeDirectory(runtime);
				yield* fs.chmod(runtime, 0o755);

				const got = yield* piIn(world, ["turn"], {
					XDG_RUNTIME_DIR: runtime,
					PI_OWNED_WORK_SOCK: `${world}/stale.sock`,
				});

				expect({
					pi: got.pi,
					calls: got.calls,
					marked: Arr.filter(got.env, Str.startsWith("PI_OWNED_WORK_")),
				}).toEqual({
					pi: {
						provider: agyRootProvider,
						idle,
						turns: [{ error: fakeAgyDied, agyCalled: true, bundled: true }],
						notices: [],
						ownRole: "unset",
					},
					calls: launched(world),
					marked: ["PI_OWNED_WORK_ROLE=root"],
				});
			}).pipe(Effect.provide(NodeServices.layer)),
		),
	{ timeout: 60_000 },
);

test.concurrent(
	"under a global rule file that holds text a turn is refused with a notice that names the file and runs no agy, and the next turn after the file is emptied starts agy",
	() =>
		Effect.runPromise(
			Effect.gen(function* () {
				const world = yield* worldWith({ name: "rule-text", rule: "Always answer in French.\n" });
				const ruleFile = `${world}/home/.gemini/config/AGENTS.md`;
				const refusal = `agy loads global rule files into every session: delete or empty ${ruleFile} (25 bytes)`;

				const got = yield* piIn(world, ["turn", ruleFile, "turn"]);

				expect({ pi: got.pi, calls: got.calls }).toEqual({
					pi: {
						provider: agyRootProvider,
						idle,
						turns: [
							{ error: refusal, agyCalled: false, bundled: true },
							{ error: fakeAgyDied, agyCalled: true, bundled: true },
						],
						notices: [[refusal, "error"]],
						ownRole: "unset",
					},
					calls: launched(world),
				});
			}).pipe(Effect.provide(NodeServices.layer)),
		),
	{ timeout: 60_000 },
);

test.concurrent(
	"under a settings file that holds no JSON object a turn is refused with a notice that names the file, and runs no agy",
	() =>
		Effect.runPromise(
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const world = yield* worldWith({ name: "settings-broken", settings: '["always-proceed"]' });

				const file = Regex.escape(settingsIn(world));

				const refusal: unknown = expect.stringMatching(
					new RegExp(
						`^agy's settings file does not hold a JSON object \\(.+\\), so pi cannot set its keys in it: fix or delete ${file}$`,
						"u",
					),
				);

				const got = yield* piIn(world, ["turn"]);

				expect({ pi: got.pi, calls: got.calls, settings: yield* fs.readFileString(settingsIn(world)) }).toEqual({
					pi: {
						provider: agyRootProvider,
						idle,
						turns: [{ error: refusal, agyCalled: false, bundled: true }],
						notices: [[refusal, "error"]],
						ownRole: "unset",
					},
					calls: [],
					settings: '["always-proceed"]',
				});
			}).pipe(Effect.provide(NodeServices.layer)),
		),
	{ timeout: 60_000 },
);

test.concurrent(
	"a hook bundle that does not build refuses the turn with the bundler's log and runs no agy",
	() =>
		Effect.runPromise(
			Effect.gen(function* () {
				const world = yield* worldWith({ name: "unbuilt", entry: "export const broken = ;\n" });
				const { entry, outfile } = hookFiles(`${world}/agent`);

				const refusal: unknown = expect.stringContaining(`building ${outfile} failed\n${entry}:1:`);

				const got = yield* piIn(world, ["turn"]);

				expect({ pi: got.pi, calls: got.calls }).toEqual({
					pi: {
						provider: agyRootProvider,
						idle,
						turns: [{ error: refusal, agyCalled: false, bundled: false }],
						notices: [[refusal, "error"]],
						ownRole: "unset",
					},
					calls: [],
				});
			}).pipe(Effect.provide(NodeServices.layer)),
		),
	{ timeout: 60_000 },
);

const rejecting = `echo "  ✗ agents/pi-root.md: the frontmatter has no description"
	echo "Error: validation failed: 1 error, 0 warnings" >&2
	exit 1`;

test.concurrent(
	"a plugin that agy's validation rejects refuses the turn with what agy said, installs nothing and starts no agy acp",
	() =>
		Effect.runPromise(
			Effect.gen(function* () {
				const world = yield* worldWith({ name: "rejected", validate: rejecting });

				const refusal: unknown = expect.stringMatching(
					/^agy plugin validate \S+ --strict failed\n✗ agents\/pi-root\.md: the frontmatter has no description\n\nError: validation failed: 1 error, 0 warnings$/u,
				);

				const got = yield* piIn(world, ["turn"]);

				expect({ pi: got.pi, calls: got.calls }).toEqual({
					pi: {
						provider: agyRootProvider,
						idle,
						turns: [{ error: refusal, agyCalled: true, bundled: true }],
						notices: [[refusal, "error"]],
						ownRole: "unset",
					},
					calls: ["plugin validate"],
				});
			}).pipe(Effect.provide(NodeServices.layer)),
		),
	{ timeout: 60_000 },
);

const leafEnv = (world: string, agent: string) => ({
	HC_TERMINAL_ID: "t5",
	ANTIGRAVITY_AGENT: "1",
	PI_OWNED_WORK_SOCK: `${world}/owned-work.sock`,
	PI_OWNED_WORK_ROLE: "leaf",
	[PI_OWNED_WORK_BRIEF]: `${world}/d1.brief.json`,
	[PI_OWNED_WORK_AGY_AGENT]: agent,
	[PI_OWNED_WORK_AGY_LOG]: `${world}/d1.agy.log`,
});

const watched = [
	"HC_TERMINAL_ID=",
	"PI_OWNED_WORK_ROLE=",
	`${PI_OWNED_WORK_BRIEF}=`,
	"PI_OWNED_WORK_SOCK=",
	"ANTIGRAVITY_",
];

test.concurrent(
	"a Pi session of a read-only leaf starts agy acp as pi-read-only with the skill mask and its log file, under its own role, brief and terminal, without agy's own variables or the owned-work socket",
	() =>
		Effect.runPromise(
			Effect.gen(function* () {
				const world = yield* worldWith({ name: "leaf" });
				const got = yield* piIn(world, ["turn"], leafEnv(world, "pi-read-only"));
				const kept = Arr.filter(got.env, (line) => Arr.some(watched, (prefix) => Str.startsWith(prefix)(line)));

				expect({
					pi: got.pi,
					calls: got.calls,
					kept: Arr.sort(kept, Str.Order),
					path: Arr.filter(got.env, Str.startsWith(`PATH=${world}/agent/bin:${world}/fake:`)).length,
				}).toEqual({
					pi: {
						provider: agyRootProvider,
						idle,
						turns: [{ error: fakeAgyDied, agyCalled: true, bundled: true }],
						notices: [],
						ownRole: "leaf",
					},
					calls: [
						"plugin validate",
						"plugin install",
						`acp --agent pi-read-only --add-dir ${world}/home/.cache/pi-agent/agy/skill-mask --log-file ${world}/d1.agy.log`,
					],
					kept: ["HC_TERMINAL_ID=t5", `${PI_OWNED_WORK_BRIEF}=${world}/d1.brief.json`, "PI_OWNED_WORK_ROLE=leaf"],
					path: 1,
				});
			}).pipe(Effect.provide(NodeServices.layer)),
		),
	{ timeout: 60_000 },
);

test.concurrent(
	"a Pi session of a leaf whose agy agent is not a leaf agent refuses the turn with a notice naming the variable, before it builds, installs or starts anything",
	() =>
		Effect.runPromise(
			Effect.gen(function* () {
				const world = yield* worldWith({ name: "leaf-as-root" });

				const refusal: unknown = expect.stringMatching(
					new RegExp(
						`^pi cannot tell which agy session to start from its env: [^]*${PI_OWNED_WORK_AGY_AGENT}`,
						"u",
					),
				);

				const got = yield* piIn(world, ["turn"], leafEnv(world, "pi-root"));

				expect({ pi: got.pi, calls: got.calls }).toEqual({
					pi: {
						provider: agyRootProvider,
						idle,
						turns: [{ error: refusal, agyCalled: false, bundled: false }],
						notices: [[refusal, "error"]],
						ownRole: "leaf",
					},
					calls: [],
				});
			}).pipe(Effect.provide(NodeServices.layer)),
		),
	{ timeout: 60_000 },
);
