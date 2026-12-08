import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Regex from "effect/RegExp";
import * as Str from "effect/String";

import { hookFiles, pluginFiles } from "#src/client/agy/index.ts";
import { piHost } from "#src/client/pi/index.ts";
import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { callerOf, goal, proxied, services, started, table } from "./brief.fixture.ts";
import { modelKeyOf, type ModelTable, modelTable } from "./models.ts";
import { Tools } from "./session/index.ts";

const scratch = scratchFolder("owned-work-agy-preflight");

const usagePayload = (status: string) =>
	`{"conversation_id":"","status":"${status}","response":"","command":{"name":"usage","data":{"groups":[]}}}`;

const fakeAgy = (world: string, usage: string) => `printf '%s\\n' "$*" >> ${world}/calls
case "$1 $2" in
"plugin validate") cp -r "$3" ${world}/staged; printf '%s' "$HOME" > ${world}/home ;;
"usage --json") printf '%s' '${usage}' ;;
esac`;

const agyAs = (rewrite: (command: ChildProcess.StandardCommand) => ChildProcess.Command) =>
	Layer.provide(
		Layer.effect(
			ChildProcessSpawner.ChildProcessSpawner,
			Effect.map(ChildProcessSpawner.ChildProcessSpawner, (real) =>
				ChildProcessSpawner.make((command) =>
					real.spawn(
						ChildProcess.isStandardCommand(command) && command.command === "agy" ? rewrite(command) : command,
					),
				),
			),
		),
		NodeServices.layer,
	);

const agyAnswering = (world: string, status: string) =>
	agyAs(({ args }) => ChildProcess.make("sh", ["-c", fakeAgy(world, usagePayload(status)), "agy", ...args]));

const agyMissing = agyAs(({ command, args, options }) =>
	ChildProcess.make(command, args, { ...options, env: { PATH: `${scratch}/nowhere` }, extendEnv: false }),
);

interface Named {
	readonly table: ModelTable;
	readonly model: string;
}

const spelled: Named = { table, model: "antigravity/gemini-4-neon" };

const review: Named = { table: modelTable, model: "review" };

const googleNeon = { ...proxied, provider: "google", id: "gemini-4-neon-high" };

const parentOnGoogle = { ...callerOf(() => [proxied, googleNeon]), model: googleNeon };

const leaf = { role: "leaf" } as const;

const delegateOnAgy = (
	agy: Layer.Layer<ChildProcessSpawner.ChildProcessSpawner>,
	named: Named = spelled,
	as: { readonly role: "leaf" } | { readonly role: "owner"; readonly design: string } = leaf,
) =>
	Effect.gen(function* () {
		const host = piHost(Layer.merge(services, agy));
		const tool = Tools.delegate(host, ["owner", "leaf"], { cwd: "/", dir: "/d" }, named.table, Option.none());
		const call = { goal, name: "verifier", message: "Review it.", ...as, model: named.model };

		const { isError, details } = yield* Effect.promise(() =>
			tool.execute("call", call, undefined, undefined, parentOnGoogle),
		);

		return { isError, details, started: Arr.map(started.splice(0), ({ brief }) => modelKeyOf(brief.model)) };
	});

const linesIn = (file: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) =>
		Effect.map(fs.readFileString(file), (text) => Arr.filter(Str.split(text, "\n"), Str.isNonEmpty)),
	);

