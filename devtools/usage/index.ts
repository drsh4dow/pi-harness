import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { UsageError } from "#devtools/harness/index.ts";
import { sessionsFolder } from "#src/client/pi/index.ts";
import { libraryOnDisk } from "./client.ts";
import { reportOf } from "./report.ts";
import { factsOf, startOf } from "./session.ts";

const week = 7 * 24 * 60 * 60 * 1000;
const usage = "usage: bun run usage [--since <date>] [--until <date>] [--sessions <dir>]";
const flagNames = ["--since", "--until", "--sessions"];

interface Window {
	readonly since: number;
	readonly until: number;
	readonly sessions: string;
}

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

const sessionFiles = Effect.fn("sessionFiles")(function* ({ since, until, sessions }: Window) {
	const fs = yield* FileSystem.FileSystem;
	const listed = yield* fs.readDirectory(sessions, { recursive: true });

	const inWindow = Arr.filter(listed, (file) => {
		const started = startOf(file);

		return started >= since && started < until;
	});

	return Arr.map(inWindow, (file) => `${sessions}/${file}`);
});

const program = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const window = yield* windowOf(Arr.drop(process.argv, 2));
	const library = yield* libraryOnDisk;
	const files = yield* sessionFiles(window);
	const readFacts = (file: string) => Effect.map(fs.readFileString(file), (text) => factsOf({ library, text }));
	const facts = yield* Effect.forEach(files, readFacts, { concurrency: 8 });

	yield* Console.log(reportOf({ library, sessions: Arr.getSomes(facts) }));
});

NodeRuntime.runMain(program.pipe(Effect.provide(NodeServices.layer)));
