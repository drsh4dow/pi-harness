import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Schema from "effect/Schema";

import { combinedOutputOf } from "#src/client/child-process/index.ts";

export class HerdrAppError extends Schema.TaggedError<HerdrAppError, { readonly brand: unique symbol }>()(
	"HerdrAppError",
	{ command: Schema.String, message: Schema.String },
) {}

export class HerdrApp extends Context.Service<
	HerdrApp,
	{
		readonly focus: (terminal: string) => Effect.Effect<void, HerdrAppError>;
	}
>()("pi-harness/client/terminals/herdr-app/HerdrApp") {}

export const herdrAppLayer: Layer.Layer<HerdrApp, never, ChildProcessSpawner.ChildProcessSpawner> = Layer.effect(
	HerdrApp,
	Effect.gen(function* () {
		const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

		const run = (command: string, args: ReadonlyArray<string>) =>
			combinedOutputOf({ command: ChildProcess.make("herdr-app", ["do", command, ...args]), succeedsOn: [0] }).pipe(
				Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
				Effect.mapError((message) => HerdrAppError.make({ command, message })),
				Effect.asVoid,
			);

		return HerdrApp.of({ focus: (terminal) => run("agent.focus", ["--terminal", terminal]) });
	}),
);
