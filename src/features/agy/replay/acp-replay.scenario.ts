import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { type Run, Turn, scenario, scripted } from "#devtools/driver/index.ts";
import { settledAll } from "#src/features/agy/launch.fixture.ts";
import { installFakeAgy, requestsOf } from "./fake-agy.fixture.ts";

const assignment = "Set the alert colour. Ask which one first.";
const unavailable = "Request low thinking when only medium and high are available.";
const answer = "Use cobalt blue.";
const verify = "Check the result.";

const model = scripted({
	reply: ({ last }) => {
		if (last === unavailable) {
			const input = { name: "unsupported", model: "neon", thinking: "low", message: unavailable };

			return Turn.Tools({ calls: [{ name: "delegate", input }] });
		}

		if (last === assignment) {
			const input = {
				name: "alerts",
				model: "antigravity/gemini-4-neon",
				thinking: "medium",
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

const send = Effect.fn("send")(function* (run: Run, message: string, alerts: number) {
	yield* run.root.prompt(message, "1 minute");

	const launches = yield* settledAll(run, { alerts });
	const last = Option.getOrThrow(Arr.last(launches));

	yield* run.check(last.status === "done", `worker finished: ${last.status}`);

	return last.handle;
});

scenario({
	env: process.env,
	model: "ultra-a/claude-fable-5-2",
	models: { "ultra-a": model.provider("ultra-a"), "ultra-b": model.provider("ultra-b") },
	play: (run) =>
		Effect.gen(function* () {
			yield* installFakeAgy(run);

			yield* run.root.prompt(unavailable, "1 minute");

			const [attempt] = yield* settledAll(run, { unsupported: 1 });

			yield* run.say({ unsupported: attempt?.status ?? "missing" });
			yield* run.check(attempt?.status === "failed", "agy refuses an unavailable thinking level");

			const first = yield* send(run, assignment, 1);
			const second = yield* send(run, `${first}: ${answer}`, 2);

			yield* send(run, `${second}: ${verify}`, 3);

			const requests = yield* requestsOf(run);
			const selections = Arr.filter(requests, ({ configId }) => configId === "thought_level");
			const loads = Arr.filter(requests, ({ method }) => method === "session/load");
			const prompts = Arr.filter(requests, ({ method }) => method === "session/prompt");
			const [context, pending] = prompts[2]?.prompt ?? [];
			const history = context?.type === "resource" ? context.resource.text : "";

			yield* run.say({ methods: Arr.map(requests, ({ method }) => method), history: Str.takeLeft(history, 240) });
			yield* run.check(
				selections.length === 3 && Arr.every(selections, ({ value }) => value === "medium"),
				"agy accepts the requested thinking level on each launch",
			);
			yield* run.check(
				loads.length === 2 &&
					prompts.length === 3 &&
					prompts[0]?.prompt?.[0]?.type === "text" &&
					prompts[0].prompt[0].text === assignment,
				"the failed selection sent nothing and both continuations tried to reopen a lost conversation",
			);
			yield* run.check(
				Str.includes(assignment)(history) &&
					Str.includes(answer)(history) &&
					pending?.type === "text" &&
					pending.text === verify,
				"after two long replies, agy receives the assignment and answer as history before the new input",
			);
		}),
});
