import { beforeAll, expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

import { run, scratchFolder } from "#devtools/testing/index.ts";
import { loadSkills, stageAgyContext } from "#src/client/pi/index.ts";
import { delegateGuidelines } from "#src/features/owned-work/index.ts";
import { skillsSection } from "#src/features/prompt/skills.ts";
import { agyPromptOf, agySkillEnv } from "./index.ts";

const dir = scratchFolder("agy-prompt-test");
const agentDir = `${dir}/agent`;
const cwd = `${dir}/project`;
const brief = `${dir}/sessions/self.delegate-1.brief.json`;
const readOnlyBrief = `${dir}/sessions/self.delegate-2.brief.json`;
const personal = "Personal preferences.";
const profile = "Review one diff.";

const staged = (readOnly: boolean) =>
	`{"model":{"provider":"antigravity","id":"gemini-4-neon"},"thinking":null,"readOnly":${String(readOnly)},"instructions":"${profile}"}`;

const files = {
	[`${dir}/AGENTS.md`]: "Unrelated enclosing project.",
	[`${cwd}/.git`]: "gitdir: ../linked",
	[`${cwd}/AGENTS.md`]: "Target instructions.",
	[`${agentDir}/SYSTEM.md`]: personal,
	[`${agentDir}/skills/domain-modeling/SKILL.md`]:
		"---\nname: domain-modeling\ndescription: Domain modeling.\nfor: [root]\n---\nBody.",
	[`${agentDir}/skills/hidden/SKILL.md`]:
		"---\nname: hidden\ndescription: Hidden skill.\ndisable-model-invocation: true\n---\nBody.",
	[brief]: staged(false),
	[readOnlyBrief]: staged(true),
};

beforeAll(() =>
	run(
		Effect.gen(function* () {
			yield* Effect.forEach(Rec.toEntries(files), ([file, text]) => Effect.promise(() => Bun.write(file, text)));

			const { skills } = loadSkills({ cwd, agentDir, includeDefaults: true, skillPaths: [] });

			yield* Effect.forEach([brief, readOnlyBrief], (file) =>
				stageAgyContext(file, {
					cwd,
					shared: `${personal}\n\nProject system.`,
					appendSystemPrompt: "Pi addendum.",
					contextFiles: [{ path: `${cwd}/AGENTS.md`, content: "Local constraints." }],
					skills: Option.getOrUndefined(skillsSection(skills)),
				}),
			);
			yield* Effect.promise(() =>
				Bun.write(`${cwd}/.pi/skills/late/SKILL.md`, "---\nname: late\ndescription: Not staged.\n---\nBody."),
			);
		}),
	),
);

const worker = {
	PI_OWNED_WORK_ROLE: "worker",
	PI_OWNED_WORK_LEVEL: "2",
	PI_OWNED_WORK_SLICE: "s",
	PI_OWNED_WORK_AGY_AGENT: "pi-worker",
	PI_OWNED_WORK_AGY_LOG: `${dir}/self.agy.log`,
	PI_OWNED_WORK_SOCK: `${dir}/pi.sock`,
	PI_OWNED_WORK_BRIEF: brief,
};

const root = { PI_OWNED_WORK_ROLE: "root", PI_OWNED_WORK_SOCK: `${dir}/root.sock` };
const last = { ...worker, PI_OWNED_WORK_LEVEL: "3" };
const readOnly = { ...worker, PI_OWNED_WORK_BRIEF: readOnlyBrief, PI_OWNED_WORK_AGY_AGENT: "pi-read-only" };

type Env = Readonly<Record<string, string | undefined>>;

const rootEnv = Effect.fn("rootEnv")(function* (folder: string) {
	const { skills } = loadSkills({ cwd: folder, agentDir, includeDefaults: true, skillPaths: [] });
	const resolved = yield* agySkillEnv(folder, skills);

	return { ...root, ...resolved };
});

const promptFor = (env: Env, folder = cwd) =>
	Effect.gen(function* () {
		const isRoot = env["PI_OWNED_WORK_ROLE"] === "root";
		const resolved = isRoot && !("PI_AGY_PRIMARY_SKILLS" in env) ? yield* rootEnv(folder) : env;

		return yield* agyPromptOf({ agentDir, cwd: folder, env: resolved, role: isRoot ? "root" : "worker" });
	});

test("an ACP primary sees the target worktree's instructions once, not the enclosing project's", () =>
	run(
		Effect.gen(function* () {
			const prompt = yield* promptFor(root);

			expect(Str.split(prompt, "Target instructions.")).toHaveLength(2);
			expect(prompt).not.toContain("Unrelated enclosing project.");
		}),
	));

const cases = [
	{ name: "primary", env: root, delegate: true, editable: true },
	{ name: "worker at level 2", env: worker, delegate: true, editable: true },
	{ name: "worker at level 3", env: last, delegate: false, editable: true },
	{ name: "read-only worker", env: readOnly, delegate: false, editable: false },
];

test.each(cases)(
	"the $name sees shared preferences, skills, ow jobs and only its available tools",
	({ env, delegate, editable }) =>
		run(
			Effect.gen(function* () {
				const prompt = yield* promptFor(env);

				expect(prompt).toStartWith(personal);
				expect(prompt).toContain("- domain-modeling: Domain modeling.");
				expect(prompt).not.toContain("- hidden:");
				expect(prompt).toContain("`/skill:<name>` or `/skills:<name>`");
				expect(prompt).toContain("- `bash` is `run_command`");
				expect(prompt).toContain("- `read` is `read_file`");
				expect(prompt).toContain("- `web_search` is `search_web`");

				for (const command of ["watch", "serve", "group", "cancel", "ls"]) {
					expect(prompt).toContain(`\`ow ${command}`);
				}

				expect(prompt).toContain("`ow wait [--timeout <s>] [<ref>...]` hands you no result.");
				expect(prompt).toContain("end your turn. pi wakes you with each result");
				expect(prompt).toContain("- `--deadline`:");
				expect(prompt).toContain("- `--ready`:");
				expect(Str.includes("This assignment is read-only.")(prompt)).toBe(!editable);
				expect(Str.includes("write_file")(prompt)).toBe(editable);
				expect(Str.includes("edit_file")(prompt)).toBe(editable);
				expect(Str.includes("ow delegate")(prompt)).toBe(delegate);
				expect(Str.includes("ow select_work")(prompt)).toBe(env === root);
				expect(Str.includes("<rules>")(prompt)).toBe(delegate);
				expect(Str.includes("--model")(prompt)).toBe(delegate);
				expect(prompt).not.toMatch(
					/--(?:role|goal|state|design|reviews|allow-publish)\b|<role>|<work>|<guides>|<principles|<playbooks/u,
				);
			}),
		),
);

test.each([root, worker])("the $PI_OWNED_WORK_ROLE gets the native delegate guidelines and flags", (env) =>
	run(
		Effect.gen(function* () {
			const prompt = yield* promptFor(env);

			for (const line of delegateGuidelines) {
				expect(prompt).toContain(line);
			}

			for (const name of [
				"name",
				"model",
				"thinking",
				"instructions-file",
				"message",
				"continues",
				"group",
				"cwd",
			]) {
				expect(prompt).toContain(`- \`--${name}\`:`);
			}

			for (const alias of ["astra", "neon", "opus", "fable"]) {
				expect(prompt).toContain(`\`${alias}\``);
			}

			expect(prompt).toContain("ow delegate --continues <ref>");
			expect(prompt).toContain("--message-file - <<'EOF'");
		}),
	),
);

test.each([worker, last, readOnly])(
	"$PI_OWNED_WORK_AGY_AGENT level $PI_OWNED_WORK_LEVEL uses only Pi's staged context and profile",
	(env) =>
		run(
			Effect.gen(function* () {
				const prompt = yield* promptFor(env);

				const marks = [
					personal,
					"Project system.",
					`<instructions>\n${profile}\n</instructions>`,
					"<tools>",
					"Pi addendum.",
					`<project_instructions path="${cwd}/AGENTS.md">\nLocal constraints.`,
					"<skills>",
				];

				for (const mark of marks) {
					expect(Str.split(prompt, mark)).toHaveLength(2);
				}

				const positions = Arr.getSomes(Arr.map(marks, (mark) => Str.indexOf(mark)(prompt)));

				expect(Arr.every(positions, (index, at) => index > (positions[at - 1] ?? -1))).toBe(true);
				expect(prompt).not.toContain("Not staged.");
			}),
		),
);

test.each([
	{ name: "another cwd", env: worker, folder: dir, failure: "BriefUnreadable" },
	{ name: "a missing brief", env: { ...worker, PI_OWNED_WORK_BRIEF: `${dir}/absent` }, failure: "BriefUnreadable" },
	{ name: "a missing brief marker", env: { ...worker, PI_OWNED_WORK_BRIEF: undefined }, failure: "SchemaError" },
	{ name: "a fourth level", env: { ...worker, PI_OWNED_WORK_LEVEL: "4" }, failure: "SchemaError" },
])("the worker prompt refuses $name", ({ env, folder, failure }) =>
	run(
		Effect.gen(function* () {
			const error = yield* Effect.flip(promptFor(env, folder));

			expect(error).toMatchObject({ _tag: failure });
		}),
	),
);

test.each([
	{ env: { ...worker, PI_OWNED_WORK_BRIEF: readOnlyBrief }, expected: "pi-read-only" },
	{ env: { ...readOnly, PI_OWNED_WORK_BRIEF: brief }, expected: "pi-worker" },
])("the worker prompt refuses an agent mismatch when the profile requires $expected", ({ env, expected }) =>
	run(
		Effect.gen(function* () {
			const error = yield* Effect.flip(promptFor(env));

			expect(error._tag).toBe("PromptMismatch");
			expect(error.message).toContain(`requires ${expected}`);
		}),
	),
);

test("the primary prompt omits the skills block when Pi selected no visible skills", () =>
	run(
		Effect.gen(function* () {
			const empty = yield* agySkillEnv(cwd, []);
			const prompt = yield* agyPromptOf({ agentDir, cwd, env: { ...root, ...empty }, role: "root" });

			expect(prompt).not.toContain("<skills>");
		}),
	));

test.each([
	{ name: "missing primary skills", skills: undefined, failure: "PromptMismatch" },
	{ name: "malformed primary skills", skills: "not-json", failure: "SchemaError" },
	{ name: "primary skills for another cwd", skills: `{"cwd":"${dir}"}`, failure: "PromptMismatch" },
])("the primary prompt refuses $name", ({ skills, failure }) =>
	run(
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				agyPromptOf({ agentDir, cwd, env: { ...root, PI_AGY_PRIMARY_SKILLS: skills }, role: "root" }),
			);

			expect(error).toMatchObject({ _tag: failure });
		}),
	),
);
