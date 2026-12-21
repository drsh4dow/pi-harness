import { beforeAll, expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { run, scratchFolder } from "#devtools/testing/index.ts";
import { loadSkills, stageAgyContext } from "#src/client/pi/index.ts";
import { delegateGuidelines } from "#src/features/owned-work/index.ts";
import { preambleOf } from "#src/features/prompt/compose.ts";
import { skillsSection } from "#src/features/prompt/skills.ts";
import { agyPromptOf, agySkillEnv } from "./index.ts";

const dir = scratchFolder("agy-prompt-test");
const agentDir = `${dir}/agent`;
const cwd = `${dir}/project`;
const brief = `${dir}/sessions/self.delegate-1.brief.json`;
const readOnlyBrief = `${dir}/sessions/self.delegate-2.brief.json`;
const lastBrief = `${dir}/sessions/self.delegate-3.brief.json`;
const identity = "You are a worker. Your final reply goes to your parent.";
const personal = "Personal preferences.";
const profile = "Review one diff.";

const staged = (readOnly: boolean) =>
	`{"model":{"provider":"antigravity","id":"gemini-4-neon"},"thinking":null,"readOnly":${String(readOnly)},"instructions":"${profile}"}`;

const files = {
	[`${dir}/AGENTS.md`]: "Unrelated enclosing project.",
	[`${cwd}/.git`]: "gitdir: ../linked",
	[`${cwd}/AGENTS.md`]: "Target instructions.",
	[`${agentDir}/SYSTEM.md`]: personal,
	[`${agentDir}/primary.md`]: "Primary only.",
	[`${agentDir}/worker.md`]: "Worker only.",
	[`${agentDir}/skills/domain-modeling/SKILL.md`]:
		"---\nname: domain-modeling\ndescription: Domain modeling.\nfor: [root]\n---\nBody.",
	[`${agentDir}/skills/hidden/SKILL.md`]:
		"---\nname: hidden\ndescription: Hidden skill.\ndisable-model-invocation: true\n---\nBody.",
	[brief]: staged(false),
	[readOnlyBrief]: staged(true),
	[lastBrief]: staged(false),
};

beforeAll(() =>
	run(
		Effect.gen(function* () {
			yield* Effect.forEach(Rec.toEntries(files), ([file, text]) => Effect.promise(() => Bun.write(file, text)));

			const { skills } = loadSkills({ cwd, agentDir, includeDefaults: true, skillPaths: [] });

			yield* Effect.forEach([brief, readOnlyBrief, lastBrief], (file) =>
				Effect.gen(function* () {
					const level = file === lastBrief ? 3 : 2;
					const readOnly = file === readOnlyBrief;
					yield* stageAgyContext(file, {
						cwd,
						brief: file,
						level,
						role: "worker",
						readOnly,
						preamble: yield* preambleOf(agentDir, { role: "worker", level, readOnly }),
						section: Option.getOrUndefined(skillsSection(skills)),
						skillRefs: [
							{ kind: "skill", name: "domain-modeling", path: `${agentDir}/skills/domain-modeling/SKILL.md` },
						],
					});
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
const last = { ...worker, PI_OWNED_WORK_LEVEL: "3", PI_OWNED_WORK_BRIEF: lastBrief };
const readOnly = { ...worker, PI_OWNED_WORK_BRIEF: readOnlyBrief, PI_OWNED_WORK_AGY_AGENT: "pi-read-only" };

type Env = Readonly<Record<string, string | undefined>>;

const rootEnv = Effect.fn("rootEnv")(function* (folder: string) {
	const { skills } = loadSkills({ cwd: folder, agentDir, includeDefaults: true, skillPaths: [] });
	const resolved = yield* agySkillEnv(agentDir, { cwd: folder, skills });

	return { ...root, ...resolved };
});

const promptFor = (env: Env, folder = cwd) =>
	Effect.gen(function* () {
		const isRoot = env["PI_OWNED_WORK_ROLE"] === "root";
		const resolved = isRoot && !("PI_AGY_PRIMARY_SKILLS" in env) ? yield* rootEnv(folder) : env;

		const { prompt } = yield* agyPromptOf({ agentDir, cwd: folder, env: resolved, role: isRoot ? "root" : "worker" });

		return prompt;
	});

test("an ACP primary sees neither the target worktree's instructions nor the enclosing project's", () =>
	run(
		Effect.gen(function* () {
			const prompt = yield* promptFor(root);

			expect(prompt).not.toContain("Target instructions.");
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

				expect(prompt).toContain(personal);
				expect(prompt).toContain(env === root ? "Primary only." : "Worker only.");
				expect(prompt).not.toContain(env === root ? "Worker only." : "Primary only.");
				expect(Str.includes(identity)(prompt)).toBe(env !== root);
				expect(prompt).toContain("domain-modeling: Domain modeling.");
				expect(prompt).not.toContain("\nhidden:");
				expect(prompt).toContain("/skill:name or /skills:name");

				const [tools] = yield* Effect.fromOption(
					Str.match(/(?:<rules>.*<\/rules>\s*)?<tools>.*<\/tools>/su)(prompt),
				);

				expect(tools).not.toMatch(/`|##|^- |&(?:quot|apos);/mu);
				expect(tools).toContain("run_command for bash");
				expect(tools).toContain("read_file for read");
				expect(tools).toContain("search_web for web_search");
				expect(tools).toContain("curl -sL");
				expect(tools).toContain("&amp;&amp; ow watch --name tests -- bun test");

				for (const command of ["watch", "serve", "group", "cancel", "ls"]) {
					expect(tools).toContain(`ow ${command}`);
				}

				expect(tools).toContain("ow wait [--timeout &lt;s&gt;] [&lt;ref&gt;...]");
				expect(tools).toContain("readiness, not results");
				expect(tools).toContain("end your turn");
				expect(tools).toContain("Never cancel work for slow progress alone.");
				expect(tools).toContain("--deadline: Time limit in seconds");
				expect(tools).toContain("--ready: Output text to wait for");
				expect(tools).toContain("-- &lt;cmd...&gt;: Shell command");
				expect(Str.includes("This assignment is read-only.")(prompt)).toBe(!editable);
				expect(Str.includes("write_file")(prompt)).toBe(editable);
				expect(Str.includes("edit_file")(prompt)).toBe(editable);
				expect(Str.includes("ow delegate")(prompt)).toBe(delegate);
				expect(Str.includes("ow select_work")(prompt)).toBe(env === root);
				expect(Str.includes("<rules>")(prompt)).toBe(delegate);
				expect(Str.includes("--model")(prompt)).toBe(delegate);
				expect(prompt).not.toMatch(
					/--(?:role|goal|state|design|reviews|allow-publish)\b|<work>|<guides>|<principles|<playbooks/u,
				);
			}),
		),
);

test.each([root, worker])("the $PI_OWNED_WORK_ROLE gets the native delegate guidelines and flags", (env) =>
	run(
		Effect.gen(function* () {
			const prompt = yield* promptFor(env);

			for (const line of delegateGuidelines) {
				expect(prompt).toContain(Str.replaceAll("`", "")(line));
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
				expect(prompt).toContain(`--${name}:`);
			}

			for (const alias of ["astra", "neon", "opus", "fable"]) {
				expect(prompt).toContain(`${alias} (`);
			}

			expect(prompt).toContain("ow delegate --continues &lt;ref&gt;");
			expect(prompt).toContain("--message-file - &lt;&lt;'EOF'");
		}),
	),
);

test.each([worker, last, readOnly])(
	"$PI_OWNED_WORK_AGY_AGENT level $PI_OWNED_WORK_LEVEL uses only Pi's staged routing without the profile",
	(env) =>
		run(
			Effect.gen(function* () {
				const prompt = yield* promptFor(env);

				expect(prompt).toContain(personal);
				expect(prompt).not.toContain(profile);
				expect(prompt).not.toContain("Target instructions.");
				expect(prompt).toContain("</tools>\n\n<skills>\n");
				expect(prompt).not.toContain("Not staged.");
			}),
		),
);

test.each([
	{ name: "a stale level", env: { ...worker, PI_OWNED_WORK_LEVEL: "3" }, failure: "BriefUnreadable" },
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

test.each([
	{ name: "brief", fields: { brief }, failure: "BriefUnreadable" },
	{ name: "authority", fields: { readOnly: true }, failure: "BriefUnreadable" },
	{ name: "role", fields: { role: "root" }, failure: "SchemaError" },
	{ name: "v2", fields: { preamble: `${identity}\n<!-- pi-routing:v2 -->` }, failure: "PromptMismatch" },
	{ name: "legacy", fields: { preamble: "", shared: personal }, failure: "SchemaError" },
])("worker staging rejects stale $name data without a root fallback", ({ name, fields, failure }) =>
	run(
		Effect.gen(function* () {
			const file = `${dir}/sessions/self.${name}.brief.json`;

			const stored = {
				cwd,
				brief: file,
				role: "worker",
				level: 2,
				readOnly: false,
				preamble: identity,
				skillRefs: [],
				...fields,
			};

			const json = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(stored);

			yield* Effect.promise(() => Bun.write(file, staged(false)));
			yield* Effect.promise(() => Bun.write(`${file}.context`, json));

			const error = yield* Effect.flip(promptFor({ ...worker, PI_OWNED_WORK_BRIEF: file }));

			expect(error._tag).toBe(failure);
		}),
	),
);

test.each(["SYSTEM.md", "primary.md"])("the agy primary requires %s even before the first turn", (file) =>
	run(
		Effect.gen(function* () {
			const folder = `${dir}/missing-${file}`;
			const other = file === "SYSTEM.md" ? "primary.md" : "SYSTEM.md";

			yield* Effect.promise(() => Bun.write(`${folder}/${other}`, "Present."));

			const error = yield* Effect.flip(agySkillEnv(folder, { cwd, skills: [] }));

			expect(error._tag).toBe("InstructionsUnavailable");
			expect(error.message).toContain(file);
		}),
	),
);

test("the primary prompt omits the skills block when Pi selected no visible skills", () =>
	run(
		Effect.gen(function* () {
			const empty = yield* agySkillEnv(agentDir, { cwd, skills: [] });
			const { prompt } = yield* agyPromptOf({ agentDir, cwd, env: { ...root, ...empty }, role: "root" });

			expect(prompt).not.toContain("<skills>");
		}),
	));

test.each([
	{ name: "missing primary skills", skills: undefined, failure: "PromptMismatch" },
	{
		name: "legacy primary prompt",
		skills: `{"cwd":"${cwd}","preamble":"Old.<!-- pi-routing:v2 -->","skillRefs":[]}`,
		failure: "PromptMismatch",
	},
	{ name: "malformed primary skills", skills: "not-json", failure: "SchemaError" },
	{
		name: "primary skills for another cwd",
		skills: `{"cwd":"${dir}","preamble":"Other.","skillRefs":[]}`,
		failure: "PromptMismatch",
	},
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
