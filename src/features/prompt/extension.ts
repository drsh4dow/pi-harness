import type { BeforeAgentStartEvent, ExtensionAPI, ExtensionContext, Skill } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { PI_OWNED_WORK_AGY_AGENT } from "#src/client/agy/index.ts";
import { BriefSources, briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import {
	PI_OWNED_WORK_BRIEF,
	type StagedBrief,
	agentFileText,
	loadProjectContextFiles,
	piHost,
	readStagedBrief,
	stageAgyContext,
	agentDir as userAgentDir,
} from "#src/client/pi/index.ts";
import { Role, Self, selfFromEnv } from "#src/features/owned-work/index.ts";
import { compose } from "./compose.ts";
import { skillsFor } from "./skills.ts";

interface LayerSources {
	readonly agentDir: string;
	readonly brief: Option.Option<StagedBrief>;
	readonly loaded: ReadonlyArray<Skill>;
}

export const layersOf = Effect.fn("layersOf")(function* ({ agentDir, brief, loaded }: LayerSources) {
	const role: Role = Option.match(brief, {
		onNone: () => "root",
		onSome: (staged) => staged.role,
	});

	const roleFile = yield* brief.pipe(
		Option.map((staged) => agentFileText(`${agentDir}/roles/${staged.role}.md`)),
		Effect.transposeOption,
	);

	const skills = yield* skillsFor({ role, skills: loaded });

	return { layers: { roleFile, brief, skillsForRole: skills.skills }, problems: skills.problems };
});

type Env = Readonly<Record<string, string | undefined>>;

export class BriefRoleMismatch extends Schema.TaggedError<BriefRoleMismatch, { readonly brand: unique symbol }>()(
	"BriefRoleMismatch",
	{ file: Schema.String, role: Role, briefRole: Role },
) {}

const briefOf = Effect.fn("briefOf")(function* (self: Self, env: Env, ctx: ExtensionContext) {
	if (Self.$is("Root")(self)) {
		return Option.none<StagedBrief>();
	}

	const briefPath = env[PI_OWNED_WORK_BRIEF];

	const brief = yield* readStagedBrief({
		dir: ctx.sessionManager.getSessionDir(),
		id: ctx.sessionManager.getSessionId(),
		briefPath,
	});

	if (brief.role !== self.role) {
		return yield* BriefRoleMismatch.make({
			file: briefPath ?? PI_OWNED_WORK_BRIEF,
			role: self.role,
			briefRole: brief.role,
		});
	}

	return Option.some(brief);
});

const targetContext = Effect.fn("targetContext")(function* (
	options: BeforeAgentStartEvent["systemPromptOptions"],
	agentDir: string,
) {
	const sources = yield* BriefSources;
	const path = yield* Path.Path;

	const { cwd } = options;
	const top = yield* sources.repoRoot(cwd);

	const scope = path.join(
		Option.getOrElse(top, () => cwd),
		path.sep,
	);

	const personal = yield* sources.readIfPresent(`${agentDir}/SYSTEM.md`);
	const shared = Arr.map([...Option.toArray(personal), options.customPrompt ?? ""], Str.trim);

	options.customPrompt = Arr.join(Arr.dedupe(Arr.filter(shared, Str.isNonEmpty)), "\n\n");
	options.contextFiles = Arr.filter(
		loadProjectContextFiles({ cwd, agentDir }),
		(file) => path.dirname(file.path) === path.resolve(agentDir) || Str.startsWith(scope)(file.path),
	);
});

const run = Effect.fn("prompt")(function* (env: Env, event: BeforeAgentStartEvent, ctx: ExtensionContext) {
	const self = yield* selfFromEnv(env);
	const brief = yield* briefOf(self, env, ctx);

	const agentDir = userAgentDir();
	const options = event.systemPromptOptions;
	const { layers, problems } = yield* layersOf({ agentDir, brief, loaded: options.skills });

	if (Option.isSome(brief)) {
		yield* targetContext(options, agentDir);
	}

	const shared = options.customPrompt ?? "";

	compose(layers)(event);

	const file = env[PI_OWNED_WORK_BRIEF];

	if (Option.isSome(brief) && file !== undefined && env[PI_OWNED_WORK_AGY_AGENT] !== undefined) {
		yield* stageAgyContext(file, {
			cwd: options.cwd,
			shared,
			appendSystemPrompt: options.appendSystemPrompt,
			contextFiles: options.contextFiles,
			skills: options.sections["skills"],
		});
	}

	for (const { file: broken, why } of problems) {
		const warning = `left out of the prompt, ${broken}: ${why}`;

		yield* ctx.hasUI
			? Effect.sync(() => {
					ctx.ui.notify(warning, "warning");
				})
			: Effect.logWarning(warning);
	}
});

export const prompt = (env: Env) => (pi: Pick<ExtensionAPI, "on">) => {
	const host = piHost(briefSourcesLayer.pipe(Layer.provideMerge(NodeServices.layer)));

	pi.on("before_agent_start", (event, ctx) => host.run(run(env, event, ctx)));
};
