import type { BeforeAgentStartEvent, ExtensionAPI, ExtensionContext, Skill } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import {
	PI_OWNED_WORK_BRIEF,
	type StagedBrief,
	agentFileText,
	piHost,
	readStagedBrief,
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

const run = Effect.fn("prompt")(function* (env: Env, event: BeforeAgentStartEvent, ctx: ExtensionContext) {
	const self = yield* selfFromEnv(env);
	const brief = yield* briefOf(self, env, ctx);

	const { layers, problems } = yield* layersOf({
		agentDir: userAgentDir(),
		brief,
		loaded: event.systemPromptOptions.skills,
	});

	compose(layers)(event);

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
	const host = piHost(NodeServices.layer);

	pi.on("before_agent_start", (event, ctx) => host.run(run(env, event, ctx)));
};
