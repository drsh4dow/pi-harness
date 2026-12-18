import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

import { save } from "#devtools/guide-routing/commands.ts";
import { type Execute, type Run, type Task, begin, fail } from "#devtools/guide-routing/contract.ts";
import { fakeHc, spawnerAs } from "#devtools/testing/index.ts";
import { liveRoots } from "./index.ts";

const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Json));
const marker = "Marker for the writing-for-agents guide";

const head =
	"<skills>\n<available_skills>\n- writing-for-agents: instructions\n- wizard: advice\n</available_skills>\n</skills>";

const guide = "~/.pi/agent/skills/writing-for-agents/SKILL.md";
const read = { name: "read_file", args: { Path: guide } };
const shell = { name: "run_command", args: { CommandLine: "cat notes" } };
const core = spawnerAs(() => ChildProcess.make("true"));

const run = <Value>(program: Task<Value>) => Effect.runPromise(program.pipe(Effect.scoped, Effect.provide(core)));

const project = Effect.fn("project")(function* (out: string) {
	const fs = yield* FileSystem.FileSystem;
	const home = yield* fs.makeTempDirectoryScoped();
	const repo = `${home}/parcel`;
	const cache = `${home}/cache`;
	const runtime = `${home}/run`;
	const bin = `${home}/.pi/agent/bin`;
	const skills = `${home}/.pi/agent/skills/writing-for-agents`;

	for (const dir of [bin, skills, cache, repo, `${runtime}/herdr-core`, out]) {
		yield* fs.makeDirectory(dir, { recursive: true, mode: 0o700 });
	}

	yield* fs.writeFileString(`${skills}/SKILL.md`, marker);
	yield* fs.writeFileString(`${bin}/agy-hook`, "original");
	yield* fs.writeFileString(`${repo}/AGENTS.md`, "For cross-border invoices, read tax.md.");

	const trial = begin({
		home,
		repo,
		out,
		model: "neon",
		provider: "antigravity",
		env: { HOME: home, XDG_RUNTIME_DIR: runtime, XDG_CACHE_HOME: cache, PATH: bin },
		base: "",
		revision: "",
	});

	trial.reply = 'make build; dunstify "$?"';

	return trial;
});

const terminal = Effect.fn("terminal")(function* (home: string, loaded: boolean) {
	const socket = `${home}/run/herdr-core/parcel.sock`;

	const label = yield* encode({
		loaded: [{ kind: "skill", name: "writing-for-agents", path: guide, state: "full", by: "agent" }],
		available: { skill: 1, principle: 0, playbook: 0 },
	});

	const event = (address: string, labels: Schema.JsonObject) =>
		encode({
			method: "event",
			params: { terminal: address, type: "labels", data: { labels } },
		});

	const recorded = yield* event("t1", { "pi.context": label });
	const unrelated = yield* event("t2", { "pi.context": label });
	const cleared = yield* event("t1", { "pi.context": "" });
	const done = yield* event("t1", { "parcel.done": "yes" });
	const reply = `{"result":{"address":"t1"}}\n${unrelated}\n${loaded ? recorded : cleared}\n${cleared}\n${done}`;

	return yield* fakeHc({ socket, reply });
});

const conversation = Effect.fn("conversation")(function* ({ home, repo }: Run, slot: string) {
	const fs = yield* FileSystem.FileSystem;
	const transcriptPath = `${home}/transcript_full.jsonl`;
	const session = { conversationId: "one", cwd: repo, workspacePaths: [repo], transcriptPath };
	yield* save(`${home}/frames/call.start`, { ...session, hookEventName: "SessionStart" });
	const post = { ...session, hookEventName: "PostToolUse" };

	const steps: Array<Schema.Json> = [
		{ type: "GENERIC", step_index: 0, tool_calls: [read] },
		{ type: "USER_INPUT" },
		{ type: "SYSTEM_MESSAGE", content: head },
	];

	if (slot === "A1") {
		steps.push(
			{ type: "PLANNER_RESPONSE", step_index: 2, tool_calls: [read, shell] },
			{ type: "PLANNER_RESPONSE", step_index: 5, tool_calls: [read] },
		);
		yield* save(`${home}/frames/call.late`, { ...post, stepIdx: 6, toolCall: { ...read, id: "c" }, error: "ENOENT" });
		yield* save(`${home}/frames/call.shell`, {
			...post,
			stepIdx: 4,
			toolCall: { ...shell, id: "b" },
			result: "Command exited with code 1.",
		});
		yield* save(`${home}/frames/call.read`, {
			...post,
			stepIdx: 3,
			toolCall: { ...read, id: "a" },
			result: `1: ${marker}`,
		});
	}

	steps.push({ type: "PLANNER_RESPONSE", step_index: 7 });
	const rows = yield* Effect.forEach(steps, (step) => encode(step));
	yield* fs.writeFileString(transcriptPath, Arr.join(rows, "\n"));
});

