import type {
	BeforeAgentStartEvent,
	BeforeProviderRequestEvent,
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { agySkillEnv, capturedSkills } from "#src/features/prompt/index.ts";

const target = Config.option(Config.String("PI_PROMPTS_CAPTURE"));
const skillsTarget = Config.option(Config.String("PI_PROMPTS_SKILLS"));

const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown, { space: "\t" }));

const saveSkills = (event: BeforeAgentStartEvent) =>
	Effect.gen(function* () {
		const file = yield* skillsTarget;

		if (Option.isNone(file)) {
			return;
		}

		const fs = yield* FileSystem.FileSystem;
		const { cwd } = event.systemPromptOptions;
		const skills = capturedSkills(event.systemPromptOptions);
		const { PI_AGY_PRIMARY_SKILLS } = yield* agySkillEnv(cwd, skills);

		yield* fs.writeFileString(file.value, PI_AGY_PRIMARY_SKILLS);
	});

const save = (event: BeforeProviderRequestEvent, ctx: ExtensionContext) =>
	Effect.gen(function* () {
		const file = yield* target;

		if (Option.isNone(file)) {
			return;
		}

		const fs = yield* FileSystem.FileSystem;
		const json = yield* encode(event.payload);

		yield* fs.writeFileString(file.value, json);
		ctx.abort();
	});

export default function captureExtension(pi: ExtensionAPI) {
	pi.on("before_agent_start", (event) =>
		Effect.runPromise(saveSkills(event).pipe(Effect.provide(NodeServices.layer))),
	);
	pi.on("before_provider_request", (event, ctx) =>
		Effect.runPromise(save(event, ctx).pipe(Effect.provide(NodeServices.layer))),
	);
}
