import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { PI_OWNED_WORK_BRIEF } from "#src/client/agy/index.ts";
import { agentFileText, loadSkills, readBriefFile } from "#src/client/pi/index.ts";
import { preamble } from "#src/features/prompt/compose.ts";
import { layersOf } from "#src/features/prompt/extension.ts";
import { skillsSection } from "#src/features/prompt/skills.ts";
import { skillPaths as webSkillPaths } from "#src/features/web/index.ts";

const codemodeBlock = /\n*<codemode>[\s\S]*?<\/codemode>/u;

const decodeLeafEnv = Schema.decodeUnknownEffect(Schema.Struct({ [PI_OWNED_WORK_BRIEF]: Schema.NonEmptyString }));

export const agyPromptOf = Effect.fn("agyPromptOf")(function* ({
	agentDir,
	cwd,
	env,
}: {
	readonly agentDir: string;
	readonly cwd: string;
	readonly env: Readonly<Record<string, string | undefined>>;
}) {
	const vars = yield* decodeLeafEnv(env);
	const brief = yield* readBriefFile(vars[PI_OWNED_WORK_BRIEF]);
	const systemText = yield* agentFileText(`${agentDir}/SYSTEM.md`);
	const tools = yield* agentFileText(`${import.meta.dirname}/tools.md`);
	const { skills } = loadSkills({ cwd, agentDir, skillPaths: webSkillPaths, includeDefaults: true });

	const { layers, problems } = yield* layersOf({ agentDir, role: "leaf", brief: Option.some(brief), loaded: skills });

	const skillsBlock = Option.map(skillsSection(layers.skillsForRole), (section) => `<skills>\n${section}\n</skills>`);
	const shared = Str.replace(codemodeBlock, "")(systemText);

	const prompt = Arr.join([preamble({ shared, layers }), Str.trim(tools), ...Option.toArray(skillsBlock)], "\n\n");

	return { prompt, problems };
});
