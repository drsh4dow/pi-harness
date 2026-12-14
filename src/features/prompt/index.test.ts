import { beforeAll, expect, test } from "bun:test";

import type { NormalizedBuildSystemPromptOptions } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { scratchFolder, spawned } from "#devtools/testing/index.ts";
import { Design, type StagedBrief } from "#src/client/pi/index.ts";
import type { Role } from "#src/features/owned-work/index.ts";
import { compose } from "./compose.ts";
import { layersOf } from "./extension.ts";

const agentDir = scratchFolder("prompt-layers-test");

const files = {
	"SYSTEM.md": "Personal preferences.",
	"AGENTS.md": "User instructions.",
	"outer/AGENTS.md": "Wrong repo.",
	"outer/plain/AGENTS.md": "Plain folder.",
	"outer/linked/.git": "gitdir: ../.git/worktrees/linked",
	"outer/linked/AGENTS.override.md": "Target repo.",
	"outer/linked/AGENTS.md": "Shadowed.",
	"outer/linked/src/CLAUDE.MD": "Local instructions.",
	"outer/linked/src/.pi/SYSTEM.md": "Private until trusted.",
	"roles/owner.md": "<role>\nowner\n</role>",
	"roles/leaf.md": "<role>\nleaf\n</role>",
	"principles/fix-root-causes.md": "---\nwhen: Debugging.\n---\nBody.",
	"playbooks/feature.md": "---\nwhen: Building.\n---\nBody.",
	"sessions/self.delegate-1.brief.json": '{"role":"leaf","goal":"Cap the retries.","sharedDocuments":[]}',
	"sessions/other.delegate-1.brief.json": '{"role":"leaf","goal":"Cap the retries.","sharedDocuments":[]}',
	"sessions/self.delegate-2.brief.json":
		'{"role":"owner","goal":"Cap the retries.","design":{"_tag":"Yours"},"stepsFile":"/s/self.steps.md"}',
};

beforeAll(() => Promise.all(Arr.map(Rec.toEntries(files), ([file, text]) => Bun.write(`${agentDir}/${file}`, text))));

const leafBrief: StagedBrief = {
	role: "leaf",
	goal: "Cap the retries.",
	state: Option.none(),
	facts: Option.none(),
	destinationFile: Option.none(),
	sharedDocuments: [],
	instructions: Option.none(),
};

const ownerBrief: StagedBrief = {
	role: "owner",
	goal: "Cap the retries.",
	state: Option.none(),
	facts: Option.none(),
	destinationFile: Option.none(),
	sharedDocuments: [],
	ownerRules: Option.none(),
	design: Design.cases.Yours.make({}),
	stepsFile: "/sessions/owner.steps.md",
	instructions: Option.none(),
};

const briefs: Record<Role, Option.Option<StagedBrief>> = {
	root: Option.none(),
	owner: Option.some(ownerBrief),
	leaf: Option.some(leafBrief),
};

const layersFor = (role: Role, dir = agentDir) => layersOf({ agentDir: dir, brief: briefs[role], loaded: [] });

test.each([
	{ role: "root", roleFile: Option.none() },
	{ role: "owner", roleFile: Option.some("<role>\nowner\n</role>") },
	{ role: "leaf", roleFile: Option.some("<role>\nleaf\n</role>") },
] as const)("a $role reads the role file its staged brief names, and the root reads none", ({ role, roleFile }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { layers, problems } = yield* layersFor(role);

			expect({ roleFile: layers.roleFile, problems }).toEqual({ roleFile, problems: [] });
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);

const promptOf = (role: Role) =>
	Effect.map(layersFor(role), ({ layers }) => {
		const systemPromptOptions: NormalizedBuildSystemPromptOptions = {
			selectedTools: [],
			hiddenTools: [],
			toolSnippets: {},
			toolGuidelines: {},
			promptGuidelines: [],
			appendSystemPrompt: "",
			sections: {},
			cwd: "/project",
			contextFiles: [],
			skills: [],
		};

		compose(layers)({
			type: "before_agent_start",
			messageType: "user",
			prompt: "hi",
			systemPrompt: "",
			systemPromptOptions,
		});

		return systemPromptOptions.customPrompt ?? "";
	});

test.each(["root", "owner", "leaf"] as const)(
	"the %s's prompt holds no state-file rules, guides, principles or playbooks",
	(role) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const prompt = yield* promptOf(role);

				const retired = [
					"<state-file-rules>",
					"<guides>",
					"<principles",
					"<playbooks",
					"fix-root-causes",
					"feature",
				];

				expect(Arr.filter(retired, (text) => Str.includes(text)(prompt))).toEqual([]);
			}).pipe(Effect.provide(NodeServices.layer)),
		),
);

