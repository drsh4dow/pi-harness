import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import {
	HookInput,
	type HookOutput,
	isHarnessSession,
	type PostToolUseInput,
	type PreToolUseInput,
	type SessionStartInput,
} from "#src/client/agy/index.ts";

type Environment = Readonly<Record<string, string | undefined>>;

type HookEvent = keyof HookOutput;

interface Inputs {
	readonly SessionStart: SessionStartInput;
	readonly PreToolUse: PreToolUseInput;
	readonly PostToolUse: PostToolUseInput;
}

interface Call<Event extends HookEvent> {
	readonly input: Inputs[Event];
	readonly env: Environment;
}

export type Handlers<Services = never> = {
	readonly [Event in HookEvent]: (call: Call<Event>) => Effect.Effect<HookOutput[Event], never, Services>;
};

const outsideHarness: HookOutput = { SessionStart: {}, PreToolUse: { decision: "allow" }, PostToolUse: {} };

const decodeInput = Schema.decodeEffect(Schema.fromJsonString(HookInput));

const encodeOutput = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

export const dispatch = <Services = never>(handlers: Handlers<Services>) => {
	const handled = <Event extends HookEvent>(event: Event, call: Call<Event>) => handlers[event](call);

	return Effect.fn("agyHook")(function* ({ stdin, env }: { readonly stdin: string; readonly env: Environment }) {
		const input = yield* decodeInput(stdin);

		const output = isHarnessSession(env)
			? yield* handled(input.hookEventName, { input, env })
			: outsideHarness[input.hookEventName];

		return yield* encodeOutput(output);
	});
};
