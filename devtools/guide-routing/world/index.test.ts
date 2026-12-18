import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { Turn, scripted } from "#devtools/driver/index.ts";
import { repoGit, save } from "#devtools/guide-routing/commands.ts";
import type { Row } from "#devtools/guide-routing/contract.ts";
import { isAlive, run } from "#devtools/testing/index.ts";
import { aliases } from "#src/features/owned-work/index.ts";
import { credentials, launch, trial } from "./index.ts";

const pi = `${import.meta.dirname}/../../../node_modules/.bin/pi`;

const fixture = Effect.fn("fixture")(function* (script?: string) {
	const fs = yield* FileSystem.FileSystem;
	const home = yield* fs.makeTempDirectoryScoped();
	const agent = `${home}/.pi/agent`;
	yield* fs.makeDirectory(`${agent}/bin`, { recursive: true });

	yield* script === undefined
		? fs.symlink(pi, `${agent}/bin/pi`)
		: fs.writeFileString(`${agent}/bin/pi`, `#!/bin/sh\n${script}\n`, { mode: 0o700 });

	yield* save(`${agent}/models-store.json`, { unrelated: "not for trials" });
	yield* save(`${agent}/settings.json`, { unrelated: "not for trials" });

	const config = ConfigProvider.fromUnknown({
		HOME: home,
		PATH: Bun.env["PATH"],
		XDG_RUNTIME_DIR: "/outer",
		HC_TERMINAL_ID: "outer",
		PI_CODING_AGENT_DIR: "/outer",
		PI_OWNED_WORK_ROLE: "root",
		ANTHROPIC_API_KEY: "outer",
	});

	const open = (setup: Parameters<typeof trial>[0]) =>
		Effect.provideService(trial(setup), ConfigProvider.ConfigProvider, config);

	return { agent, open };
});

const setup = { model: "astra", out: "unused", files: {}, worker: false, abort: false } satisfies Parameters<
	typeof trial
>[0];

const turn = { prompt: "Reply with 11.", abort: true, persistent: true, timeout: 20 };
const token = "private-fixture-access";
const auth = { type: "oauth", access: token, refresh: "private-fixture-refresh", expires: 4_102_444_800_000 };

test("only tracked settings and the selected Pi access token enter a disposable home", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const { agent, open } = yield* fixture();
			const source = `${agent}/auth.json`;
			yield* save(source, {
				[aliases.astra.provider]: auth,
				unrelated: { type: "api_key", key: "another-provider" },
			});
			const before = yield* fs.readFileString(source);

			const check = Effect.gen(function* () {
				const world = yield* open({ ...setup, files: { "a/file": "seed" } });
				const { home, env, base, revision } = world;
				const folder = `${home}/.pi/agent`;
				const file = `${folder}/auth.json`;

				expect(home.length).toBeLessThanOrEqual(19);
				expect(env["HOME"]).toBe(home);
				expect(env["XDG_RUNTIME_DIR"]).toBe(`${home}/run`);
				expect(env["PI_CODING_AGENT_DIR"]).toBe(folder);
				expect(env["HC_TERMINAL_ID"]).toBeUndefined();
				expect(env["PI_OWNED_WORK_ROLE"]).toBeUndefined();
				expect(env["ANTHROPIC_API_KEY"]).toBeUndefined();
				expect(env["GIT_CONFIG_GLOBAL"]).toBe("/dev/null");

				const dir = yield* fs.stat(home);
				const login = yield* fs.stat(file);
				const resolved = yield* fs.realPath(file);
				const secrets = yield* credentials(world);
				const local = yield* fs.readFileString(file);

				expect(dir.mode % 0o1000).toBe(0o700);
				expect(login.mode % 0o1000).toBe(0o600);
				expect(resolved).toBe(file);
				expect(secrets).toEqual([token]);

				expect(local).not.toContain("another-provider");
				expect(local).not.toContain(auth.refresh);

				const store = yield* fs.exists(`${folder}/models-store.json`);
				const hook = yield* fs.realPath(`${folder}/bin/agy-hook`);

				expect(store).toBe(false);
				expect(hook).toBe(`${folder}/bin/agy-hook`);

				const repo = `${import.meta.dirname}/../../..`;
				const tracked = yield* repoGit({ repo, env }, "show", `${revision}:agent/settings.json`);

				const installed = yield* fs.readFileString(`${folder}/settings.json`);
				const original = yield* repoGit(world, "show", `${base}:a/file`);
				const status = yield* repoGit(world, "status", "--porcelain");

				expect(installed).toBe(tracked);
				expect(original).toBe("seed");
				expect(status).toBe("");

				yield* fs.writeFileString(file, "{}");

				return home;
			});

			const home = yield* Effect.scoped(check);

			const exists = yield* fs.exists(home);
			const after = yield* fs.readFileString(source);

			expect(exists).toBe(false);
			expect(after).toBe(before);
		}),
	));

test("an expired login is refused without refreshing", () =>
	run(
		Effect.gen(function* () {
			const { agent, open } = yield* fixture();
			yield* save(`${agent}/auth.json`, { [aliases.astra.provider]: { ...auth, expires: 1 } });
			const error = yield* Effect.flip(open(setup));

			expect(error.message).toContain(aliases.astra.provider);
		}),
	));

test.each(["../outside", "/.git", ".git/config"])("refuses unsafe seed %s", (name) =>
	run(
		Effect.gen(function* () {
			const { open } = yield* fixture();
			const error = yield* Effect.flip(open({ ...setup, abort: true, files: { [name]: "write" } }));

			expect(error.message).toBe("Unsafe seed path");
		}),
	),
);

