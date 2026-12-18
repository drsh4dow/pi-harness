import { beforeAll, expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { run, scratchFolder, spawned } from "#devtools/testing/index.ts";
import { readAgyContext } from "#src/client/pi/index.ts";

const agentDir = scratchFolder("prompt-test");
const sessions = `${agentDir}/sessions`;
const brief = `${sessions}/self.delegate-1.brief.json`;
const readOnly = `${sessions}/self.delegate-2.brief.json`;
const opening = "You are a coding agent operating inside a custom harness.";
const shared = "<non_negotiables>\nCode.\n</non_negotiables>";
const personal = `${opening}\n\n${shared}\n\n<primary>\nPrimary only.\n</primary>`;
const identity = "You are a worker. Your final reply goes to your parent.";
const version = "<!-- pi-routing:v2 -->";

const staged =
	'{"model":{"provider":"antigravity","id":"gemini-4-neon"},"thinking":null,"readOnly":false,"instructions":"Review one diff."}';

const files = {
	"SYSTEM.md": personal,
	"pstack/principles/odd-name.md":
		"---\ndescription: 'Allow <tag> & \"quotes\".'\n---\n# Another title\nPrivate body.",
	"pstack/playbooks/new-book.md": "---\ndescription: Try the new book.\n---\nPrivate steps.",
	"incomplete/SYSTEM.md": "### Shared triggers\nCode.\n\n## Playbooks\nFeature.",
	"unreadable/SYSTEM.md/file": "",
	"sessions/self.delegate-1.brief.json": staged,
	"sessions/self.delegate-2.brief.json": Str.replace("false", "true")(staged),
	"sessions/other.delegate-1.brief.json": staged,
	"sessions/self.legacy.brief.json": '{"role":"owner","goal":"Old brief."}',
};

beforeAll(() => Promise.all(Arr.map(Rec.toEntries(files), ([file, text]) => Bun.write(`${agentDir}/${file}`, text))));

const setup = `
import { prompt } from "${import.meta.dirname}/extension.ts";

const handlers = {};
const load = () => prompt(process.env)({ on: (event, handler) => { handlers[event] = handler; } });
load();

const options = {
	selectedTools: process.env.PI_OWNED_WORK_AGY_AGENT ? ["edit"] : ["read"],
	hiddenTools: [], toolSnippets: {}, toolGuidelines: {}, promptGuidelines: [],
	customPrompt: "Private project SYSTEM.md", appendSystemPrompt: "Project addendum", sections: {},
	cwd: "/project", contextFiles: [{path:"AGENTS.md",content:"Ambient."}],
	skills: [
		{name:"receiving-slip",description:"Crate slips.",filePath:"/project/.pi/skills/receiving-slip/SKILL.md"},
		{name:"hidden",description:"Explicit only.",filePath:"/project/hidden.md",disableModelInvocation:true},
	],
};
const ctx = { sessionManager: { getSessionDir: () => "${sessions}", getSessionId: () => "self" } };
`;

const nativePi = `${setup}
let failure;
try {
	await handlers.before_agent_start({systemPromptOptions:options}, ctx);
} catch (error) {
	failure=error._tag;
}
console.log(JSON.stringify({ prompt: options.customPrompt, files: options.contextFiles, append:options.appendSystemPrompt, forced:options.forceSystemPrompt, skills:options.sections.skills, failure }));
`;

const lifecycle = `${setup}
const turns = [];
options.model = { provider: "fake", id: "first", name: "First" };

const turn = async (label, input = options) => {
	await Bun.write(process.env.PI_CODING_AGENT_DIR + "/pstack/principles/when.md", "---\\ndescription: " + label + "\\n---\\n");
	const next = { ...input, sections: {} };
	await handlers.before_agent_start({ systemPromptOptions: next }, ctx);
	turns.push(next.customPrompt.match(/when: (\\w+)/)?.[1]);
};

await turn("initial");
await turn("unchanged", structuredClone(options));
options.model.id = "second";
await turn("model");
options.selectedTools.push("bash");
await turn("tools");
options.hiddenTools.push("bash");
await turn("hidden");
options.cwd = "/next";
await turn("cwd");
ctx.sessionManager.getSessionId = () => "other";
await turn("session");
load();
await turn("reload");
Object.assign(process.env, {
	PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_ROLE: "worker", PI_OWNED_WORK_SLICE: "s",
	PI_OWNED_WORK_BRIEF: "${sessions}/other.delegate-1.brief.json"
});
await turn("worker");
console.log(JSON.stringify(turns));
`;

test("routing reuses one snapshot until model, tools, cwd, session, extension or role changes", () =>
	run(
		Effect.gen(function* () {
			const dir = `${agentDir}/lifecycle`;

			const { code, stdout } = yield* spawned({
				command: [process.execPath, "-e", lifecycle],
				env: { HOME: dir, PI_CODING_AGENT_DIR: dir },
			});

			expect(code).toBe(0);

			const turns = Str.split(Str.trim(stdout), "\n").at(-1) ?? "";
			const decoded = yield* Schema.decodeEffect(Schema.String.pipe(Schema.Array, Schema.fromJsonString))(turns);

			expect(decoded).toEqual([
				"initial",
				"initial",
				"model",
				"tools",
				"hidden",
				"cwd",
				"session",
				"reload",
				"worker",
			]);
		}),
	));

const Reply = Schema.fromJsonString(
	Schema.Struct({
		prompt: Schema.String,
		files: Schema.Array(Schema.Unknown),
		append: Schema.String,
		forced: Schema.optionalKey(Schema.String),
		skills: Schema.optionalKey(Schema.String),
		failure: Schema.optionalKey(Schema.String),
	}),
);

const nativePrompt = ({
	level,
	briefPath,
	agy = false,
	dir = agentDir,
}: {
	readonly level: "1" | "2" | "3";
	readonly briefPath?: string | undefined;
	readonly dir?: string;
	readonly agy?: boolean;
}) =>
	Effect.gen(function* () {
		const worker =
			level === "1" ? {} : { PI_OWNED_WORK_LEVEL: level, PI_OWNED_WORK_ROLE: "worker", PI_OWNED_WORK_SLICE: "s" };

		const { stdout, stderr, code } = yield* spawned({
			command: [process.execPath, "-e", nativePi],
			env: {
				HOME: agentDir,
				PATH: Bun.env["PATH"] ?? "",
				PI_CODING_AGENT_DIR: dir,
				...worker,
				PI_OWNED_WORK_BRIEF: briefPath,
				PI_OWNED_WORK_AGY_AGENT: agy ? "pi-worker" : undefined,
			},
		});

		expect(code).toBe(0);

		const lines = Str.split(Str.trim(stdout), "\n");
		const result = yield* Schema.decodeEffect(Reply)(lines.at(-1) ?? "");

		expect(result).toMatchObject({ files: [], append: "" });
		expect(result.forced).toBeUndefined();

		return { ...result, log: stdout + stderr };
	});

test("the personal system prompt replaces the project override", () =>
	run(
		Effect.gen(function* () {
			const result = yield* nativePrompt({ level: "1" });

			expect(result.prompt).toStartWith(personal);
			expect(result.prompt).toContain('odd-name: Allow &lt;tag&gt; &amp; "quotes".');
			expect(result.prompt).toContain("new-book: Try the new book.");
			expect(result.prompt).not.toContain("Private");
			expect(result.skills).toContain("receiving-slip");
		}),
	));

test.each(["2", "3"] as const)(
	"level %s gets shared triggers, principles, playbooks and skills but no profile or primary framing",
	(level) =>
		run(
			Effect.gen(function* () {
				for (const briefPath of [brief, readOnly]) {
					const result = yield* nativePrompt({ level, briefPath });

					expect(result.prompt).toStartWith(`${opening}\n\n<role>\n${identity}`);
					expect(result.prompt).toContain(shared);
					expect(result.prompt).toContain("odd-name:");
					expect(result.prompt).toContain("new-book:");
					expect(result.prompt).not.toMatch(/Private|Primary only|Review one diff/u);
					expect(Str.includes("read-only")(result.prompt)).toBe(briefPath === readOnly);
					expect(result.skills).toContain("receiving-slip");
				}
			}),
		),
);

test("an ACP worker stages visible skills even when native Pi cannot read them", () =>
	run(
		Effect.gen(function* () {
			const result = yield* nativePrompt({ level: "2", briefPath: brief, agy: true });
			const context = yield* readAgyContext({ cwd: "/project", brief, level: 2, readOnly: false });

			expect(result.skills).toBeUndefined();
			expect(context.section).toContain("receiving-slip");
			expect(context.section).not.toContain("Explicit only.");
			expect(context.skillRefs).toEqual([
				{ kind: "skill", name: "receiving-slip", path: "/project/.pi/skills/receiving-slip/SKILL.md" },
			]);
		}),
	));

test("a missing shared block warns and omits the whole slice", () =>
	run(
		Effect.gen(function* () {
			const result = yield* nativePrompt({ level: "2", briefPath: brief, dir: `${agentDir}/incomplete` });

			expect(result.log).toContain("Omitting worker routing instructions");
			expect(result.prompt).toBe(`${opening}\n\n<role>\n${identity}\n</role>\n\n${version}`);
		}),
	));

test.each([
	{ name: "a missing brief marker", briefPath: undefined, failure: "SchemaError" },
	{
		name: "another session's brief",
		briefPath: `${sessions}/other.delegate-1.brief.json`,
		failure: "BriefUnreadable",
	},
	{ name: "a legacy brief", briefPath: `${sessions}/self.legacy.brief.json`, failure: "BriefUnreadable" },
	{ name: "an unreadable SYSTEM.md", briefPath: brief, failure: "SourceRefused" },
])("a worker keeps safe defaults on $name", ({ briefPath, failure }) =>
	run(
		Effect.gen(function* () {
			const dir = failure === "SourceRefused" ? `${agentDir}/unreadable` : agentDir;
			const result = yield* nativePrompt({ level: "2", briefPath, dir });

			expect(result.failure).toBe(failure);
			expect(result.prompt).toStartWith(`${opening}\n\n<role>\n${identity}`);
			expect(result.skills).toBeUndefined();
		}),
	),
);
