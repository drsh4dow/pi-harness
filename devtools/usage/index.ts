import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";

import { UsageError } from "#devtools/harness/index.ts";
import { sessionsFolder } from "#src/client/pi/index.ts";
import { type Window, libraryOnDisk, sessionFacts } from "./client.ts";
import { reportOf } from "./report.ts";

const week = 7 * 24 * 60 * 60 * 1000;
const usage = "usage: bun run usage [--since <date>] [--until <date>] [--sessions <dir>]";
const flagNames = ["--since", "--until", "--sessions"];

const instantOf = (flag: string, text: string) => {
	const instant = Date.parse(text);

	return Number.isNaN(instant)
		? UsageError.make({ message: `${flag} takes a date, got ${text}` })
		: Effect.succeed(instant);
};

const windowOf = Effect.fn("windowOf")(function* (argv: ReadonlyArray<string>) {
	const pairs = Arr.chunksOf(argv, 2);
	const flags = new Map(Arr.map(pairs, ([flag, value]) => [flag, value]));
	const since = flags.get("--since");
	const until = flags.get("--until");

	if (Arr.some(pairs, ([flag, value]) => value === undefined || !Arr.contains(flagNames, flag))) {
		return yield* UsageError.make({ message: usage });
	}

	return {
		since: since === undefined ? (yield* Clock.currentTimeMillis) - week : yield* instantOf("--since", since),
		until: until === undefined ? Number.POSITIVE_INFINITY : yield* instantOf("--until", until),
		sessions: flags.get("--sessions") ?? sessionsFolder(),
	} satisfies Window;
});

const program = Effect.gen(function* () {
	const window = yield* windowOf(Arr.drop(process.argv, 2));
	const library = yield* libraryOnDisk;
	const sessions = yield* sessionFacts(window, library);

	yield* Console.log(reportOf({ library, sessions }));
});

NodeRuntime.runMain(program.pipe(Effect.provide(NodeServices.layer)));
