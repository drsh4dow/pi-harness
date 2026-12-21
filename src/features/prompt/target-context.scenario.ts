import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import {
	type Run,
	Turn,
	isWorkerPrompt,
	matchesClaudePrimaryPrompt,
	scenario,
	scripted,
	wakesWith,
} from "#devtools/driver/index.ts";
import { HookOutput } from "#src/client/agy/index.ts";

const direct = "ultra-a/claude-fable-5-2";
const acp = "antigravity/gemini-4-neon";
const task = "Check the target instructions and reply ok.";
const parent = "PARENT_CONVERSATION_591";
const sibling = "SIBLING_RESULT_235";
const outside = "ENCLOSING_REPO_459";
const user = "USER_CONTEXT_866";
const repo = "TARGET_WORKTREE_016";
const local = "LOCAL_CONTEXT_878";
const shadowed = "SHADOWED_CONTEXT_064";
const profile = "EXPLICIT_PROFILE_120";
const system = "PROJECT_SYSTEM_809";
const addendum = "PROJECT_APPEND_087";
const skill = "PROJECT_SKILL_513";

const targets = ["trusted", "declined"] as const;

const start = (name: string, model: string, cwd: string) => ({
	name: "delegate",
	input: {
		name,
		model,
		cwd,
		instructionsFile: "profile.md",
		message: name === "sibling" ? "Prepare the sibling result." : task,
	},
});

const script = scripted({
	reply: ({ last, task: first }) => {
		if (last === parent) {
			return Turn.Tools({ calls: [start("sibling", direct, ".")] });
		}

		if (first === "Prepare the sibling result.") {
			return Turn.Text({ text: sibling });
		}

		if (Arr.some(targets, (target) => target === last)) {
			const cwd = `linked/${last}`;

			return Turn.Tools({ calls: [start(`pi ${last}`, direct, cwd), start(`acp ${last}`, acp, cwd)] });
		}

		return Turn.Text({ text: "ok" });
	},
});

const fakeAgy = String.raw`#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

if (process.argv[2] === "usage") {
	console.log(JSON.stringify({ status: "SUCCESS", command: { name: "usage", data: { groups: [] } } }));
	process.exit(0);
}
if (process.argv[2] !== "acp") process.exit(1);
const sessionId = "context";
const send = (frame) => console.log(JSON.stringify({ jsonrpc: "2.0", ...frame }));
for await (const line of createInterface({ input: process.stdin })) {
	const { id, method, params } = JSON.parse(line);
	if (id === undefined) continue;
	if (method === "initialize") {
		send({ id, result: { protocolVersion: params.protocolVersion, agentCapabilities: {} } });
	} else if (method === "session/new") {
		const { cwd } = params;
		const payload = { hookEventName: "SessionStart", conversationId: sessionId, cwd, workspacePaths: [cwd], transcriptPath: cwd + "/transcript" };
		const hook = spawnSync("agy-hook", { cwd, input: JSON.stringify(payload), encoding: "utf8" });
		const prefix = process.env.PI_OWNED_WORK_ROLE === "root" ? "primary-" : "";
		writeFileSync(prefix + "hook.json", hook.stdout);
		writeFileSync(prefix + "hook.stderr", hook.stderr);
		const model = { value: "gemini-4-neon", name: "Gemini 4 Neon" };
		const configOptions = [{ id: "model", name: "Model", category: "model", type: "select", currentValue: model.value, options: [model] }];
		send({ id, result: { sessionId, configOptions } });
	} else if (method === "session/prompt") {
		if (process.env.PI_OWNED_WORK_ROLE !== "root") writeFileSync("request.json", JSON.stringify(params.prompt));
		const update = { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "ok" } };
		send({ method: "session/update", params: { sessionId, update } });
		send({ id, result: { stopReason: "end_turn" } });
	} else send({ id, result: {} });
}
`;

const setup = Effect.fn("setup")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const { output } = yield* run.exec(["pwd", "-P"]);
	const project = Str.trim(output);

	yield* fs.makeDirectory(`${run.home}/bin`, { recursive: true });
	yield* fs.writeFileString(`${run.home}/bin/agy`, fakeAgy, { mode: 0o700 });

	const found = yield* run.exec(["sh", "-c", "command -v agy"]);

	yield* run.check(Str.trim(found.output) === `${run.home}/bin/agy`, `the run uses its own agy (${found.output})`);

	const worktree = yield* run.exec([
		"sh",
		"-ec",
		`git init -q
		git -c user.name=Driver -c user.email=driver@example.invalid commit -qm seed --allow-empty
		git worktree add -q --detach linked`,
	]);

	yield* run.check(worktree.code === 0, `the target is a nested linked worktree (${worktree.output})`);

	const trust = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Boolean)))({
		[`${project}/linked/trusted`]: true,
		[`${project}/linked/declined`]: false,
	});

	yield* fs.writeFileString(`${run.home}/.pi/agent/trust.json`, trust);
	yield* fs.writeFileString(`${run.home}/.pi/agent/AGENTS.md`, user);
	yield* fs.writeFileString(`${project}/profile.md`, profile);
	yield* fs.writeFileString(`${project}/AGENTS.override.md`, outside);
	yield* fs.writeFileString(`${project}/linked/AGENTS.md`, repo);

	for (const target of targets) {
		const cwd = `${project}/linked/${target}`;

		yield* fs.makeDirectory(`${cwd}/.pi/skills/local-check`, { recursive: true });
		yield* fs.writeFileString(`${cwd}/AGENTS.override.md`, local);
		yield* fs.writeFileString(`${cwd}/AGENTS.md`, shadowed);
		yield* fs.writeFileString(`${cwd}/.pi/SYSTEM.md`, system);
		yield* fs.writeFileString(`${cwd}/.pi/APPEND_SYSTEM.md`, addendum);
		yield* fs.writeFileString(
			`${cwd}/.pi/skills/local-check/SKILL.md`,
			`---\nname: local-check\ndescription: ${skill}\n---\nCheck.`,
		);
	}

	return project;
});

