import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import type { TObject } from "typebox";

import { owFlagOf } from "#src/client/control-socket/index.ts";
import { PI_OWNED_WORK_BRIEF, agentFileText, loadSkills, readAgyContext, readBriefFile } from "#src/client/pi/index.ts";
import {
	type Role,
	delegateGuidelines,
	lastLevelGuideline,
	ownerGuidelines,
	toolParamsFor,
} from "#src/features/owned-work/index.ts";
import { bullets, preamble } from "#src/features/prompt/compose.ts";
import { BriefRoleMismatch, layersOf } from "#src/features/prompt/extension.ts";
import { skillsSection } from "#src/features/prompt/skills.ts";
import { skillPaths as webSkillPaths } from "#src/features/web/index.ts";

const decodeBriefEnv = Schema.decodeUnknownEffect(Schema.Struct({ [PI_OWNED_WORK_BRIEF]: Schema.NonEmptyString }));

type Env = Readonly<Record<string, string | undefined>>;

const briefOf = Effect.fn("briefOf")(function* (env: Env, role: "owner" | "leaf") {
	const vars = yield* decodeBriefEnv(env);
	const file = vars[PI_OWNED_WORK_BRIEF];
	const brief = yield* readBriefFile(file);

	if (brief.role !== role) {
		return yield* BriefRoleMismatch.make({ file, role, briefRole: brief.role });
	}

	return { brief, file };
});

const rulesOf = (role: Role) => {
	if (role === "leaf") {
		return [];
	}

	const levelRules = role === "root" ? ownerGuidelines : [lastLevelGuideline];

	return [`<rules>\n${bullets([...delegateGuidelines, ...levelRules])}\n</rules>`];
};

const flagIn = (key: string) => (key === "command" ? "-- <cmd...>" : owFlagOf(key));

const describedBy = Schema.decodeUnknownOption(Schema.Struct({ description: Schema.String }));

const flagLine = ([key, param]: readonly [string, unknown]) =>
	Option.map(describedBy(param), ({ description }) => `- \`${flagIn(key)}\`: ${description}`);

const flagLines = (params: TObject, left: ReadonlyArray<string>) => {
	const shown = Arr.filter(Rec.toEntries(params.properties), ([key]) => !Arr.contains(left, key));

	return Arr.getSomes(Arr.map(shown, flagLine));
};

const hiddenDelegateFlags = { root: ["state"], owner: ["design"] } as const;

const owFlagsOf = (role: "root" | "owner") => {
	const params = toolParamsFor(role);

	return Arr.join(
		[
			"The flags of `ow delegate`:",
			...flagLines(params.delegate, hiddenDelegateFlags[role]),
			"",
			"The flags of `ow watch`:",
			...flagLines(params.watch, []),
			"",
			"The flags of `ow serve`:",
			...flagLines(params.serve, []),
		],
		"\n",
	);
};

const toolsBlock = Effect.fn("toolsBlock")(function* (role: Role) {
	const names = yield* agentFileText(`${import.meta.dirname}/tools.md`);
	const rolePart = yield* agentFileText(`${import.meta.dirname}/${role}.md`);
	const flags = role === "leaf" ? [] : [owFlagsOf(role)];
	const parts = [Str.trim(names), Str.trim(rolePart), ...flags];

	return `<tools>\n${Arr.join(parts, "\n\n")}\n</tools>`;
});

const skillsBlock = (section: string) => `<skills>\n${section}\n</skills>`;

export const agyPromptOf = Effect.fn("agyPromptOf")(function* ({
	agentDir,
	cwd,
	env,
	role,
}: {
	readonly agentDir: string;
	readonly cwd: string;
	readonly env: Env;
	readonly role: Role;
}) {
	const tools = yield* toolsBlock(role);

	if (role === "root") {
		const shared = yield* agentFileText(`${agentDir}/SYSTEM.md`);
		const { skills } = loadSkills({ cwd, agentDir, skillPaths: webSkillPaths, includeDefaults: true });
		const { layers, problems } = yield* layersOf({ agentDir, brief: Option.none(), loaded: skills });
		const section = skillsSection(layers.skillsForRole).pipe(Option.map(skillsBlock), Option.toArray);
		const parts = [preamble({ shared, layers }), ...rulesOf(role), tools, ...section];

		return { prompt: Arr.join(parts, "\n\n"), problems };
	}

	const { brief, file } = yield* briefOf(env, role);
	const { shared, appendSystemPrompt, contextFiles, skills } = yield* readAgyContext(file, cwd);
	const { layers, problems } = yield* layersOf({ agentDir, brief: Option.some(brief), loaded: [] });

	const parts = [
		preamble({ shared, layers }),
		...rulesOf(role),
		tools,
		...(Str.isNonEmpty(appendSystemPrompt) ? [`<addendum>\n${appendSystemPrompt}\n</addendum>`] : []),
		...Arr.map(
			contextFiles,
			({ path, content }) => `<project_instructions path="${path}">\n${content}\n</project_instructions>`,
		),
		...(skills === undefined ? [] : [skillsBlock(skills)]),
	];

	return { prompt: Arr.join(parts, "\n\n"), problems };
});
