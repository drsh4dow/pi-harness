import * as Cause from "effect/Cause";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { HookInput, HookOutput, isHarnessSession } from "#src/client/agy/index.ts";

type Environment = Readonly<Record<string, string | undefined>>;

type HookEvent = keyof HookOutput;

interface Call<Event extends HookEvent> {
	readonly input: Extract<typeof HookInput.Type, { readonly hookEventName: Event }>;
	readonly env: Environment;
	readonly agentDir: string;
}

export type Handlers<Services = never> = {
	readonly [Event in HookEvent]: (call: Call<Event>) => Effect.Effect<HookOutput[Event], never, Services>;
};

interface Run {
	readonly stdin: string;
	readonly env: Environment;
	readonly agentDir: string;
}

const outsideHarness: HookOutput = { SessionStart: {}, PreToolUse: { decision: "allow" }, PostToolUse: {} };

type Refusals = { readonly [Event in HookEvent]: (why: string) => HookOutput[Event] };

const refusals: Refusals = {
	SessionStart: () => ({}),
	PreToolUse: (why) => ({ decision: "deny", reason: why }),
	PostToolUse: () => ({}),
};

const failed = <Event extends HookEvent>(event: Event, why: string) =>
	Effect.as(Console.error(`agy-hook: ${why}`), refusals[event](`agy-hook: ${why}`));

const decodeInput = Schema.decodeEffect(Schema.fromJsonString(HookInput));

const encodeOutput = <Event extends HookEvent>(event: Event) =>
	Schema.encodeEffect(Schema.fromJsonString(HookOutput[event]));

export const dispatch = <Services = never>(handlers: Handlers<Services>) => {
	const answer = <Event extends HookEvent>(event: Event, call: Call<Event>) =>
		Effect.flatMap(
			isHarnessSession(call.env)
				? Effect.catchCause(handlers[event](call), (cause) =>
						failed(event, `the ${event} handler failed: ${String(Cause.squash(cause))}`),
					)
				: Effect.succeed(outsideHarness[event]),
			encodeOutput(event),
		);

	return Effect.fn("agyHook")(function* ({ stdin, env, agentDir }: Run) {
		return yield* decodeInput(stdin).pipe(
			Effect.flatMap((input) => answer(input.hookEventName, { input, env, agentDir })),
			Effect.catchTag("SchemaError", (error) =>
				isHarnessSession(env)
					? Effect.flatMap(failed("PreToolUse", error.message), encodeOutput("PreToolUse"))
					: Effect.fail(error),
			),
		);
	});
};