test("an edit to a role file lands in the next layers", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const dir = `${agentDir}/edited`;
			const roleFile = `${dir}/roles/owner.md`;
			const roleLayer = Effect.map(layersFor("owner", dir), ({ layers }) => layers.roleFile);

			yield* Effect.promise(() => Bun.write(roleFile, "<role>\nbefore\n</role>"));
			const before = yield* roleLayer;

			yield* Effect.promise(() => Bun.write(roleFile, "<role>\nafter\n</role>"));
			const after = yield* roleLayer;

			expect([before, after]).toEqual([
				Option.some("<role>\nbefore\n</role>"),
				Option.some("<role>\nafter\n</role>"),
			]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

const sessions = `${agentDir}/sessions`;

const leafEnv = { PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_ROLE: "leaf", PI_OWNED_WORK_SLICE: "s" };

const nativePi = `
import { prompt } from "${import.meta.dirname}/extension.ts";

const handlers = {};
prompt(process.env)({ on: (event, handler) => { handlers[event] = handler; } });

const systemPromptOptions = {
	selectedTools: [], hiddenTools: [], toolSnippets: {}, toolGuidelines: {}, promptGuidelines: [],
	customPrompt: process.env.RESOLVED_SYSTEM, appendSystemPrompt: "", sections: {},
	cwd: process.env.TARGET_CWD, contextFiles: [], skills: [],
};
const event = { type: "before_agent_start", messageType: "user", prompt: "hi", systemPrompt: "", systemPromptOptions };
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

const nativeLeafPrompt = (
	briefPath: string | undefined,
	system = files["SYSTEM.md"],
	cwd = `${agentDir}/outer/linked/src`,
) =>
	Effect.gen(function* () {
		const { stdout, stderr, code } = yield* spawned({
			command: [process.execPath, "-e", nativePi],
			env: {
				HOME: Bun.env["HOME"] ?? "",
				PATH: Bun.env["PATH"] ?? "",
				PI_CODING_AGENT_DIR: agentDir,
				RESOLVED_SYSTEM: system,
				TARGET_CWD: cwd,
				...leafEnv,
				PI_OWNED_WORK_BRIEF: briefPath,
			},
		});

		return code === 0 ? yield* Schema.decodeEffect(Reply)(stdout) : yield* Effect.die(stderr);
	});

test("outside git, only the user and the delegate's own directory supply context", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const result = yield* nativeLeafPrompt(
				`${sessions}/self.delegate-1.brief.json`,
				files["SYSTEM.md"],
				`${agentDir}/outer/plain`,
			);

			expect(result.files).toEqual(["User instructions.", "Plain folder."]);
		}),
	));

test.each([
	{ system: files["SYSTEM.md"], first: "Personal preferences." },
	{ system: files["outer/linked/src/.pi/SYSTEM.md"], first: "Personal preferences.\n\nPrivate until trusted." },
])(
	"a delegate keeps personal preferences and Pi's resolved $system once, then only target context",
	({ system, first }) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const result = yield* nativeLeafPrompt(`${sessions}/self.delegate-1.brief.json`, system);

				expect(Str.split(result.prompt ?? "", "\n\n<role>")[0]).toBe(first);
				expect(result.files).toEqual(["User instructions.", "Target repo.", "Local instructions."]);
			}),
		),
);

test.each([
	{
		name: "reads the brief its own launch staged",
		briefPath: `${sessions}/self.delegate-1.brief.json`,
		expect: { briefed: true, failure: undefined },
	},
	{
		name: "refuses to start with no PI_OWNED_WORK_BRIEF",
		briefPath: undefined,
		expect: { briefed: false, failure: "BriefUnreadable" },
	},
	{
		name: "refuses another session's brief",
		briefPath: `${sessions}/other.delegate-1.brief.json`,
		expect: { briefed: false, failure: "BriefUnreadable" },
	},
	{
		name: "refuses its own session's brief for another role",
		briefPath: `${sessions}/self.delegate-2.brief.json`,
		expect: { briefed: false, failure: "BriefRoleMismatch" },
	},
])("a native leaf's prompt $name", ({ briefPath, expect: expected }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { prompt, failure } = yield* nativeLeafPrompt(briefPath);

			expect({ briefed: Str.includes("The user's goal: Cap the retries.")(prompt ?? ""), failure }).toEqual(
				expected,
			);
		}),
	),
);