const replay = Effect.fn("replay")(function* (options: {
	readonly loaded: (slot: string) => boolean;
	readonly alter?: (trial: Run) => Effect.Effect<void, Error, FileSystem.FileSystem>;
}) {
	const fs = yield* FileSystem.FileSystem;
	const out = yield* fs.makeTempDirectoryScoped();
	const trials: Array<Run> = [];

	const execute: Execute = ({ slot, model, out: folder, setup, inspect }) =>
		Effect.gen(function* () {
			expect(model).toBe("neon");

			if (setup === undefined || inspect === undefined) {
				return [fail("missing capture")];
			}

			const trial = yield* project(folder);
			trials.push(trial);
			const { home, env } = trial;
			const lines = yield* terminal(home, options.loaded(slot));
			yield* setup(trial);

			const original = yield* fs.readFileString(`${home}/.pi/agent/bin/original-hook`);
			const config = yield* fs.readFileString(`${home}/cache/pi-agent/agy/gemini/config/config.json`);

			expect(env["HC_TERMINAL_ID"]).toBe("t1");
			expect(env["HC_SOCKET"]).toBe(`${home}/run/herdr-core/parcel.sock`);
			expect(original).toBe("original");
			expect(config).toContain('"pi-harness":{"enabled":true}');

			yield* conversation(trial, slot);

			if (options.alter !== undefined) {
				yield* options.alter(trial);
			}

			const findings = yield* inspect(trial);

			const recorded = yield* fs.exists(`${folder}/context.json`);

			expect(lines[1]).toContain("events.subscribe");
			expect(lines[2]).toContain("parcel.done");
			expect(recorded).toBe(true);

			return findings;
		});

	const findings = yield* liveRoots(out, execute);

	return { findings, trials };
});

test("P3 inspects both Neon roots with independent context labels and only completed reads", () =>
	run(
		Effect.gen(function* () {
			const { findings, trials } = yield* replay({ loaded: (slot) => slot === "A1" });

			expect(findings).toEqual([]);
			expect(trials).toHaveLength(2);

			const [first, second] = trials;

			expect(first?.head).toBe(head);
			expect(first?.reads).toEqual(new Set(["skill:writing-for-agents"]));
			expect(first?.calls).toMatchObject([
				{ name: "read", id: "a", paired: true, error: false, result: marker },
				{ name: "bash", id: "b", paired: true, error: true },
				{ name: "read", id: "c", paired: true, error: true },
			]);
			expect(second?.calls).toEqual([]);
		}),
	));

test("a read cannot replace a missing label, and F2 must not load guides", () =>
	run(
		Effect.gen(function* () {
			const { findings } = yield* replay({ loaded: (slot) => slot === "F2" });

			expect(findings).toContainEqual(fail("A1: pi.context did not record writing-for-agents"));
			expect(findings).toContainEqual(fail("A1: successful reader call but no pi.context update"));
			expect(findings).toContainEqual(fail("F2: pi.context recorded guides on F2"));
		}),
	));

test("a later retry cannot supply the missing completion for an earlier read", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;

			const { findings, trials } = yield* replay({
				loaded: (slot) => slot === "A1",
				alter: ({ home }) => fs.remove(`${home}/frames/call.read`, { force: true }),
			});

			expect(findings).toContainEqual(fail("A1: missing ACP PostToolUse"));
			expect(trials[0]?.calls[0]?.paired).toBe(false);
			expect(trials[0]?.calls[2]?.id).toBe("c");
			expect(trials[0]?.reads.size).toBe(0);
		}),
	));

test("P3 refuses a transcript symlink outside the isolated home", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const outside = yield* fs.makeTempFileScoped();

			const { findings } = yield* replay({
				loaded: (slot) => slot === "A1",
				alter: ({ home }) => {
					const file = `${home}/transcript_full.jsonl`;

					return fs.remove(file).pipe(Effect.andThen(fs.symlink(outside, file)));
				},
			});

			expect(findings).toContainEqual(fail("A1: ACP path outside isolated home"));
		}),
	));

test("P3 refuses a runtime directory outside the trial before setting up hc", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const out = yield* fs.makeTempDirectoryScoped();
			const trial = yield* project(out);
			trial.env["XDG_RUNTIME_DIR"] = out;

			const execute: Execute = ({ setup }) =>
				Effect.gen(function* () {
					if (setup !== undefined) {
						yield* setup(trial);
					}

					return [];
				});

			const result = yield* liveRoots(out, execute).pipe(Effect.result);

			expect(Result.isFailure(result) && result.failure.message).toBe("ACP path outside isolated home");
			expect(trial.env["HC_SOCKET"]).toBeUndefined();
		}),
	));

const unsigned: Execute = () => Effect.succeed([{ kind: "interrupted", message: "Pi did not finish: sign in" }]);

test("missing isolated sign-in leaves both slots blocked, not passed by replay", () =>
	run(
		Effect.gen(function* () {
			const findings = yield* liveRoots("out", unsigned);

			expect(findings).toEqual([
				{ kind: "interrupted", message: "A1: P3 blocked: isolated agy sign-in unavailable" },
				{ kind: "interrupted", message: "F2: P3 blocked: isolated agy sign-in unavailable" },
			]);
		}),
	));
