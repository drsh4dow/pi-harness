import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { isHarnessSession } from "#src/client/agy/index.ts";
import { passthrough } from "#src/client/child-process/index.ts";
import { Authorization, gate, ghLayer, mergeRequestOf, publishesPr, verdictsFolder } from "#src/features/pr/index.ts";
import { publishAllowed, publishRefusal } from "#src/features/publish-gate/index.ts";

const [real = "gh", ...args] = process.argv.slice(2);

const exitWith = (code: number) =>
	Effect.sync(() => {
		process.exitCode = code;
	});

const runReal = (argv: ReadonlyArray<string>) => Effect.flatMap(passthrough({ binary: real, args: argv }), exitWith);

const refuse = (why: string) => Effect.andThen(Console.error(why), exitWith(1));

const gated = (request: Parameters<ReturnType<typeof gate>>[0]) =>
	Effect.gen(function* () {
		const home = yield* Config.String("HOME");
		const host = isHarnessSession(process.env) ? "agy" : "pi";
		const authorization = yield* gate({ root: verdictsFolder(home), host })(request);

		yield* Authorization.$match(authorization, {
			Allow: ({ headPinArgs }) => runReal([...args, ...headPinArgs]),
			Refuse: ({ why }) => refuse(why),
		});
	});

const merge = Option.match(mergeRequestOf(args), { onNone: () => runReal(args), onSome: gated });

const program = publishAllowed(process.env) || !publishesPr(args) ? merge : refuse(publishRefusal);

NodeRuntime.runMain(Effect.provide(program, Layer.provideMerge(ghLayer, NodeServices.layer)));
