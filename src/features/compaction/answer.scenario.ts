import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, Turn, isWorkerPrompt, scenario, scripted, wakesWith } from "#devtools/driver/index.ts";
import { compactionsIn } from "./session.fixture.ts";

const assignment = "Set the alert colour. Ask which one first.";
const question = "Which colour should I use?";
const answer = "Use cobalt blue.";
const verify = "Check the result.";
const checkpoint = "The work is in progress.";

const worker = scripted({
	usage: { input: 1_100_000, output: 10 },
	reply: ({ tools, last }) => {
		if (tools.length === 0) {
			return Turn.Text({ text: checkpoint });
		}

		return Turn.Text({ text: last === assignment ? question : "Done with this step." });
	},
});

const start = "Start work.";

const primary = scripted({
	reply: ({ last }) => {
		if (last === start) {
			const input = {
				name: "alerts",

				model: "worker/colour",
				message: assignment,
			};

			return Turn.Tools({ calls: [{ name: "delegate", input }] });
		}

		const [continues, message] = Str.split(last, ": ");

		return message === answer || message === verify
			? Turn.Tools({ calls: [{ name: "delegate", input: { continues, message } }] })
			: Turn.Text({ text: "Noted." });
	},
});

const Outcome = Schema.Struct({ status: Schema.Literal("done"), text: Schema.String });

const wakes = wakesWith(Schema.Struct({ ref: Schema.String, session: Schema.String, outcome: Outcome }));

const send = Effect.fn("send")(function* (run: Run, message: string, index: number) {
	yield* run.root.prompt(message, "1 minute");

	return yield* run.waitFor(`worker reply ${String(index + 1)}`, "30 seconds", ({ root }) =>
		Option.map(Arr.get(wakes(root.entries), index), ({ details }) => details),
	);
});

scenario({
	env: process.env,
	model: "ultra-a/claude-fable-5-2",
	settings: { compaction: { enabled: true, reserveTokens: 16_384, keepRecentTokens: 1 } },
	models: {
		"ultra-a": primary.provider("ultra-a"),
		"ultra-b": primary.provider("ultra-b"),
		worker: {
			...worker.provider("worker"),
			api: "anthropic-messages",
			apiKey: "scripted",
			models: [{ id: "colour" }],
		},
	},
	play: (run) =>
		Effect.gen(function* () {
			const first = yield* send(run, start, 0);

			yield* run.check(first.outcome.text === question, "the worker asks for a colour");

			const second = yield* send(run, `${first.ref}: ${answer}`, 1);
			const third = yield* send(run, `${second.ref}: ${verify}`, 2);

			yield* run.check(first.session === second.session && first.session === third.session, "one worker session");

			const summaries = yield* run.waitFor("the worker session", "10 seconds", ({ delegates }) =>
				Option.map(
					Arr.findFirst(delegates, ({ id }) => id === first.session),
					({ entries }) => compactionsIn(entries),
				),
			);

			yield* run.say(Arr.map(summaries, ({ summary }) => summary));
			yield* run.check(summaries.length >= 2, "Pi compacted the worker twice");
			yield* run.check(
				Arr.every(worker.asked(), ({ system, tools }) =>
					tools.length === 0 ? system === "" : isWorkerPrompt(system),
				),
				"worker routing on ordinary requests and no compaction system prompt",
			);

			const received = Arr.findFirst(worker.asked(), ({ last }) => last === verify);

			yield* run.check(
				Option.exists(received, ({ task }) =>
					Arr.every([checkpoint, assignment, answer], (text) => Str.includes(text)(task)),
				),
				"the next provider request includes the checkpoint, original assignment and answer",
			);
		}),
});
