import { loadSkills } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { PI_OWNED_WORK_BRIEF, PI_OWNED_WORK_ROLE } from "#src/client/agy/index.ts";
import { agentFileText, readBriefFile } from "#src/client/pi/index.ts";
import { Role } from "#src/features/owned-work/index.ts";
import { type Layers, preamble } from "#src/features/prompt/compose.ts";
import { layersOf } from "#src/features/prompt/extension.ts";
import { skillsSection } from "#src/features/prompt/skills.ts";
import { skillPaths as webSkillPaths } from "#src/features/web/index.ts";

const skillsBlock = (layers: Layers) =>
	Option.map(skillsSection(layers.skillsForRole), (section) => `<skills>\n${section}\n</skills>`);

const codemodeBlock = /\n*<codemode>[\s\S]*?<\/codemode>/u;

const delegationBlock = /\n*<delegation>[\s\S]*?<\/delegation>/u;

const toolsFor = ({ text, role, binDir }: { readonly text: string; readonly role: Role; readonly binDir: string }) =>
	role === "root" ? Str.replaceAll("<ow-spawn>", `${binDir}/ow-spawn`)(text) : Str.replace(delegationBlock, "")(text);

interface AgyPromptParts {
	readonly shared: string;
	readonly layers: Layers;
	readonly tools: string;
}

const agyPromptText = ({ shared, layers, tools }: AgyPromptParts): string =>
	Arr.join([preamble({ shared, layers }), Str.trim(tools), ...Option.toArray(skillsBlock(layers))], "\n\n");

type Env = Readonly<Record<string, string | undefined>>;

const AgyEnv = Schema.Struct({
	[PI_OWNED_WORK_ROLE]: Role,
	[PI_OWNED_WORK_BRIEF]: Schema.optional(Schema.String),
});

const decodeAgyEnv = Schema.decodeUnknownEffect(AgyEnv);

interface AgySession {
	readonly binDir: string;
	readonly cwd: string;
	readonly env: Env;
}

export const agyPromptOf = Effect.fn("agyPromptOf")(function* ({ binDir, cwd, env }: AgySession) {
	const path = yield* Path.Path;
	const agentDir = path.dirname(binDir);
	const vars = yield* decodeAgyEnv(env);
	const briefFile = Option.fromUndefinedOr(vars[PI_OWNED_WORK_BRIEF]);
	const brief = yield* Effect.transposeOption(Option.map(briefFile, readBriefFile));
	const role = vars[PI_OWNED_WORK_ROLE];
	const systemText = yield* agentFileText(`${agentDir}/SYSTEM.md`);
	const toolsText = yield* agentFileText(`${import.meta.dirname}/tools.md`);
	const shared = Str.replace(codemodeBlock, "")(systemText);
	const tools = toolsFor({ text: toolsText, role, binDir });
	const { skills } = loadSkills({ cwd, agentDir, skillPaths: webSkillPaths, includeDefaults: true });

	const { layers, problems } = yield* layersOf({
		agentDir,
		role,
		brief,
		loaded: skills,
	});

	return { prompt: agyPromptText({ shared, layers, tools }), problems };
});

const printed = Effect.fn("printed")(function* (session: AgySession) {
	const { prompt, problems } = yield* agyPromptOf(session);

	for (const { file: broken, why } of problems) {
		yield* Console.error(`agy-prompt: left out of the prompt, ${broken}: ${why}`);
	}

	yield* Console.log(prompt);

	return 0;
});

const failed = (why: string) => Effect.as(Console.error(`agy-prompt: ${why}`), 1);

export const agyPrompt = (session: AgySession) =>
	printed(session).pipe(
		Effect.catchTags({
			SchemaError: ({ message }) => failed(message),
			BriefUnreadable: ({ file, why }) => failed(`cannot read the brief ${file}: ${why}`),
			PlatformError: ({ message }) => failed(message),
		}),
	);