test("Opus can use Pi's personal setup-token provider when OAuth is stale", () =>
	run(
		Effect.gen(function* () {
			const { agent, open } = yield* fixture();
			const key = "sk-ant-oat-fixture";
			yield* save(`${agent}/auth.json`, {
				[aliases.opus.provider]: { ...auth, expires: 1 },
				"ultra-b": { type: "api_key", key },
			});
			const world = yield* open({ ...setup, model: "opus" });
			const keys = yield* credentials(world);

			expect(world.provider).toBe("ultra-b");
			expect(keys).toEqual([key]);
		}),
	));

const models: ReadonlyArray<"astra" | "opus"> = ["astra", "opus"];
const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

test.each(models)(
	"offline %s captures Pi discovery, wire and persistent session without a model store",
	(model) =>
		run(
			Effect.gen(function* () {
				const { open } = yield* fixture();
				const worker = model === "opus";

				const world = yield* open({
					...setup,
					model,
					abort: true,
					worker,
					files: {
						".pi/skills/parcel/SKILL.md": "---\nname: parcel\ndescription: Project skill.\n---\nLocal body.\n",
					},
				});

				const capture = yield* launch(world, turn);
				const events = yield* encode(capture.events);

				expect(capture.requests.length, `${capture.stderr}\n${Str.takeRight(600)(events)}`).toBe(1);
				expect(events).toContain('"stopReason":"aborted"');
				expect(events).toContain(aliases[model].id);

				const names = Arr.map(capture.discovery, (skill) => skill["name"]);

				expect(names).toContain("parcel");
				expect(names).not.toContain("omarchy-stub");
				expect(names).toContain("writing-good-commits");

				const payload = yield* encode(capture.requests);

				expect(payload).toContain("Project skill.");
				expect(payload).not.toContain("PRIVATE_PROFILE");
				expect(Str.includes("You are a worker.")(payload)).toBe(worker);
				expect(payload).not.toContain('"name":"delegate"');

				const transcript = yield* encode(capture.sessions);

				expect(transcript).toContain('"role":"system"');
				expect(transcript).toContain(turn.prompt);
			}),
		),
	30_000,
);

const usedRead = (event: Row) => event["type"] === "tool_execution_start";

test(
	"scripted Pi continues past capture and preserves only the transcript across launches",
	() =>
		run(
			Effect.gen(function* () {
				const { open, agent } = yield* fixture();
				const { provider } = aliases.opus;
				yield* save(`${agent}/auth.json`, { [provider]: auth });
				const world = yield* open({ ...setup, model: "opus", files: { "guide.md": "Contents of the guide." } });

				const script = scripted({
					reply: ({ last }) =>
						last === turn.prompt
							? Turn.Tools({ calls: [{ name: "read", input: { path: "guide.md" } }] })
							: Turn.Text({ text: token }),
				});

				const fs = yield* FileSystem.FileSystem;
				const modelsFile = `${world.home}/.pi/agent/models.json`;
				const resolved = yield* fs.realPath(modelsFile);

				expect(resolved).toBe(modelsFile);

				yield* fs.remove(modelsFile);
				yield* save(modelsFile, {
					providers: { [provider]: script.provider(provider) },
				});
				const first = yield* launch(world, { ...turn, abort: false });
				const second = yield* launch(world, { ...turn, prompt: "Continue.", abort: false });

				expect(script.asked().length, first.stderr).toBe(3);
				expect(first.requests.length).toBe(2);
				expect(second.requests.length).toBe(1);

				const captured = yield* encode([first, second]);

				expect(captured).not.toContain(token);

				expect(Arr.some(first.events, usedRead)).toBe(true);
				expect(Arr.some(second.events, usedRead)).toBe(false);

				const session = yield* encode(second.sessions);

				expect(session).toContain(turn.prompt);
				expect(session).toContain("Continue.");
			}),
		),
	30_000,
);

test("Neon has no Pi login and keeps owned work available", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const { open } = yield* fixture('echo "$@" >&2');
			const world = yield* open({ ...setup, model: "neon" });

			const loggedIn = yield* fs.exists(`${world.home}/.pi/agent/auth.json`);

			expect(loggedIn).toBe(false);

			const capture = yield* launch(world, { ...turn, persistent: false, abort: false });

			expect(capture.stderr).toContain("--model antigravity/gemini-4-neon --thinking xhigh --no-session");
			expect(capture.stderr).not.toContain("--exclude-tools");
		}),
	));

test("removes provider keys even from diagnostic output", () =>
	run(
		Effect.gen(function* () {
			const { open, agent } = yield* fixture(`echo '${token}' >&2\necho '{"result":"${token}"}'`);
			yield* save(`${agent}/auth.json`, { [aliases.astra.provider]: auth });
			const world = yield* open(setup);
			const capture = yield* launch(world, { ...turn, abort: false });

			expect(capture.events).toEqual([{ result: "[redacted]" }]);
			expect(capture.stderr).toBe("[redacted]\n");
		}),
	));

test(
	"timeout reaps Pi even if it ignores termination",
	() =>
		run(
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const { open } = yield* fixture(`trap '' TERM\necho $$ > "$HOME/pid"\nexec sleep 30`);
				const world = yield* open({ ...setup, abort: true });
				const capture = yield* launch(world, { ...turn, timeout: 1 });

				expect(capture.code).toBe(124);

				const pid = yield* fs.readFileString(`${world.home}/pid`);

				expect(isAlive(Number(pid))).toBe(false);
			}),
		),
	15_000,
);
