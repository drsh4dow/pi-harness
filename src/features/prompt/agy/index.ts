import { loadSkills } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";

import { type agentTools, PI_OWNED_WORK_BRIEF, PI_OWNED_WORK_ROLE } from "#src/client/agy/index.ts";
import { agentFileText, readBriefFile } from "#src/client/pi/index.ts";
import { Role } from "#src/features/owned-work/index.ts";
import { type Layers, preamble } from "#src/features/prompt/compose.ts";
import { layersOf } from "#src/features/prompt/extension.ts";
import { skillsSection } from "#src/features/prompt/skills.ts";
import { skillPaths as webSkillPaths } from "#src/features/web/index.ts";

type PiTool = "read" | "write" | "edit" | "bash";

const agyToolOf: Readonly<Record<PiTool, (typeof agentTools)[number]>> = {
	read: "read_file",
	write: "write_file",
	edit: "edit_file",
	bash: "run_command",
};

const toolLines = Arr.map(Rec.toEntries(agyToolOf), ([pi, agy]) => `- \`${pi}\` is \`${agy}\``);

const toolsBlock = `<tools>
The files this prompt points to name pi's tools. In this session, call the agy tool each one stands for:
${Arr.join(toolLines, "\n")}
</tools>`;

const skillsBlock = (layers: Layers) =>
	Option.map(skillsSection(layers.skillsForRole), (section) => `<skills>\n${section}\n</skills>`);

const agyPromptText = ({ shared, layers }: { readonly shared: string; readonly layers: Layers }): string =>
	Arr.join([preamble({ shared, layers }), toolsBlock, ...Option.toArray(skillsBlock(layers))], "\n\n");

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
	const shared = yield* agentFileText(`${agentDir}/SYSTEM.md`);
	const { skills } = loadSkills({ cwd, agentDir, skillPaths: webSkillPaths, includeDefaults: true });

	const { layers, problems } = yield* layersOf({
		agentDir,
		role: vars[PI_OWNED_WORK_ROLE],
		brief,
		loaded: skills,
	});

	return { prompt: agyPromptText({ shared, layers }), problems };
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
