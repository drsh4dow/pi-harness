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
import { stateFileRules } from "#src/features/state-folder/index.ts";
import { compose } from "./compose.ts";
import { type Kind, entryIndex, loadEntries } from "./kinds.ts";
import { skillsFor } from "./skills.ts";

const indexOf = Effect.fn("indexOf")(function* (kind: Kind, agentDir: string, role: Role) {
	const dir = `${agentDir}/${kind}`;
	const { entries, problems } = yield* loadEntries(kind, dir);

	return { index: entryIndex({ kind, role, dir, entries }), problems };
});

interface LayerSources {
	readonly agentDir: string;
	readonly role: Role;
	readonly brief: Option.Option<StagedBrief>;
	readonly loaded: ReadonlyArray<Skill>;
}

export const layersOf = Effect.fn("layersOf")(function* ({ agentDir, role, brief, loaded }: LayerSources) {
	const roleText = yield* agentFileText(`${agentDir}/roles/${role}.md`);
	const guides = yield* agentFileText(`${import.meta.dirname}/guides.md`);
	const principles = yield* indexOf("principles", agentDir, role);
	const playbooks = yield* indexOf("playbooks", agentDir, role);
	const skills = yield* skillsFor({ role, skills: loaded });

	return {
		layers: {
			roleFile: roleText,
			stateFileRules: role === "root" ? Option.some(stateFileRules) : Option.none(),
			guides,
			brief,
			principlesIndex: principles.index,
			playbooksIndex: playbooks.index,
			skillsForRole: skills.skills,
		},
		problems: [...principles.problems, ...playbooks.problems, ...skills.problems],
	};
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

	const session = { dir: ctx.sessionManager.getSessionDir(), id: ctx.sessionManager.getSessionId() };
	const file = env[PI_OWNED_WORK_BRIEF];
	const brief = yield* readStagedBrief(session, file);

	if (brief.role !== self.role) {
		return yield* BriefRoleMismatch.make({
			file: file ?? PI_OWNED_WORK_BRIEF,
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
		role: self.role,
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