test("a review delegate under a parent on google starts on antigravity/gemini-4-neon once it syncs the pi-harness plugin into the HOME its child gets and checks agy's login", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const world = `${scratch}/ready`;

			yield* fs.makeDirectory(world, { recursive: true });

			const got = yield* delegateOnAgy(agyAnswering(world, "SUCCESS"), review);
			const calls = yield* linesIn(`${world}/calls`);
			const paths = yield* Path.Path;
			const files = pluginFiles({ hookCommand: paths.resolve(import.meta.dirname, "../../../agent/bin/agy-hook") });

			const staged = yield* Effect.forEach(files, ({ path }) =>
				Effect.map(fs.readFileString(`${world}/staged/${path}`), (content) => ({ path, content })),
			);

			const stagedDir = Str.split(calls[1] ?? "", " ")[2] ?? "";
			const home = yield* fs.readFileString(`${world}/home`);

			expect({ ...got, calls: Arr.map(calls, Str.replaceAll(stagedDir, "<staged>")), staged, home }).toEqual({
				isError: false,
				details: {
					ref: "delegate-1",
					kind: "delegate",
					next: "call wait, or end your turn and delegate-1 wakes you",
				},
				started: ["antigravity/gemini-4-neon"],
				calls: ["usage --json", "plugin validate <staged> --strict", "plugin install <staged>"],
				staged: [...files],
				home: Bun.env["HOME"] ?? "",
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("a review delegate on agy builds this agent folder's agy-hook.js bundle before it starts, so its hook runs the current sources", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const world = `${scratch}/bundled`;
			const { outfile } = hookFiles(`${import.meta.dirname}/../../../agent`);

			yield* fs.makeDirectory(world, { recursive: true });

			const before = yield* Clock.currentTimeMillis;
			const got = yield* delegateOnAgy(agyAnswering(world, "SUCCESS"), review);

			const built = yield* Effect.map(
				Effect.option(fs.stat(outfile)),
				Option.flatMap(({ mtime }) => mtime),
			);

			expect({
				started: got.started,
				builtDuringStart: Option.exists(built, (mtime) => mtime.getTime() >= before),
			}).toEqual({ started: ["antigravity/gemini-4-neon"], builtDuringStart: true });
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test.each([
	{ name: "agy is missing from PATH", world: "missing", agy: () => agyMissing, asked: [] },
	{ name: "agy usage --json says the login failed", world: "logged-out", agy: agyAnswering, asked: ["usage --json"] },
])("a delegate on agy is refused with BadDelegate when $name, before anything starts or the plugin installs", (row) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const world = `${scratch}/${row.world}`;

			yield* fs.makeDirectory(world, { recursive: true });

			const { isError, details, started: launched } = yield* delegateOnAgy(row.agy(world, "ERROR"));
			const asked = yield* Effect.orElseSucceed(linesIn(`${world}/calls`), (): ReadonlyArray<string> => []);

			expect({ isError, launched, asked }).toEqual({ isError: true, launched: [], asked: row.asked });
			expect(details).toMatchObject({ error: "BadDelegate" });
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);

test("a review delegate under a HOME whose global rule file holds text is refused with BadDelegate naming the file and its bytes, before the plugin installs", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const world = `${scratch}/rule-text`;
			const home = `${world}/user`;

			yield* fs.makeDirectory(`${home}/.gemini/config`, { recursive: true });
			yield* fs.writeFileString(`${home}/.gemini/config/AGENTS.md`, "Always answer in French.\n");

			const config = ConfigProvider.layer(ConfigProvider.fromUnknown({ HOME: home }));
			const got = yield* delegateOnAgy(Layer.merge(agyAnswering(world, "SUCCESS"), config), review);

			expect({ ...got, calls: yield* linesIn(`${world}/calls`) }).toEqual({
				isError: true,
				details: {
					error: "BadDelegate",
					message: `model antigravity/gemini-4-neon, which the alias review names, runs on agy, which could not start its delegate: agy loads global rule files into every session: delete or empty ${home}/.gemini/config/AGENTS.md (25 bytes), or name another model`,
				},
				started: [],
				calls: ["usage --json"],
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("a review delegate under a HOME whose agy settings file holds no JSON object is refused with BadDelegate naming the file, before the plugin installs", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const world = `${scratch}/settings-broken`;
			const home = `${world}/user`;
			const settings = `${home}/.gemini/antigravity-cli/settings.json`;

			yield* fs.makeDirectory(`${home}/.gemini/antigravity-cli`, { recursive: true });
			yield* fs.writeFileString(settings, "[]");

			const config = ConfigProvider.layer(ConfigProvider.fromUnknown({ HOME: home }));
			const got = yield* delegateOnAgy(Layer.merge(agyAnswering(world, "SUCCESS"), config), review);

			const file = Regex.escape(settings);

			const refusal: unknown = expect.stringMatching(
				new RegExp(
					`^model antigravity/gemini-4-neon, which the alias review names, runs on agy, which could not start its delegate: agy's settings file does not hold a JSON object \\(.+\\), so pi cannot set its keys in it: fix or delete ${file}, or name another model$`,
					"u",
				),
			);

			expect({ ...got, calls: yield* linesIn(`${world}/calls`) }).toMatchObject({
				isError: true,
				details: {
					error: "BadDelegate",
					message: refusal,
				},
				started: [],
				calls: ["usage --json"],
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

const agyNames = [
	{ name: "the review alias", named: review },
	{ name: "a spelled antigravity/gemini-4-neon", named: spelled },
];

test.each(agyNames)(
	"a leaf on $name starts on antigravity/gemini-4-neon, though its parent's registry holds no antigravity model",
	({ named }) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const world = `${scratch}/leaf/${named.model}`;

				yield* fs.makeDirectory(world, { recursive: true });

				const got = yield* delegateOnAgy(agyAnswering(world, "SUCCESS"), named);

				expect({ isError: got.isError, started: got.started }).toEqual({
					isError: false,
					started: ["antigravity/gemini-4-neon"],
				});
			}).pipe(Effect.provide(NodeServices.layer)),
		),
);

test.each(agyNames)("an owner on $name is refused with BadDelegate, since agy runs leaves only", ({ named }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const world = `${scratch}/owner/${named.model}`;

			yield* fs.makeDirectory(world, { recursive: true });

			const got = yield* delegateOnAgy(agyAnswering(world, "SUCCESS"), named, { role: "owner", design: "yours" });

			expect(got).toEqual({
				isError: true,
				details: {
					error: "BadDelegate",
					message:
						"model antigravity/gemini-4-neon runs on agy, which runs leaves only: name role `leaf` or another model",
				},
				started: [],
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);
