import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Str from "effect/String";

import { fakeServer } from "#devtools/driver/index.ts";
import { inheritedEnv } from "#src/features/owned-work/index.ts";
import { agyPromptOf } from "#src/features/prompt/index.ts";

const pi = `${import.meta.dirname}/../../node_modules/.bin/pi`;

const prompt = "capture-probe";

const providerRequests = Effect.suspend(() => {
	const received: Array<string> = [];

	const refuse = (body: string) => {
		received.push(body);

		return new Response("refused", { status: 400 });
	};

	return Effect.map(fakeServer(refuse), (server) => ({ received, server }));
});

const piRun = (capture: "set" | "unset", policy = "never", first = false) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const { received, server } = yield* providerRequests;
		const folder = yield* fs.makeTempDirectoryScoped();
		const target = `${folder}/payload.json`;
		const skillsFile = `${folder}/skills.json`;
		const project = `${folder}/project`;

		yield* fs.makeDirectory(`${project}/.pi/skills/alpha`, { recursive: true });
		yield* fs.makeDirectory(`${folder}/skills/alpha`, { recursive: true });
		yield* fs.writeFileString(`${folder}/settings.json`, `{"defaultProjectTrust":"${policy}"}`);
		yield* fs.writeFileString(`${folder}/SYSTEM.md`, "Personal preferences.");
		yield* fs.writeFileString(`${folder}/primary.md`, "Primary only.");
		yield* fs.writeFileString(
			`${folder}/skills/alpha/SKILL.md`,
			"---\nname: alpha\ndescription: Personal.\n---\nBody.",
		);
		yield* fs.writeFileString(
			`${project}/.pi/skills/alpha/SKILL.md`,
			"---\nname: alpha\ndescription: Project override.\n---\nBody.",
		);
		const baseUrl = `http://127.0.0.1:${String(server.port)}/v1`;

		yield* fs.writeFileString(
			`${folder}/models.json`,
			`{"providers":{"fake":{"baseUrl":"${baseUrl}","api":"openai-completions","apiKey":"none","models":[{"id":"m"}]}}}`,
		);

		const unset = { ...inheritedEnv(Bun.env), PI_CODING_AGENT_DIR: folder };
		const env = capture === "set" ? { ...unset, PI_PROMPTS_CAPTURE: target, PI_PROMPTS_SKILLS: skillsFile } : unset;

		const native = `${import.meta.dirname}/../../agent/extensions/prompt/index.ts`;
		const recorder = `${import.meta.dirname}/capture.ts`;

		const argv = [
			pi,
			"--no-session",
			"--model",
			"fake/m",
			"-e",
			first ? recorder : native,
			"-e",
			first ? native : recorder,
			"-p",
			"--",
			prompt,
		];

		yield* Effect.promise(() => Bun.spawn(argv, { cwd: project, env, stdout: "ignore", stderr: "ignore" }).exited);

		const saved = (yield* fs.exists(target)) ? yield* fs.readFileString(target) : "";

		const skills = (yield* fs.exists(skillsFile)) ? yield* fs.readFileString(skillsFile) : undefined;

		const { prompt: agy } =
			skills === undefined
				? { prompt: "" }
				: yield* agyPromptOf({
						agentDir: folder,
						cwd: project,
						env: { PI_AGY_PRIMARY_SKILLS: skills },
						role: "root",
					});

		return { saved, received, agy };
	}).pipe(Effect.scoped);

test.each([
	{ policy: "always", first: true, expected: "Project override.", missing: "Personal." },
	{ policy: "never", first: false, expected: "Personal.", missing: "Project override." },
])("capture keeps Pi's $policy skill selection for agy and sends nothing", ({ policy, expected, missing, first }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { saved, received, agy } = yield* piRun("set", policy, first);

			expect([Str.includes(prompt)(saved), received]).toEqual([true, []]);
			expect(agy).toContain("Primary only.");
			expect(agy).toContain(`alpha: ${expected}`);
			expect(agy).not.toContain(`alpha: ${missing}`);
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);

test("with PI_PROMPTS_CAPTURE unset, pi sends its request", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { saved, received } = yield* piRun("unset");

			expect([saved, Arr.some(received, Str.includes(prompt))]).toEqual(["", true]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));
