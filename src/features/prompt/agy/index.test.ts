import { afterAll, beforeAll, expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Order from "effect/Order";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

import { delegateGuidelines, ownerGuidelines } from "#src/features/owned-work/index.ts";
import { agyPromptOf } from "./index.ts";

const dir = `${Bun.env["TMPDIR"] ?? "/tmp"}/agy-prompt-test-${String(process.pid)}`;
const agentDir = `${dir}/agent`;
const cwd = `${dir}/project`;
const briefFile = `${dir}/sessions/leaf-1.brief.json`;

const skill = (name: string, audience: string) =>
	`---\nname: ${name}\ndescription: Use for ${name}.\n${audience}---\nBody.`;

const files = {
	"agent/SYSTEM.md":
		"You operate inside the harness.\n\n<codemode>\nWrap each `tools.bash` call in one codemode script.\n</codemode>\n\n<git>\nKeep history linear.\n</git>\n",
	"agent/roles/root.md": "<role>\nYou are the root at the human's terminal.\n</role>",
	"agent/roles/owner.md": "<role>\nYou are an owner.\n</role>",
	"agent/roles/leaf.md": "<role>\nYou are a leaf on one bounded task.\n</role>",
	"agent/principles/fix-root-causes.md": "---\nwhen: Debugging.\n---\nBody.",
	"agent/principles/ask-the-operator.md":
		"---\nwhen: Stuck on a choice only the operator can make.\nfor: [root, owner]\n---\nBody.",
	"agent/playbooks/align.md": "---\nwhen: Settling a destination with the human.\nfor: [root]\n---\nBody.",
	"agent/playbooks/review-lane.md": "---\nwhen: Reviewing one lane.\nfor: [leaf]\n---\nBody.",
	"agent/skills/domain-modeling/SKILL.md": skill("domain-modeling", "for: [root]\n"),
	"agent/skills/unslop/SKILL.md": skill("unslop", ""),
	"project/.pi/skills/verify-app/SKILL.md": skill("verify-app", "for: [leaf]\n"),
	"sessions/leaf-1.brief.json":
		'{"role":"leaf","goal":"Cap the retries.","facts":"Build with make.","instructions":"Review one diff."}',
};

beforeAll(() => Promise.all(Arr.map(Rec.toEntries(files), ([file, text]) => Bun.write(`${dir}/${file}`, text))));

afterAll(() => Effect.runPromise(Effect.promise(() => Bun.$`rm -rf ${dir}`.quiet())));

const promptFor = (env: Readonly<Record<string, string>>) =>
	Effect.map(agyPromptOf({ binDir: `${agentDir}/bin`, cwd, env }), ({ prompt }) => prompt);

const missingFrom = (prompt: string, texts: ReadonlyArray<string>) =>
	Arr.filter(texts, (text) => !Str.includes(text)(prompt));

test("the root's prompt is SYSTEM.md, its role file, the guides, principles and playbooks, the tools, then its skills", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const prompt = yield* promptFor({ PI_OWNED_WORK_ROLE: "root" });

			const marks = [
				"You operate inside the harness.",
				"You are the root at the human's terminal.",
				"<guides>",
				"- ask-the-operator: Stuck on a choice only the operator can make.",
				"- fix-root-causes: Debugging.",
				"<playbooks-workflow>",
				"- align: Settling a destination with the human.",
				"<tools>",
				"- domain-modeling: Use for domain-modeling.",
			];

			const positions = Arr.getSomes(Arr.map(marks, (mark) => Str.indexOf(mark)(prompt)));

			expect({
				missing: missingFrom(prompt, [...marks, "- unslop: Use for unslop."]),
				positions,
				startsWithShared: Str.startsWith("You operate inside the harness.")(prompt),
				endsWithSkills: Str.endsWith("</available_skills>\n</skills>")(prompt),
				leafOnly: Arr.filter(["You are a leaf", "review-lane", "verify-app"], (text) => Str.includes(text)(prompt)),
			}).toEqual({
				missing: [],
				positions: Arr.sort(positions, Order.Number),
				startsWithShared: true,
				endsWithSkills: true,
				leafOnly: [],
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("a leaf's prompt holds its role file, its brief and its own guides, and nothing only the root reads", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const prompt = yield* promptFor({ PI_OWNED_WORK_ROLE: "leaf", PI_OWNED_WORK_BRIEF: briefFile });

			const held = [
				"You are a leaf on one bounded task.",
				"<work>\nThe user's goal: Cap the retries.\n</work>",
				"<project-facts>\nBuild with make.\n</project-facts>",
				"<instructions>\nReview one diff.\n</instructions>",
				"- review-lane: Reviewing one lane.",
				`<available_skills dir="${cwd}/.pi/skills">\n- verify-app: Use for verify-app.\n</available_skills>`,
				"- unslop: Use for unslop.",
			];

			const rootOnly = ["You are the root", "align", "domain-modeling", "ask-the-operator"];

			expect({
				missing: missingFrom(prompt, held),
				rootOnly: Arr.filter(rootOnly, (text) => Str.includes(text)(prompt)),
			}).toEqual({ missing: [], rootOnly: [] });
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("the tools block names agy's tool for each of pi's file, shell and web tools", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const prompt = yield* promptFor({ PI_OWNED_WORK_ROLE: "leaf" });

			const mapping =
				"- `read` is `read_file`\n- `write` is `write_file`\n- `edit` is `edit_file`\n- `bash` is `run_command`\n- `web_search` is `search_web`";

			expect(missingFrom(prompt, [mapping])).toEqual([]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("the root's prompt starts delegates with ow-spawn by its full path and collects them with hc, and names no pi-only tool use", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const prompt = yield* promptFor({ PI_OWNED_WORK_ROLE: "root" });

			const held = [
				`hc run --bg --name <name> -- ${agentDir}/bin/ow-spawn --role leaf`,
				"hc wait --children all",
				'hc read <name> | grep "^ow-spawn:"',
				"<git>\nKeep history linear.\n</git>",
			];

			expect({
				missing: missingFrom(prompt, held),
				piOnly: Arr.filter(["<codemode>", "tools.bash", "the `delegate` tool", "<ow-spawn>"], (text) =>
					Str.includes(text)(prompt),
				),
			}).toEqual({ missing: [], piOnly: [] });
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("inside pi, the root's prompt starts work with ow and ends its turn, and names neither ow-spawn nor hc wait", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const prompt = yield* promptFor({ PI_OWNED_WORK_ROLE: "root", PI_OWNED_WORK_SOCK: `${dir}/pi-ow-1.sock` });

			const held = [
				"ow watch --name <name>",
				'ow delegate --name "<name>" --role leaf',
				"end your turn",
				"</delegation>\n\n<rules>",
			];

			expect({
				missing: missingFrom(prompt, held),
				standalone: Arr.filter(["ow-spawn", "hc wait --children all", "hc run --bg"], (text) =>
					Str.includes(text)(prompt),
				),
			}).toEqual({ missing: [], standalone: [] });
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("the root's prompt holds pi's delegate and owner rules as a rules block after its delegation block and before its skills", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const prompt = yield* promptFor({ PI_OWNED_WORK_ROLE: "root" });
			const bullets = Arr.map([...delegateGuidelines, ...ownerGuidelines], (rule) => `- ${rule}`);
			const rules = `<rules>\n${Arr.join(bullets, "\n")}\n</rules>`;

			const positions = Arr.getSomes(
				Arr.map(["</delegation>", rules, "<skills>"], (mark) => Str.indexOf(mark)(prompt)),
			);

			expect({ missing: missingFrom(prompt, [rules]), positions }).toEqual({
				missing: [],
				positions: Arr.sort(positions, Order.Number),
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test.each(["owner", "leaf"])("the %s's prompt holds none of pi's delegate rules", (role) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const prompt = yield* promptFor({ PI_OWNED_WORK_ROLE: role });
			const rootOnly = ["<rules>", ...delegateGuidelines, ...ownerGuidelines];

			expect(Arr.filter(rootOnly, (text) => Str.includes(text)(prompt))).toEqual([]);
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);

test.each(["root", "leaf"])("the %s's prompt asks for what the human reads in its reply or its state folder", (role) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const prompt = yield* promptFor({ PI_OWNED_WORK_ROLE: role });

			const sentence =
				"Give anything the human must read or review inline in your reply, or as a file in your state folder, `~/.local/state/pi-agent/<project>/<work>/`, rather than as an agy artifact in your brain folder.";

			expect(missingFrom(prompt, [sentence])).toEqual([]);
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);

test("a leaf's prompt has no way to start delegates", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const prompt = yield* promptFor({ PI_OWNED_WORK_ROLE: "leaf" });
			const rootOnly = ["<delegation>", "ow-spawn", "hc wait --children all", "<codemode>"];

			expect(Arr.filter(rootOnly, (text) => Str.includes(text)(prompt))).toEqual([]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("with no role in its env, the agy prompt is the root's", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const prompt = yield* promptFor({});

			expect({
				prompt,
				asRoot: Str.includes("You are the root at the human's terminal.")(prompt),
			}).toEqual({ prompt: yield* promptFor({ PI_OWNED_WORK_ROLE: "root" }), asRoot: true });
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test.each([
	{ name: "an empty role", env: { PI_OWNED_WORK_ROLE: "" }, failure: "SchemaError" },
	{ name: "a role outside root, owner and leaf", env: { PI_OWNED_WORK_ROLE: "boss" }, failure: "SchemaError" },
	{
		name: "a brief file that does not exist",
		env: { PI_OWNED_WORK_ROLE: "leaf", PI_OWNED_WORK_BRIEF: `${dir}/sessions/gone.brief.json` },
		failure: "BriefUnreadable",
	},
])("with $name, the agy prompt fails with $failure", ({ env, failure }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const error = yield* Effect.flip(promptFor(env));

			expect(error._tag).toBe(failure);
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);

const agyPromptBin = `${import.meta.dirname}/../../../../agent/bin/agy-prompt`;

const rootSession = {
	...Rec.filter(Bun.env, (_value, name) => !Str.startsWith("PI_OWNED_WORK_")(name)),
	PI_OWNED_WORK_ROLE: "root",
};

const printedIn = (workspace: string) =>
	Effect.suspend(() => {
		const run = Bun.spawn([agyPromptBin], { cwd: workspace, env: rootSession, stdout: "pipe", stderr: "ignore" });

		return Effect.all({
			code: Effect.promise(() => run.exited),
			stdout: Effect.promise(() => new Response(run.stdout).text()),
		});
	});

test("agy-prompt prints the same prompt after the workspace's .env sets PI_OWNED_WORK_BRIEF", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const workspace = `${dir}/workspace`;

			yield* fs.makeDirectory(workspace, { recursive: true });

			const before = yield* printedIn(workspace);

			yield* fs.writeFileString(`${workspace}/.env`, `PI_OWNED_WORK_BRIEF=${briefFile}\n`);

			expect({ code: before.code, after: yield* printedIn(workspace) }).toEqual({ code: 0, after: before });
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("with no brief set, a leaf's prompt has no brief blocks", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const prompt = yield* promptFor({ PI_OWNED_WORK_ROLE: "leaf" });

			expect(Str.includes("<work>\n")(prompt)).toBe(false);
		}).pipe(Effect.provide(NodeServices.layer)),
	));
