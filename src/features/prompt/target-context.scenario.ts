import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, Turn, scenario, scripted, wakesWith } from "#devtools/driver/index.ts";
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

const primarySkills = Effect.fn("primarySkills")(function* (run: Run, cwd: string, trusted: boolean) {
	const fs = yield* FileSystem.FileSystem;
	const override = `${cwd}/.pi/skills/grilling`;
	const hidden = `${cwd}/.pi/skills/hidden`;
	const ancestor = `${cwd}/../.agents/skills/ancestor`;
	const selected = `${cwd}/.pi/extra/selected`;

	yield* fs.makeDirectory(override, { recursive: true });
	yield* fs.makeDirectory(selected, { recursive: true });
	yield* fs.writeFileString(`${cwd}/.pi/settings.json`, '{"skills":["./extra"]}');
	yield* fs.writeFileString(`${selected}/SKILL.md`, "---\nname: selected\ndescription: Project setting.\n---\nCheck.");
	yield* fs.makeDirectory(hidden, { recursive: true });
	yield* fs.makeDirectory(ancestor, { recursive: true });
	yield* fs.writeFileString(`${override}/SKILL.md`, "---\nname: grilling\ndescription: Target override.\n---\nCheck.");
	yield* fs.writeFileString(
		`${hidden}/SKILL.md`,
		"---\nname: hidden\ndescription: Hidden skill.\ndisable-model-invocation: true\n---\nCheck.",
	);
	yield* fs.writeFileString(`${ancestor}/SKILL.md`, "---\nname: ancestor\ndescription: Repo skill.\n---\nCheck.");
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
	const prompt = hook.injectSteps?.[0]?.systemMessage.systemMessage ?? "";

	yield* run.check(
		Str.includes("- grilling: Target override.")(prompt) === trusted &&
			Str.split(prompt, "- grilling:").length === 2 &&
			!Str.includes("- hidden:")(prompt) &&
			Str.includes("- ancestor: Repo skill.")(prompt) === trusted &&
			Str.includes("- selected: Project setting.")(prompt) === trusted &&
			Str.includes(skill)(prompt) === trusted &&
			Str.includes("CLI skill.")(prompt) &&
			Str.includes("- web-docs:")(prompt),
		`the agy primary uses Pi's project decision (${String(trusted)}), hides explicit-only skills, and keeps CLI and web skills in ${cwd}`,
	);
});

const wakes = wakesWith(Schema.Struct({ name: Schema.String, outcome: Schema.Struct({ status: Schema.String }) }));

const settled = Effect.fn("settled")(function* (run: Run, name: string) {
	const wake = yield* run.waitFor(`${name}'s wake`, "1 minute", ({ root }) =>
		Arr.findFirst(wakes(root.entries), ({ details }) => details.name === name),
	);

	yield* run.check(wake.details.outcome.status === "done", `${name} settled done (${wake.details.outcome.status})`);
});

const verify = Effect.fn("verify")(function* (
	run: Run,
	{
		name,
		trusted,
		personal,
		prompt,
		input,
	}: {
		readonly name: string;
		readonly trusted: boolean;
		readonly personal: string;
		readonly prompt: string;
		readonly input: string;
	},
) {
	const protectedText = [system, addendum, skill];
	const expected = [personal, profile, user, repo, local, ...(trusted ? protectedText : [])];

	const forbidden = [
		outside,
		shadowed,
		parent,
		sibling,
		"<role>",
		"<project-facts>",
		"<owner-rules>",
		...(trusted ? [] : protectedText),
	];

	const wrong = Arr.filter(expected, (text) => Str.split(prompt, text).length !== 2);
	const leaked = Arr.filter(forbidden, (text) => Str.includes(text)(`${prompt}\n${input}`));
	const order = Arr.getSomes(Arr.map([user, repo, local], (text) => Str.indexOf(text)(prompt)));

	yield* run.say({ name, wrong, leaked, order });
	yield* run.check(
		wrong.length === 0 && leaked.length === 0,
		`${name} gets the explicit profile and applicable instructions once and no private notes`,
	);
	yield* run.check(
		Arr.every(order, (index, at) => index > (order[at - 1] ?? -1)),
		`${name} gets user, repo and local instructions in order`,
	);
	yield* run.check(
		Str.split(input, task).length === 2 && !Str.includes(task)(prompt),
		`${name} gets the assignment once as input`,
	);
});

scenario({
	env: process.env,
	model: direct,
	models: { "ultra-a": script.provider("ultra-a"), "ultra-b": script.provider("ultra-b") },
	rootEnv: ({ folder, env }) => ({ PATH: `${folder}/home/bin:${env["PATH"] ?? ""}` }),
	files: ({ project }) => ({
		".pi/agent/trust.json": { [`${project}/linked/trusted`]: true, [`${project}/linked/declined`]: false },
	}),
	play: (run) =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const project = yield* setup(run);
			const personal = yield* fs.readFileString(`${run.agentDir}/SYSTEM.md`);

			yield* run.root.prompt(parent);
			yield* settled(run, "sibling");
			yield* run.waitFor("the parent sees the sibling result", "30 seconds", () =>
				Arr.findLast(script.asked(), ({ last }) => Str.includes(sibling)(last)),
			);

			for (const target of targets) {
				const cwd = `${project}/linked/${target}`;
				const trusted = target === "trusted";

				yield* run.root.prompt(target);
				yield* settled(run, `pi ${target}`);
				yield* settled(run, `acp ${target}`);

				const request = Arr.findLast(
					script.asked(),
					({ task: sent, system: text }) => sent === task && Str.includes(cwd)(text),
				);

				const hook = yield* Effect.flatMap(fs.readFileString(`${cwd}/hook.json`), decodeStart);

				const prompt = Arr.join(
					Arr.map(hook.injectSteps ?? [], (step) => step.systemMessage.systemMessage),
					"\n",
				);

				const input = yield* fs.readFileString(`${cwd}/request.json`);
				const common = { trusted, personal: Str.trim(personal) };

				yield* run.check(Option.isSome(request), `Pi sent a request in ${cwd}`);

				if (Option.isSome(request)) {
					yield* verify(run, {
						...common,
						name: `pi ${target}`,
						prompt: request.value.system,
						input: request.value.task,
					});
				}

				yield* verify(run, { ...common, name: `acp ${target}`, prompt, input });
				yield* primarySkills(run, cwd, trusted);
			}
		}),
});
