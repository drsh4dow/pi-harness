import * as Cause from "effect/Cause";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import {
	buildHook,
	type HookBuild,
	hookDrifted,
	hookFiles,
	HookInput,
	HookOutput,
	isHarnessSession,
	PI_AGY_HOOK_REBUILT,
	rerunHook,
} from "#src/client/agy/index.ts";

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

type OutputDecoders = {
	readonly [Event in HookEvent]: (text: string) => Effect.Effect<HookOutput[Event], Schema.SchemaError>;
};

const decodeOutput: OutputDecoders = {
	SessionStart: Schema.decodeEffect(Schema.fromJsonString(HookOutput.SessionStart)),
	PreToolUse: Schema.decodeEffect(Schema.fromJsonString(HookOutput.PreToolUse)),
	PostToolUse: Schema.decodeEffect(Schema.fromJsonString(HookOutput.PostToolUse)),
};

interface HookRun extends Run {
	readonly build: Option.Option<HookBuild>;
}

const rebuilt = <Event extends HookEvent>(event: Event, build: HookBuild, { stdin, env }: Omit<Run, "agentDir">) =>
	env[PI_AGY_HOOK_REBUILT] === "1"
		? failed(event, `the hook sources changed again while ${build.outfile} was rebuilt for this call; retry it`)
		: Console.error(`agy-hook: hook sources changed since ${build.outfile} was built; rebuilding`).pipe(
				Effect.andThen(buildHook(build)),
				Effect.andThen(rerunHook({ outfile: build.outfile, stdin, env: { ...env, [PI_AGY_HOOK_REBUILT]: "1" } })),
				Effect.flatMap(decodeOutput[event]),
				Effect.catchTags({
					HookBundleError: ({ why }) =>
						failed(event, `${build.outfile} is out of date and rebuilding it failed: ${why}`),
					SchemaError: ({ message }) =>
						failed(event, `the rebuilt ${build.outfile} gave no ${event} answer: ${message}`),
				}),
			);

const builtFromSource = (agentDir: string) =>
	buildHook(hookFiles(agentDir)).pipe(
		Effect.asVoid,
		Effect.catchTag("HookBundleError", ({ bundle, why }) =>
			Console.error(`agy-hook: building ${bundle} failed: ${why}`),
		),
	);

type Rebuilding = Effect.Services<ReturnType<typeof buildHook>>;

const stamped = <Services>(
	handlers: Handlers<Services>,
	{ stdin, agentDir, build }: HookRun,
): Handlers<Services | Rebuilding> => {
	const checked =
		<Event extends HookEvent>(event: Event) =>
		(call: Call<Event>): Effect.Effect<HookOutput[Event], never, Services | Rebuilding> =>
			Option.isSome(build)
				? Effect.flatMap(
						hookDrifted(build.value),
						(drifted): Effect.Effect<HookOutput[Event], never, Services | Rebuilding> =>
							drifted ? rebuilt(event, build.value, { stdin, env: call.env }) : handlers[event](call),
					)
				: Effect.tap(handlers[event](call), () => builtFromSource(agentDir));

	return {
		SessionStart: checked("SessionStart"),
		PreToolUse: checked("PreToolUse"),
		PostToolUse: checked("PostToolUse"),
	};
};

export const runHook =
	<Services>(handlers: Handlers<Services>) =>
	(run: HookRun) =>
		dispatch(stamped(handlers, run))(run).pipe(
			Effect.flatMap(Console.log),
			Effect.as(0),
			Effect.catchTag("SchemaError", ({ message }) => Effect.as(Console.error(`agy-hook: ${message}`), 1)),
		);
