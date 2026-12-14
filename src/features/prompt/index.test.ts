import { beforeAll, expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";

import { run, scratchFolder, spawned } from "#devtools/testing/index.ts";

const agentDir = scratchFolder("prompt-test");
const sessions = `${agentDir}/sessions`;
const brief = `${sessions}/self.delegate-1.brief.json`;
const target = `${agentDir}/outer/linked/src`;
const personal = "Personal preferences.";
const project = "Private until trusted.";
const instructions = "Review one diff.";

const staged =
	'{"model":{"provider":"antigravity","id":"gemini-4-neon"},"thinking":null,"readOnly":false,"instructions":"Review one diff."}';

const files = {
	"SYSTEM.md": personal,
	"AGENTS.md": "User instructions.",
	"outer/AGENTS.md": "Wrong repo.",
	"outer/plain/AGENTS.md": "Plain folder.",
	"outer/linked/.git": "gitdir: ../.git/worktrees/linked",
	"outer/linked/AGENTS.override.md": "Target repo.",
	"outer/linked/AGENTS.md": "Shadowed.",
	"outer/linked/src/CLAUDE.MD": "Local instructions.",
	"outer/linked/src/.pi/SYSTEM.md": project,
	"principles/fix-root-causes.md": "---\nwhen: Debugging.\n---\nBody.",
	"playbooks/feature.md": "---\nwhen: Building.\n---\nBody.",
	"sessions/self.delegate-1.brief.json": staged,
	"sessions/other.delegate-1.brief.json": staged,
	"sessions/self.delegate-2.brief.json": '{"role":"owner","goal":"Old brief."}',
};

beforeAll(() => Promise.all(Arr.map(Rec.toEntries(files), ([file, text]) => Bun.write(`${agentDir}/${file}`, text))));

const nativePi = `
import { prompt } from "${import.meta.dirname}/extension.ts";

const handlers = {};
prompt(process.env)({ on: (event, handler) => { handlers[event] = handler; } });

const systemPromptOptions = {
	selectedTools: [], hiddenTools: [], toolSnippets: {}, toolGuidelines: {}, promptGuidelines: [],
	customPrompt: process.env.RESOLVED_SYSTEM, appendSystemPrompt: "", sections: {},
	cwd: process.env.TARGET_CWD, contextFiles: [], skills: [],
};
const event = { type: "before_agent_start", messageType: "user", prompt: "Assignment.", systemPrompt: "", systemPromptOptions };
const ctx = { hasUI: false, sessionManager: { getSessionDir: () => "${sessions}", getSessionId: () => "self" } };

try {
	await handlers.before_agent_start(event, ctx);
	console.log(JSON.stringify({ prompt: systemPromptOptions.customPrompt, files: systemPromptOptions.contextFiles.map(({ content }) => content) }));
} catch (error) {
	console.log(JSON.stringify({ failure: error._tag }));
}
`;

const Reply = Schema.fromJsonString(
	Schema.Struct({
		prompt: Schema.optionalKey(Schema.String),
		files: Schema.String.pipe(Schema.Array, Schema.optionalKey),
		failure: Schema.optionalKey(Schema.String),
	}),
);

const nativePrompt = ({
	level,
	briefPath,
	system = personal,
	cwd = target,
}: {
	readonly level: "1" | "2" | "3";
	readonly briefPath?: string | undefined;
	readonly system?: string;
	readonly cwd?: string;
}) =>
	Effect.gen(function* () {
		const identity =
			level === "1" ? {} : { PI_OWNED_WORK_LEVEL: level, PI_OWNED_WORK_ROLE: "worker", PI_OWNED_WORK_SLICE: "s" };

		const { stdout, stderr, code } = yield* spawned({
			command: [process.execPath, "-e", nativePi],
			env: {
				HOME: agentDir,
				PATH: Bun.env["PATH"] ?? "",
				PI_CODING_AGENT_DIR: agentDir,
				RESOLVED_SYSTEM: system,
				TARGET_CWD: cwd,
				...identity,
				PI_OWNED_WORK_BRIEF: briefPath,
			},
		});

		return code === 0 ? yield* Schema.decodeEffect(Reply)(stdout) : yield* Effect.die(stderr);
	});

test("the primary keeps Pi's resolved system prompt without a role, workflow or assignment", () =>
	run(
		Effect.gen(function* () {
			const result = yield* nativePrompt({ level: "1" });

			expect(result).toEqual({ prompt: personal, files: [] });
		}),
	));

test("outside git, only the user and the worker's own directory supply context", () =>
	run(
		Effect.gen(function* () {
			const result = yield* nativePrompt({ level: "2", briefPath: brief, cwd: `${agentDir}/outer/plain` });

			expect(result.files).toEqual(["User instructions.", "Plain folder."]);
		}),
	));

test.each(["2", "3"] as const)(
	"level %s gets the shared prompt, trusted override and profile once, but not the task",
	(level) =>
		run(
			Effect.gen(function* () {
				const result = yield* nativePrompt({ level, briefPath: brief, system: project });

				expect(result).toEqual({
					prompt: `${personal}\n\n${project}\n\nYou are a worker. Your final reply goes to your parent.\n\n<instructions>\n${instructions}\n</instructions>`,
					files: ["User instructions.", "Target repo.", "Local instructions."],
				});
			}),
		),
);

test("a worker includes personal preferences once when Pi resolved no project override", () =>
	run(
		Effect.gen(function* () {
			const result = yield* nativePrompt({ level: "2", briefPath: brief });

			expect(result.prompt).toStartWith(`${personal}\n\nYou are a worker.`);
			expect(result.prompt).not.toContain(project);
		}),
	));

test.each([
	{ name: "a missing brief marker", briefPath: undefined, failure: "SchemaError" },
	{
		name: "another session's brief",
		briefPath: `${sessions}/other.delegate-1.brief.json`,
		failure: "BriefUnreadable",
	},
	{ name: "a legacy brief", briefPath: `${sessions}/self.delegate-2.brief.json`, failure: "BriefUnreadable" },
])("a native worker refuses $name", ({ briefPath, failure }) =>
	run(
		Effect.gen(function* () {
			const result = yield* nativePrompt({ level: "2", briefPath });

			expect(result).toEqual({ failure });
		}),
	),
);
