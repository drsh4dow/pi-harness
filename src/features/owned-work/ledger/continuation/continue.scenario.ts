import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, Turn, scenario, scripted, wakesWith } from "#devtools/driver/index.ts";

const workerName = "flaky worker";

const workerTask = "Reply with the single word ok.";

const start = "Start the flaky worker.";

const resumed = "The provider works again.";

const followUp = "Check the new constraint.";

const Outcome = Schema.Struct({ status: Schema.String, reason: Schema.optionalKey(Schema.String) });

const Details = Schema.Struct({
	ref: Schema.String,
	name: Schema.Literal(workerName),
	session: Schema.String,
	outcome: Outcome,
	next: Schema.optionalKey(Schema.String),
});

const wakesIn = wakesWith(Details);

const providerDown = Turn.Failure({
	status: 401,
	body: { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } },
	headers: {},
});

const delegate = (input: Schema.JsonObject) => Turn.Tools({ calls: [{ name: "delegate", input }] });

const startWorker = delegate({
	name: workerName,

	model: "flaky/gpt-6-luna",

	message: workerTask,
});

const continued = (last: string) =>
	Option.match(Option.fromNullishOr(/continues "(?<ref>[^"]+)"/u.exec(last)?.groups?.["ref"]), {
		onNone: () => Turn.Text({ text: `no ref to continue in: ${last}` }),
		onSome: (ref) =>
			delegate(Str.startsWith(followUp)(last) ? { continues: ref, message: followUp } : { continues: ref }),
	});

const rootTurn = (last: string) => {
	if (last === start) {
		return startWorker;
	}

	return Str.startsWith(resumed)(last) || Str.startsWith(followUp)(last)
		? continued(last)
		: Turn.Text({ text: "noted" });
};

const model = scripted({
	reply: ({ task, last }) => {
		if (task !== workerTask) {
			return rootTurn(last);
		}

		return last === task ? providerDown : Turn.Text({ text: last === followUp ? "" : "ok" });
	},
});

const nthWake = (run: Run, nth: number) =>
	run.waitFor(`wake ${String(nth)} of "${workerName}"`, "30 seconds", ({ root }) =>
		Option.map(Arr.get(wakesIn(root.entries), nth - 1), ({ details }) => details),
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

const continuedWake = (run: Run, failed: typeof Details.Type) =>
	Effect.gen(function* () {
		const done = yield* nthWake(run, 2);

		yield* run.say(done);
		yield* run.check(
			done.outcome.status === "done" && done.session === failed.session && done.ref !== failed.ref,
			`the second wake is done under the same name and session ${failed.session} (it is ${done.outcome.status} on ${done.session})`,
		);

		return done;
	});

const bothRunsInOneFile = (run: Run, session: string) =>
	Effect.gen(function* () {
		const files = yield* run.waitFor("the worker's session", "10 seconds", ({ delegates }) =>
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

			const done = yield* continuedWake(run, failed);

			yield* bothRunsInOneFile(run, failed.session);
			yield* run.root.prompt(`${followUp} continues "${done.ref}"`, "1 minute");

			const silent = yield* nthWake(run, 3);

			yield* run.say(silent);
			yield* run.check(
				Arr.some(model.asked(), ({ task, last }) => task === workerTask && last === followUp),
				"the worker received the follow-up and returned empty text",
			);
			yield* run.check(
				silent.session === done.session && silent.outcome.status === "failed" && silent.outcome.reason === "exited",
				"the empty follow-up fails instead of returning the previous answer",
			);
		}),
});
