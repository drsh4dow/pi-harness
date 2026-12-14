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
import type { Role } from "#src/features/owned-work/index.ts";
import { compose } from "./compose.ts";
import { layersOf } from "./index.ts";

const agentDir = scratchFolder("prompt-layers-test");

const files = {
	"roles/root.md": "<role>\nroot\n</role>",
	"roles/owner.md": "<role>\nowner\n</role>",
	"roles/leaf.md": "<role>\nleaf\n</role>",
	"principles/fix-root-causes.md": "---\nwhen: Debugging.\n---\nBody.",
	"playbooks/feature.md": "---\nwhen: Building.\n---\nBody.",
	"playbooks/review-lane.md": "---\nwhen: Reviewing one lane.\nfor: [leaf]\n---\nBody.",
	"sessions/self.delegate-1.brief.json": '{"role":"leaf","goal":"Cap the retries.","sharedDocuments":[]}',
	"sessions/other.delegate-1.brief.json": '{"role":"leaf","goal":"Cap the retries.","sharedDocuments":[]}',
	"sessions/self.delegate-2.brief.json":
		'{"role":"owner","goal":"Cap the retries.","design":{"_tag":"Yours"},"stepsFile":"/s/self.steps.md"}',
};

beforeAll(() => Promise.all(Arr.map(Rec.toEntries(files), ([file, text]) => Bun.write(`${agentDir}/${file}`, text))));

const principles = Option.some(
	`<principles dir="${agentDir}/principles">\n- fix-root-causes: Debugging.\n</principles>`,
);

const playbooksFor = (line: string) => Option.some(`<playbooks dir="${agentDir}/playbooks">\n${line}\n</playbooks>`);

const rows: ReadonlyArray<{ role: Role; playbooks: Option.Option<string> }> = [
	{ role: "root", playbooks: playbooksFor("- feature: Building.") },
	{ role: "owner", playbooks: playbooksFor("- feature: Building.") },
	{ role: "leaf", playbooks: playbooksFor("- review-lane: Reviewing one lane.") },
];

test.each(rows)("a $role reads its own role file, every principle, and only the playbooks that fit it", (row) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { layers, problems } = yield* layersOf({ agentDir, role: row.role, brief: Option.none(), loaded: [] });

			expect({
				roleFile: layers.roleFile,
				principlesIndex: layers.principlesIndex,
				playbooksIndex: layers.playbooksIndex,
				problems,
			}).toEqual({
				roleFile: `<role>\n${row.role}\n</role>`,
				principlesIndex: principles,
				playbooksIndex: row.playbooks,
				problems: [],
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);

const promptOf = (role: Role) =>
	Effect.map(layersOf({ agentDir, role, brief: Option.none(), loaded: [] }), ({ layers }) => {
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

const stateFileRules = /<state-file-rules>\n(?<rules>[\s\S]*)\n<\/state-file-rules>/u;

test("the root's prompt holds the STATE.md rules: the six sections in order, the bold lead, and the line for nothing waiting", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const prompt = yield* promptOf("root");
			const rules = stateFileRules.exec(prompt)?.groups?.["rules"] ?? "";
			const headings = Arr.filter(Str.split("\n")(rules), Str.startsWith("## "));

			expect(headings).toEqual([
				"## Destination",
				"## Standing instructions",
				"## Waiting on you",
				"## Decisions in force",
				"## Steps",
				"## Status",
			]);
			expect(rules).toContain("- **<what the human must do>.**");
			expect(rules).toContain(
				"With nothing waiting, write `Nothing waits on you.` as a plain line under ## Waiting on you.",
			);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test.each(["owner", "leaf"] as const)("the %s, which never writes STATE.md, gets none of its rules", (role) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const prompt = yield* promptOf(role);

			expect(prompt).toContain(`<role>\n${role}\n</role>`);
			expect(prompt).not.toContain("state-file-rules");
			expect(prompt).not.toContain("## Waiting on you");
			expect(prompt).not.toContain("With nothing waiting");
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);

test("an edit to a role file lands in the next layers", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const dir = `${agentDir}/edited`;
			const roleFile = `${dir}/roles/root.md`;
			const sources = { agentDir: dir, role: "root", brief: Option.none(), loaded: [] } as const;
			const roleLayer = Effect.map(layersOf(sources), ({ layers }) => layers.roleFile);

			yield* Effect.promise(() => Bun.write(roleFile, "<role>\nbefore\n</role>"));
			const before = yield* roleLayer;

			yield* Effect.promise(() => Bun.write(roleFile, "<role>\nafter\n</role>"));
			const after = yield* roleLayer;

			expect([before, after]).toEqual(["<role>\nbefore\n</role>", "<role>\nafter\n</role>"]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

const sessions = `${agentDir}/sessions`;

const leafEnv = { PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_ROLE: "leaf", PI_OWNED_WORK_SLICE: "s" };

const nativePi = `
import { prompt } from "${import.meta.dirname}/extension.ts";

const handlers = {};
prompt(process.env)({ on: (event, handler) => { handlers[event] = handler; } });

const systemPromptOptions = { selectedTools: [], hiddenTools: [], toolSnippets: {}, toolGuidelines: {}, promptGuidelines: [], appendSystemPrompt: "", sections: {}, cwd: "/project", contextFiles: [], skills: [] };
const event = { type: "before_agent_start", messageType: "user", prompt: "hi", systemPrompt: "", systemPromptOptions };
const ctx = { hasUI: false, sessionManager: { getSessionDir: () => "${sessions}", getSessionId: () => "self" } };

try {
	await handlers.before_agent_start(event, ctx);
	console.log(JSON.stringify({ prompt: systemPromptOptions.customPrompt }));
} catch (error) {
	console.log(JSON.stringify({ failure: error._tag }));
}
`;

const Reply = Schema.fromJsonString(
	Schema.Struct({ prompt: Schema.optionalKey(Schema.String), failure: Schema.optionalKey(Schema.String) }),
);

const nativeLeafPrompt = (briefPath: string | undefined) =>
	Effect.gen(function* () {
		const { stdout, stderr, code } = yield* spawned({
			command: [process.execPath, "-e", nativePi],
			env: {
				HOME: Bun.env["HOME"] ?? "",
				PATH: Bun.env["PATH"] ?? "",
				PI_CODING_AGENT_DIR: agentDir,
				...leafEnv,
				PI_OWNED_WORK_BRIEF: briefPath,
			},
		});

		return code === 0 ? yield* Schema.decodeEffect(Reply)(stdout) : yield* Effect.die(stderr);
	});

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
