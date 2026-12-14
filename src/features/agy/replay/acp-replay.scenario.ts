import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { type Run, Turn, scenario, scripted } from "#devtools/driver/index.ts";
import { settledAll } from "#src/features/agy/launch.fixture.ts";
import { installFakeAgy, requestsOf } from "./fake-agy.fixture.ts";

const assignment = "Set the alert colour. Ask which one first.";
const answer = "Use cobalt blue.";
const verify = "Check the result.";

const model = scripted({
	reply: ({ last }) => {
		if (last === assignment) {
			const input = {
				name: "alerts",
				role: "leaf",
				goal: "Configure alerts",
				model: "antigravity/gemini-4-neon",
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

			const first = yield* send(run, assignment, 1);
			const second = yield* send(run, `${first}: ${answer}`, 2);

			yield* send(run, `${second}: ${verify}`, 3);

			const requests = yield* requestsOf(run);
			const loads = Arr.filter(requests, ({ method }) => method === "session/load");
			const prompts = Arr.filter(requests, ({ method }) => method === "session/prompt");
			const [context, pending] = prompts[2]?.prompt ?? [];
			const history = context?.type === "resource" ? context.resource.text : "";

			yield* run.say({ methods: Arr.map(requests, ({ method }) => method), history: Str.takeLeft(history, 240) });
			yield* run.check(
				loads.length === 2 && prompts.length === 3,
				"both continuations tried to reopen a lost conversation",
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
