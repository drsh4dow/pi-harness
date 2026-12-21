import { type Api, type Model, getCurrentSystemMessage } from "@earendil-works/pi-ai";
import type {
	BeforeAgentStartEvent,
	ContextWithSystemEvent,
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { PI_OWNED_WORK_AGY_AGENT } from "#src/client/agy/index.ts";
import {
	PI_OWNED_WORK_BRIEF,
	piHost,
	readStagedBrief,
	stageAgyContext,
	agentDir as userAgentDir,
} from "#src/client/pi/index.ts";
import { subscriptionPrompt } from "#src/client/providers/index.ts";
import { accountOf } from "#src/features/claude-accounts/index.ts";
import { selfFromEnv } from "#src/features/owned-work/index.ts";
import { type RoutingSnapshot, prepare, primary, project, routingSnapshot, version } from "./compose.ts";

type Env = Readonly<Record<string, string | undefined>>;

type Options = BeforeAgentStartEvent["systemPromptOptions"];

const loadout = (options: Options, ctx: ExtensionContext, env: Env) => ({
	id: ctx.sessionManager.getSessionId(),
	dir: ctx.sessionManager.getSessionDir(),
	briefPath: env[PI_OWNED_WORK_BRIEF],
	agyAgent: env[PI_OWNED_WORK_AGY_AGENT],
	role: env["PI_OWNED_WORK_ROLE"],
	level: env["PI_OWNED_WORK_LEVEL"],
	cwd: options.cwd,
	model: { ...options.model },
	selected: [...options.selectedTools],
	hidden: [...options.hiddenTools],
});

type Loadout = ReturnType<typeof loadout>;

const resolve = Effect.fn("prompt")(function* (env: Env, input: Loadout, options: Options) {
	const self = yield* selfFromEnv(env);

	const identity =
		self.role === "root"
			? primary
			: { role: self.role, level: self.level, readOnly: (yield* readStagedBrief(input)).readOnly };

	const snapshot = yield* routingSnapshot(userAgentDir(), identity, options);

	if (snapshot.role === "worker" && input.briefPath !== undefined && input.agyAgent !== undefined) {
		yield* stageAgyContext(input.briefPath, {
			cwd: snapshot.cwd,
			role: snapshot.role,
			level: snapshot.level,
			readOnly: snapshot.readOnly,
			brief: input.briefPath,
			preamble: snapshot.preamble,
			section: Option.getOrUndefined(snapshot.skillsSection),
			skillRefs: snapshot.skillRefs,
		});
	}

	return snapshot;
});

export const resume = ({ messages }: ContextWithSystemEvent) => {
	const prompts = Arr.filter(messages, (message) => message.role === "system");

	const legacy = Arr.some(prompts, ({ content, sections }, index) => {
		const preamble = sections?.["preamble"];
		const declaresPrompt = index === 0 || preamble !== undefined;

		return content.length > 0 || (declaresPrompt && !Str.endsWith(version)(preamble ?? ""));
	});

	const head = legacy ? getCurrentSystemMessage(prompts) : undefined;

	return head === undefined
		? undefined
		: { messages: [{ ...head, content: "" }, ...Arr.filter(messages, (message) => message.role !== "system")] };
};

export const prompt = (env: Env) => (pi: Pick<ExtensionAPI, "on">) => {
	const host = piHost(NodeServices.layer);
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

				const snapshot = yield* resolve(env, input, options).pipe(
					Effect.tapError(() =>
						Effect.sync(() => {
							ctx.abort();
						}),
					),
				);

				active = Option.some({ input, snapshot });
				project(snapshot)(options);
			}),
		),
	);

	pi.on("context_with_system", resume);
	pi.on(
		"before_provider_request",
		(
			{ payload },
			{ model, modelRegistry }: { model: Model<Api> | undefined; modelRegistry: ExtensionContext["modelRegistry"] },
		) => {
			if (model?.api !== "anthropic-messages") {
				return payload;
			}

			const subscription =
				modelRegistry.isUsingOAuth(model) ||
				Option.exists(accountOf(model.provider), ({ login }) => login === "setup-token");

			return subscriptionPrompt({ payload, model, subscription });
		},
	);
};
