import type { Skill } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import type { TObject } from "typebox";

import { PI_OWNED_WORK_AGY_AGENT } from "#src/client/agy/index.ts";
import { owFlagOf } from "#src/client/control-socket/index.ts";
import { PI_OWNED_WORK_BRIEF, agentFileText, readAgyContext, readBriefFile } from "#src/client/pi/index.ts";
import { type Role, canDelegate, delegateGuidelines, selfFromEnv, toolParams } from "#src/features/owned-work/index.ts";
import { bullets, workerPrompt } from "#src/features/prompt/compose.ts";
import { projectFiles } from "#src/features/prompt/context.ts";
import { skillsSection } from "#src/features/prompt/skills.ts";
import { workGuidelines } from "#src/features/state-folder/index.ts";

const flagIn = (key: string) => (key === "command" ? "-- <cmd...>" : owFlagOf(key));

const describedBy = Schema.decodeUnknownOption(Schema.Struct({ description: Schema.String }));

const flagLine = ([key, param]: readonly [string, unknown]) =>
	Option.map(describedBy(param), ({ description }) => `- \`${flagIn(key)}\`: ${description}`);

const flags = (tool: keyof typeof toolParams) => {
	const params: TObject = toolParams[tool];
	const lines = Arr.map(Rec.toEntries(params.properties), flagLine);

	return Arr.join([`The flags of \`ow ${tool}\`:`, ...Arr.getSomes(lines)], "\n");
};

const toolsBlock = Effect.fn("toolsBlock")(function* (level: 1 | 2 | 3, readOnly: boolean) {
	const common = yield* agentFileText(`${import.meta.dirname}/tools.md`);
	const delegate = canDelegate({ level, readOnly });

	const parts = [
		Str.trim(common),
		...(readOnly ? [] : ["`write` is `write_file` and `edit` is `edit_file`."]),
		flags("watch"),
		flags("serve"),
	];

	if (level === 1) {
		parts.push(
			"`ow select_work --folder <project/work> --mode <start|resume>` reads ~/.local/state/pi-agent/<project/work>/STATE.md. Only start allows a missing record.",
			bullets(workGuidelines),
		);
	}

	if (delegate) {
		const example = yield* agentFileText(`${import.meta.dirname}/root.md`);

		parts.push(Str.trim(example), flags("delegate"));
	}

	const tools = `<tools>\n${Arr.join(parts, "\n\n")}\n</tools>`;

	return delegate ? `<rules>\n${bullets(delegateGuidelines)}\n</rules>\n\n${tools}` : tools;
});

class PromptMismatch extends Schema.TaggedError<PromptMismatch, { readonly brand: unique symbol }>()("PromptMismatch", {
	message: Schema.String,
}) {}

const instructions = ({ path, content }: { readonly path: string; readonly content: string }) =>
	`<project_instructions path="${path}">\n${content}\n</project_instructions>`;

const skillsBlock = (section: string) => `<skills>\n${section}\n</skills>`;

const primarySkills = Schema.fromJsonString(
	Schema.Struct({ cwd: Schema.String, section: Schema.OptionFromOptionalKey(Schema.String) }),
);

export const agySkillEnv = Effect.fn("agySkillEnv")(function* (cwd: string, skills: ReadonlyArray<Skill>) {
	return {
		PI_AGY_PRIMARY_SKILLS: yield* Schema.encodeEffect(primarySkills)({ cwd, section: skillsSection(skills) }),
	};
});

const skillsOf = Effect.fn("skillsOf")(function* (cwd: string, resolved: string | undefined) {
	if (resolved === undefined) {
		return yield* PromptMismatch.make({ message: `Missing agy skills for ${cwd}.` });
	}

	const selected = yield* Schema.decodeEffect(primarySkills)(resolved);

	if (selected.cwd !== cwd) {
		return yield* PromptMismatch.make({ message: `Expected agy skills for ${cwd}, found ${selected.cwd}.` });
	}

	return selected.section;
});

const prompts = Effect.fn("agyPromptOf")(function* ({
	agentDir,
	cwd,
	env,
	role,
}: {
	readonly agentDir: string;
	readonly cwd: string;
	readonly env: Readonly<Record<string, string | undefined>>;
	readonly role: Role;
}) {
	const self = yield* selfFromEnv(env);

	if (role !== self.role) {
		return yield* PromptMismatch.make({ message: `Expected an agy ${role}, found ${self.role}.` });
	}

	if (self.role === "root") {
		const shared = yield* Effect.map(agentFileText(`${agentDir}/SYSTEM.md`), Str.trim);
		const tools = yield* toolsBlock(self.level, false);
		const files = yield* projectFiles(cwd, agentDir);
		const resolved = yield* skillsOf(cwd, env["PI_AGY_PRIMARY_SKILLS"]);
		const section = resolved.pipe(Option.map(skillsBlock), Option.toArray);

		const parts = [shared, tools, ...Arr.map(files, instructions), ...section];

		return { system: shared, composed: Arr.join(parts, "\n\n") };
	}

	const file = yield* Schema.decodeUnknownEffect(Schema.NonEmptyString)(env[PI_OWNED_WORK_BRIEF]);
	const brief = yield* readBriefFile(file);
	const agent = env[PI_OWNED_WORK_AGY_AGENT];
	const expected = brief.readOnly ? "pi-read-only" : "pi-worker";

	if (agent !== expected) {
		return yield* PromptMismatch.make({ message: `${file} requires ${expected}, found ${agent ?? "no agy agent"}.` });
	}

	const { shared, appendSystemPrompt, contextFiles, skills } = yield* readAgyContext(file, cwd);
	const tools = yield* toolsBlock(self.level, brief.readOnly);

	const parts = [
		workerPrompt({ shared, brief }),
		tools,
		...(Str.isNonEmpty(appendSystemPrompt) ? [`<addendum>\n${appendSystemPrompt}\n</addendum>`] : []),
		...Arr.map(contextFiles, instructions),
		...(skills === undefined ? [] : [skillsBlock(skills)]),
	];

	return { system: "", composed: Arr.join(parts, "\n\n") };
});

type Input = Parameters<typeof prompts>[0];

export const agyPromptOf = (input: Input) => Effect.map(prompts(input), ({ composed }) => composed);

export const agySystemPrompt = (input: Input) => Effect.map(prompts(input), ({ system }) => system);
