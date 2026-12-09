import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, Turn, scenario, scripted } from "#devtools/driver/index.ts";
import { entryKind } from "#src/features/owned-work/recorded.ts";

const leafName = "flaky leaf";

const leafTask = "Reply with the single word ok.";

const start = "Start the flaky leaf.";

const resumed = "The provider works again.";

const Outcome = Schema.Struct({ status: Schema.String, reason: Schema.optionalKey(Schema.String) });

const Wake = Schema.Struct({
	type: Schema.Literal("custom_message"),
	customType: Schema.Literal(entryKind),
	details: Schema.Struct({
		ref: Schema.String,
		name: Schema.Literal(leafName),
		session: Schema.String,
		outcome: Outcome,
		next: Schema.optionalKey(Schema.String),
	}),
});

const decodeWake = Schema.decodeUnknownOption(Wake);

const wakes = (entries: ReadonlyArray<SessionEntry>) => Arr.getSomes(Arr.map(entries, (entry) => decodeWake(entry)));

const providerDown = Turn.Failure({
	status: 401,
	body: { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } },
	headers: {},
});

const delegate = (input: Schema.JsonObject) => Turn.Tools({ calls: [{ name: "delegate", input }] });

const startLeaf = delegate({
	name: leafName,
	role: "leaf",
	model: "flaky/gpt-6-luna",
	goal: "Get the word ok from a leaf",
	message: leafTask,
});

const continued = (last: string) =>
	Option.match(Option.fromNullishOr(/continues "(?<ref>[^"]+)"/u.exec(last)?.groups?.["ref"]), {
		onNone: () => Turn.Text({ text: `no ref to continue in: ${last}` }),
		onSome: (ref) => delegate({ continues: ref }),
	});

const rootTurn = (last: string) => {
	if (last === start) {
		return startLeaf;
	}

	return Str.startsWith(resumed)(last) ? continued(last) : Turn.Text({ text: "noted" });
};

const model = scripted({
	reply: ({ agent, task, last }) => {
		if (agent !== "leaf") {
			return rootTurn(last);
		}

		return last === task ? providerDown : Turn.Text({ text: "ok" });
	},
});

const nthWake = (run: Run, nth: number) =>
	run.waitFor(`wake ${String(nth)} of "${leafName}"`, "30 seconds", ({ root }) =>
		Option.map(Arr.get(wakes(root.entries), nth - 1), ({ details }) => details),
	);

const failedWake = (run: Run) =>
	Effect.gen(function* () {
		const failed = yield* nthWake(run, 1);
		const next = failed.next ?? "none";

		yield* run.say(failed);
		yield* run.check(
			failed.outcome.reason === "errored" && Str.includes(`continues "${failed.ref}"`)(next),
			`the first wake failed on a provider error and its next names continues "${failed.ref}" (reason ${failed.outcome.reason ?? "none"}, next ${next})`,
		);

		return { ...failed, next };
	});

const continuedWake = (run: Run, failed: typeof Wake.Type.details) =>
	Effect.gen(function* () {
		const done = yield* nthWake(run, 2);

		yield* run.say(done);
		yield* run.check(
			done.outcome.status === "done" && done.session === failed.session && done.ref !== failed.ref,
			`the second wake is done under the same name and session ${failed.session} (it is ${done.outcome.status} on ${done.session})`,
		);
	});

const bothRunsInOneFile = (run: Run, session: string) =>
	Effect.gen(function* () {
		const files = yield* run.waitFor("the leaf's session", "10 seconds", ({ delegates }) =>
			Option.some(Arr.filter(delegates, ({ id }) => id === session)),
		);

		const text = yield* FileSystem.FileSystem.pipe(
			Effect.flatMap((fs) => fs.readFileString(Option.getOrElse(Arr.head(files), () => ({ file: "none" })).file)),
		);

		const lines = Str.split(text, "\n");
		const headers = Arr.filter(lines, Str.startsWith('{"type":"session"')).length;
		const prompts = Arr.filter(lines, Str.includes('"role":"user"')).length;
		const errored = Arr.some(lines, Str.includes('"stopReason":"error"'));

		yield* run.check(
			files.length === 1 && headers === 1 && prompts === 2 && errored,
			`one session file holds both runs under one header (${String(files.length)} files, ${String(headers)} headers, ${String(prompts)} prompts, errored run ${String(errored)})`,
		);
	});

scenario({
	env: process.env,
	model: "ultra-a/claude-fable-5-2",
	models: {
		"ultra-a": model.provider("ultra-a"),
		"ultra-b": model.provider("ultra-b"),
		flaky: {
			...model.provider("flaky"),
			api: "anthropic-messages",
			apiKey: "scripted",
			models: [{ id: "gpt-6-luna" }],
		},
	},
	play: (run) =>
		Effect.gen(function* () {
			yield* run.root.prompt(start, "1 minute");

			const failed = yield* failedWake(run);

			yield* run.root.prompt(`${resumed} ${failed.next}`, "1 minute");
			yield* continuedWake(run, failed);
			yield* bothRunsInOneFile(run, failed.session);
		}),
});
