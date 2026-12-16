import type { BeforeAgentStartEvent, ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { PI_OWNED_WORK_AGY_AGENT } from "#src/client/agy/index.ts";
import { BriefSources, briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import {
	PI_OWNED_WORK_BRIEF,
	agentFileText,
	piHost,
	readStagedBrief,
	stageAgyContext,
	agentDir as userAgentDir,
} from "#src/client/pi/index.ts";
import { selfFromEnv } from "#src/features/owned-work/index.ts";
import { compose, workerPrompt } from "./compose.ts";
import { projectFiles } from "./context.ts";

type Env = Readonly<Record<string, string | undefined>>;

const targetContext = Effect.fn("targetContext")(function* (
	options: BeforeAgentStartEvent["systemPromptOptions"],
	agentDir: string,
) {
	const sources = yield* BriefSources;
	const personal = yield* sources.readIfPresent(`${agentDir}/SYSTEM.md`);
	const shared = Arr.map([...Option.toArray(personal), options.customPrompt ?? ""], Str.trim);

	options.customPrompt = Arr.join(Arr.dedupe(Arr.filter(shared, Str.isNonEmpty)), "\n\n");
	options.contextFiles = yield* projectFiles(options.cwd, agentDir);
});

const run = Effect.fn("prompt")(function* (env: Env, event: BeforeAgentStartEvent, ctx: ExtensionContext) {
	const options = event.systemPromptOptions;

	options.forceSystemPrompt = "";

	const self = yield* selfFromEnv(env);
	const rules = compose(options);

	if (self.role === "root") {
		const system = yield* Effect.map(agentFileText(`${userAgentDir()}/SYSTEM.md`), Str.trim);

		options.forceSystemPrompt = Str.isNonEmpty(system) ? `${system}\n\n${rules}` : rules;

		return;
	}

	const briefPath = env[PI_OWNED_WORK_BRIEF];

	const brief = yield* readStagedBrief({
		dir: ctx.sessionManager.getSessionDir(),
		id: ctx.sessionManager.getSessionId(),
		briefPath,
	});

	yield* targetContext(options, userAgentDir());

	const shared = options.customPrompt ?? "";

	options.customPrompt = workerPrompt({ shared, brief });
	options.forceSystemPrompt = rules;

	if (briefPath !== undefined && env[PI_OWNED_WORK_AGY_AGENT] !== undefined) {
		yield* stageAgyContext(briefPath, {
			cwd: options.cwd,
			shared,
			appendSystemPrompt: options.appendSystemPrompt,
			contextFiles: options.contextFiles,
			skills: options.sections["skills"],
		});
	}
});

export const prompt = (env: Env) => (pi: Pick<ExtensionAPI, "on">) => {
	const host = piHost(briefSourcesLayer.pipe(Layer.provideMerge(NodeServices.layer)));

	pi.on("before_agent_start", (event, ctx) => host.run(run(env, event, ctx)));
};
