import { getCurrentSystemMessage, getInitialSystemMessage } from "@earendil-works/pi-ai";
import type { BeforeAgentStartEvent, ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { PI_OWNED_WORK_AGY_AGENT } from "#src/client/agy/index.ts";
import { BriefSources, briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import {
	PI_OWNED_WORK_BRIEF,
	piHost,
	readStagedBrief,
	stageAgyContext,
	agentDir as userAgentDir,
} from "#src/client/pi/index.ts";
import { selfFromEnv } from "#src/features/owned-work/index.ts";
import { type RoutingSnapshot, compose, prepare, project, sharedSlice, version } from "./compose.ts";

type Env = Readonly<Record<string, string | undefined>>;

type Options = BeforeAgentStartEvent["systemPromptOptions"];

const loadout = (options: Options, ctx: ExtensionContext, env: Env) => ({
	id: ctx.sessionManager.getSessionId(),
	dir: ctx.sessionManager.getSessionDir(),
	briefPath: env[PI_OWNED_WORK_BRIEF],
	role: env["PI_OWNED_WORK_ROLE"],
	level: env["PI_OWNED_WORK_LEVEL"],
	cwd: options.cwd,
	model: options.model,
	selected: options.selectedTools,
	hidden: options.hiddenTools,
});

type Loadout = ReturnType<typeof loadout>;

const resolve = Effect.fn("prompt")(function* (env: Env, input: Loadout, options: Options) {
	const self = yield* selfFromEnv(env);
	const sources = yield* BriefSources;
	const personal = yield* sources.readIfPresent(`${userAgentDir()}/SYSTEM.md`);
	const system = Option.getOrElse(personal, () => "");

	if (self.role === "root") {
		return compose({ identity: { role: self.role, level: self.level, readOnly: false }, system, options });
	}

	const brief = yield* readStagedBrief(input);
	const shared = sharedSlice(system);

	if (Option.isNone(shared)) {
		yield* Effect.logWarning(
			"SYSTEM.md lacks Shared triggers, Principles or Playbooks. Omitting worker routing instructions.",
		);
	}

	const snapshot = compose({
		identity: { role: self.role, level: self.level, readOnly: brief.readOnly },
		system: Option.getOrElse(shared, () => ""),
		options,
	});

	if (input.briefPath !== undefined && env[PI_OWNED_WORK_AGY_AGENT] !== undefined) {
		yield* stageAgyContext(input.briefPath, {
			cwd: snapshot.cwd,
			shared: Option.getOrElse(shared, () => ""),
			appendSystemPrompt: "",
			contextFiles: [],
			skills: Option.getOrUndefined(snapshot.skillsSection),
		});
	}

	return snapshot;
});

export const prompt = (env: Env) => (pi: Pick<ExtensionAPI, "on">) => {
	const host = piHost(briefSourcesLayer.pipe(Layer.provideMerge(NodeServices.layer)));
	let active = Option.none<{ readonly input: Loadout; readonly snapshot: RoutingSnapshot }>();

	pi.on("before_agent_start", ({ systemPromptOptions: options }, ctx) =>
		host.run(
			Effect.gen(function* () {
				prepare(options);

				const input = loadout(options, ctx, env);

				if (Option.isSome(active) && Equal.equals(active.value.input, input)) {
					project(active.value.snapshot)(options);

					return;
				}

				const snapshot = yield* resolve(env, input, options);

				active = Option.some({ input, snapshot });
				project(snapshot)(options);
			}),
		),
	);

	pi.on("context_with_system", ({ messages }) => {
		const first = getInitialSystemMessage(messages);

		// Older forced prompts left suppressed text in the history. Replay only the current sections and tools.
		const head =
			first !== undefined && !Str.endsWith(version)(first.sections?.["preamble"] ?? "")
				? getCurrentSystemMessage(messages)
				: undefined;

		return head === undefined
			? undefined
			: {
					messages: [{ ...head, content: "" }, ...Arr.filter(messages, (message) => message.role !== "system")],
				};
	});
};
