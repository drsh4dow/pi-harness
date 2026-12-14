import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { stdoutOf } from "#src/client/child-process/index.ts";
import { fields, viewOf } from "./view.ts";
import type { PrView } from "./view.ts";

export type { PrView, Review, ReviewDecision } from "./view.ts";

export class GhError extends Schema.TaggedError<GhError, { readonly brand: unique symbol }>()("GhError", {
	args: Schema.Array(Schema.String),
	why: Schema.String,
}) {}

const transientWhy = /HTTP 50[234]\b|^[A-Z][a-z]+ "https?:\/\/[^"]+": |^error connecting to |[Tt]ime(?:d )?out/mu;

export const isTransient = ({ why }: GhError) => transientWhy.test(why);

export class Gh extends Context.Service<
	Gh,
	{
		readonly view: (pr: string) => Effect.Effect<PrView, GhError>;
	}
>()("pi-harness/client/github/gh/Gh") {}

const gh = (binary: string) => (args: ReadonlyArray<string>) =>
	stdoutOf({
		command: ChildProcess.make(binary, args, { stdin: Stream.empty }),
		failed: (why) => GhError.make({ args: ["gh", ...args], why }),
	});

const view = (binary: string) => (pr: string) =>
	Effect.flatMap(gh(binary)(["pr", "view", pr, "--json", fields]), (stdout) =>
		viewOf(stdout).pipe(
			Effect.fromResult,
			Effect.mapError((why) => GhError.make({ args: ["gh", "pr", "view", pr], why })),
		),
	);

export const ghLayerFor = (binary: string): Layer.Layer<Gh, never, ChildProcessSpawner.ChildProcessSpawner> =>
	Effect.context<ChildProcessSpawner.ChildProcessSpawner>().pipe(
		Effect.map((context) =>
			Gh.of({
				view: (pr) => Effect.provide(view(binary)(pr), context),
			}),
		),
		Layer.effect(Gh),
	);

export const ghLayer = ghLayerFor("gh");

const tokenOf = (out: string) => Option.liftPredicate(Str.trim(out), Str.isNonEmpty).pipe(Option.map(Redacted.make));

export const authToken: Effect.Effect<
	Option.Option<Redacted.Redacted>,
	never,
	ChildProcessSpawner.ChildProcessSpawner
> = Effect.flatMap(ChildProcessSpawner.ChildProcessSpawner, (spawner) =>
	spawner.string(ChildProcess.make("gh", ["auth", "token"])),
).pipe(Effect.map(tokenOf), Effect.orElseSucceed(Option.none));