const decodeStart = Schema.decodeEffect(Schema.fromJsonString(HookOutput.SessionStart));

const scoped = (text: string, cwd: string) =>
	Str.includes(skill)(text) === Str.endsWith("/trusted")(cwd) &&
	!Arr.some([system, addendum, profile, user, repo, local, outside, shadowed, parent, sibling], (marker) =>
		Str.includes(marker)(text),
	);

const primary = Effect.fn("primary")(function* (run: Run, cwd: string) {
	const fs = yield* FileSystem.FileSystem;

	yield* fs.writeFileString(`${cwd}/extra.md`, "---\nname: extra\ndescription: CLI skill.\n---\nCheck.");

	const started = yield* run.exec([
		"sh",
		"-ec",
		'cd "$1"; exec pi --no-session --provider antigravity --model "$2" --models "$2" --skill ./extra.md -p -- "Check skills."',
		"sh",
		cwd,
		acp,
	]);

	yield* run.check(started.code === 0, `the agy primary started in ${cwd} (${started.output})`);

	const hook = yield* Effect.flatMap(fs.readFileString(`${cwd}/primary-hook.json`), decodeStart);
	const expected = yield* Effect.map(fs.readFileString(`${run.agentDir}/SYSTEM.md`), Str.trim);
	const root = yield* Effect.map(fs.readFileString(`${run.agentDir}/primary.md`), Str.trim);

	yield* run.check(
		hook.injectSteps?.length === 1 &&
			Arr.every(
				hook.injectSteps,
				({ systemMessage: { systemMessage: text } }) =>
					Str.startsWith(`${expected}\n\n${root}`)(text) &&
					!Str.includes("<role>\nYou are a worker.")(text) &&
					scoped(text, cwd) &&
					Str.includes("CLI skill.")(text) &&
					Str.includes("<tools>")(text),
			),
		`the agy primary receives personal instructions, tools and trusted skills in ${cwd}`,
	);
});

const wakes = wakesWith(Schema.Struct({ name: Schema.String, outcome: Schema.Struct({ status: Schema.String }) }));

const settled = Effect.fn("settled")(function* (run: Run, name: string) {
	const wake = yield* run.waitFor(`${name}'s wake`, "1 minute", ({ root }) =>
		Arr.findFirst(wakes(root.entries), ({ details }) => details.name === name),
	);

	yield* run.check(wake.details.outcome.status === "done", `${name} settled done (${wake.details.outcome.status})`);
});

scenario({
	env: process.env,
	model: direct,
	models: { "ultra-a": script.provider("ultra-a"), "ultra-b": script.provider("ultra-b") },
	rootEnv: ({ folder, env }) => ({ PATH: `${folder}/home/bin:${env["PATH"] ?? ""}` }),
	play: (run) =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const project = yield* setup(run);
			const isPrimary = yield* matchesClaudePrimaryPrompt(run.agentDir);
			const shared = yield* Effect.map(fs.readFileString(`${run.agentDir}/SYSTEM.md`), Str.trim);
			const worker = yield* Effect.map(fs.readFileString(`${run.agentDir}/worker.md`), Str.trim);

			const isWorker = (text: string) =>
				Str.startsWith(shared)(text) && Str.includes(worker)(text) && !Str.includes("<primary>")(text);

			yield* run.root.prompt(parent);
			yield* settled(run, "sibling");
			yield* run.waitFor("the parent sees the sibling result", "30 seconds", () =>
				Arr.findLast(script.asked(), ({ last }) => Str.includes(sibling)(last)),
			);

			for (const target of targets) {
				const cwd = `${project}/linked/${target}`;
				const before = script.asked().length;

				yield* run.root.prompt(target);
				yield* settled(run, `pi ${target}`);
				yield* settled(run, `acp ${target}`);

				const requests = Arr.drop(script.asked(), before);
				const workers = Arr.filter(requests, ({ task: sent }) => sent === task);
				const hook = yield* Effect.flatMap(fs.readFileString(`${cwd}/hook.json`), decodeStart);
				const input = yield* fs.readFileString(`${cwd}/request.json`);

				yield* run.check(workers.length === 1, `one direct worker got just the assignment in ${cwd}`);
				yield* run.check(
					Arr.every(requests, ({ system: text, task: sent }) =>
						sent === task ? isWorkerPrompt(text) && isWorker(text) && scoped(text, cwd) : isPrimary(text),
					),
					`the native worker sees shared and worker instructions and trusted skills in ${cwd}`,
				);
				yield* run.check(
					hook.injectSteps?.length === 1 &&
						Arr.every(
							hook.injectSteps,
							({ systemMessage: { systemMessage: text } }) =>
								Str.includes("<role>\nYou are a worker.")(text) &&
								Str.includes("<non_negotiables>")(text) &&
								Str.includes("<tools>")(text) &&
								Str.includes("<skills>")(text) &&
								isWorker(text) &&
								scoped(text, cwd),
						),
					`ACP workers see the same scoped routing in ${cwd}`,
				);
				yield* run.check(
					Str.split(input, task).length === 2 &&
						!Arr.some(
							[system, addendum, profile, user, repo, local, outside, shadowed, parent, sibling, skill],
							(marker) => Str.includes(marker)(input),
						),
					`the ACP worker got the assignment once without context in ${cwd}`,
				);
				yield* primary(run, cwd);
			}
		}),
});
