import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { PI_OWNED_WORK_BRIEF } from "#src/client/agy/index.ts";
import { agentFileText, loadSkills, readBriefFile } from "#src/client/pi/index.ts";
import { delegateGuidelines, ownerGuidelines } from "#src/features/owned-work/index.ts";
import { bullets, preamble } from "#src/features/prompt/compose.ts";
import { layersOf } from "#src/features/prompt/extension.ts";
import { skillsSection } from "#src/features/prompt/skills.ts";
import { skillPaths as webSkillPaths } from "#src/features/web/index.ts";

const codemodeBlock = /\n*<codemode>[\s\S]*?<\/codemode>/u;

const decodeLeafEnv = Schema.decodeUnknownEffect(Schema.Struct({ [PI_OWNED_WORK_BRIEF]: Schema.NonEmptyString }));

type Env = Readonly<Record<string, string | undefined>>;

const briefOf = (env: Env) =>
	decodeLeafEnv(env).pipe(
		Effect.flatMap((vars) => readBriefFile(vars[PI_OWNED_WORK_BRIEF])),
		Effect.asSome,
	);

const rootRules = `<rules>\n${bullets([...delegateGuidelines, ...ownerGuidelines])}\n</rules>`;

const toolsBlock = Effect.fn("toolsBlock")(function* (role: "root" | "leaf") {
	const names = yield* agentFileText(`${import.meta.dirname}/tools.md`);
	const rolePart = yield* agentFileText(`${import.meta.dirname}/${role}.md`);

	return `<tools>\n${Str.trim(names)}\n\n${Str.trim(rolePart)}\n</tools>`;
});

export const agyPromptOf = Effect.fn("agyPromptOf")(function* ({
	agentDir,
	cwd,
	env,
	role,
}: {
	readonly agentDir: string;
	readonly cwd: string;
	readonly env: Env;
	readonly role: "root" | "leaf";
}) {
	const brief = role === "leaf" ? yield* briefOf(env) : Option.none();
	const systemText = yield* agentFileText(`${agentDir}/SYSTEM.md`);
	const tools = yield* toolsBlock(role);
	const { skills } = loadSkills({ cwd, agentDir, skillPaths: webSkillPaths, includeDefaults: true });

	const { layers, problems } = yield* layersOf({ agentDir, role, brief, loaded: skills });

	const skillsBlock = Option.map(skillsSection(layers.skillsForRole), (section) => `<skills>\n${section}\n</skills>`);
	const shared = Str.replace(codemodeBlock, "")(systemText);
	const rules = role === "root" ? [rootRules] : [];

	const prompt = Arr.join([preamble({ shared, layers }), ...rules, tools, ...Option.toArray(skillsBlock)], "\n\n");

	return { prompt, problems };
});
