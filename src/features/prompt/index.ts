import {
	type BeforeAgentStartEvent,
	type ExtensionAPI,
	type ExtensionContext,
	getAgentDir,
	type Skill,
} from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import type * as Option from "effect/Option";

import { agentFileText, piHost, readStagedBrief, type StagedBrief } from "#src/client/pi/index.ts";
import type { GuideFile } from "#src/features/loaded/index.ts";
import { type Role, Self, selfFromEnv } from "#src/features/owned-work/index.ts";
import { compose } from "./compose.ts";
import { entryAt, entryIndex, type Kind, loadEntries } from "./kinds.ts";
import { rolesOf, skillsFor } from "./skills.ts";

export { briefBlocks } from "./compose.ts";

const indexOf = Effect.fn("indexOf")(function* (kind: Kind, agentDir: string, role: Role) {
	const dir = `${agentDir}/${kind}`;
	const { entries, problems } = yield* loadEntries(kind, dir);

	return { index: entryIndex({ kind, role, dir, entries }), problems };
});

const kindOf: Record<Exclude<GuideFile["kind"], "skill">, Kind> = { principle: "principles", playbook: "playbooks" };

const rolesOfGuide = ({ kind, path }: GuideFile) =>
	kind === "skill" ? rolesOf(path) : Effect.map(entryAt(kindOf[kind], path), ({ roles }) => roles);

export const guidesFor = ({ role, guides }: { readonly role: Role; readonly guides: ReadonlyArray<GuideFile> }) =>
	Effect.filter(guides, (guide) =>
		rolesOfGuide(guide).pipe(
			Effect.map((roles) => roles.includes(role)),
			Effect.orElseSucceed(() => false),
		),
	);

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
			guides,
			brief,
			principlesIndex: principles.index,
			playbooksIndex: playbooks.index,
			skillsForRole: skills.skills,
		},
		problems: [...principles.problems, ...playbooks.problems, ...skills.problems],
	};
});

const briefOf = (self: Self, ctx: ExtensionContext) =>
	Self.$is("Root")(self)
		? Effect.succeedNone
		: Effect.asSome(
				readStagedBrief({ dir: ctx.sessionManager.getSessionDir(), id: ctx.sessionManager.getSessionId() }),
			);

type Env = Readonly<Record<string, string | undefined>>;

const run = Effect.fn("prompt")(function* (env: Env, event: BeforeAgentStartEvent, ctx: ExtensionContext) {
	const self = yield* selfFromEnv(env);
	const brief = yield* briefOf(self, ctx);

	const { layers, problems } = yield* layersOf({
		agentDir: getAgentDir(),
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
