import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { HookInput, HookOutput, isHarnessSession } from "#src/client/agy/index.ts";

type Environment = Readonly<Record<string, string | undefined>>;

type HookEvent = keyof HookOutput;

interface Call<Event extends HookEvent> {
	readonly input: Extract<typeof HookInput.Type, { readonly hookEventName: Event }>;
	readonly env: Environment;
}

export type Handlers<Services = never> = {
	readonly [Event in HookEvent]: (call: Call<Event>) => Effect.Effect<HookOutput[Event], never, Services>;
};

const outsideHarness: HookOutput = { SessionStart: {}, PreToolUse: { decision: "allow" }, PostToolUse: {} };

const decodeInput = Schema.decodeEffect(Schema.fromJsonString(HookInput));

export const dispatch = <Services = never>(handlers: Handlers<Services>) => {
	const answer = <Event extends HookEvent>(event: Event, call: Call<Event>) =>
		Effect.flatMap(
			isHarnessSession(call.env) ? handlers[event](call) : Effect.succeed(outsideHarness[event]),
			Schema.encodeEffect(Schema.fromJsonString(HookOutput[event])),
		);

	return Effect.fn("agyHook")(function* ({ stdin, env }: { readonly stdin: string; readonly env: Environment }) {
		const input = yield* decodeInput(stdin);

		return yield* answer(input.hookEventName, { input, env });
	});
};
