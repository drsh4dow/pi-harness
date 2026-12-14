import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, Turn, scenario, scripted, wakesWith } from "#devtools/driver/index.ts";

const start = "Check the model selections.";
const fuzzy = "Only the full model may see this assignment.";
const clamped = "Only medium thinking may see this assignment.";
const exact = "Answer this assignment after the account switch.";
const claude = "claude-fable-5-2";

const delegate = (name: string, model: string, message: string) => ({
	name: "delegate",
	input: { name, model, message, instructionsFile: "~/medium.md" },
});

const script = scripted({
	reply: ({ task, turn, provider }) => {
		if (task === start && turn === 0) {
			return Turn.Tools({
				calls: [
					delegate("fuzzy", "local/gpt-5", fuzzy),
					delegate("clamped", "local/plain", clamped),
					delegate("exact", `ultra-a/${claude}`, exact),
				],
			});
		}

		if (task === exact && provider === "ultra-a") {
			return Turn.Failure({
				status: 429,
				body: { type: "error", error: { type: "rate_limit_error", message: "Rate limit reached." } },
				headers: {},
			});
		}

		return Turn.Text({ text: "ok" });
	},
});

const local = {
	...script.provider("local"),
	api: "anthropic-messages",
	apiKey: "scripted",
};

const providers = {
	local: {
		...local,
		models: [{ id: "driver" }, { id: "gpt-5-mini", reasoning: true }, { id: "plain", reasoning: false }],
	},
	"ultra-a": { ...script.provider("ultra-a"), apiKey: "scripted" },
	"ultra-b": { ...script.provider("ultra-b"), apiKey: "scripted" },
};

const Outcome = Schema.Struct({ status: Schema.String, detail: Schema.optionalKey(Schema.String) });

const wakes = wakesWith(
	Schema.Struct({
		name: Schema.String,
		session: Schema.String,
		outcome: Outcome,
	}),
);

const wake = (run: Run, name: string) =>
	run.waitFor(`the ${name} result`, "1 minute", ({ root }) =>
		Arr.findFirst(wakes(root.entries), ({ details }) => details.name === name),
	);

scenario({
	env: process.env,
	rootEnv: { PI_OFFLINE: "1" },
	model: "local/driver",
	models: {
		...providers,
		local: {
			...local,
			models: [{ id: "driver" }, { id: "gpt-5", reasoning: true }, { id: "plain", reasoning: true }],
		},
	},
	play: (run) =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const childModels = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.JsonObject))({ providers });

			yield* fs.writeFileString(`${run.home}/medium.md`, "---\nthinking: medium\n---\nAnswer briefly.\n");
			yield* fs.writeFileString(`${run.home}/.pi/agent/models.json`, childModels);
			yield* run.root.prompt(start);

			const wrongModel = yield* wake(run, "fuzzy");
			const wrongThinking = yield* wake(run, "clamped");
			const right = yield* wake(run, "exact");
			const requests = Arr.filter(script.asked(), ({ task }) => task !== start);

			yield* run.say(Arr.map([wrongModel, wrongThinking, right], ({ details }) => details));
			yield* run.say(Arr.map(requests, ({ provider, model, task }) => ({ provider, model, task })));
			yield* run.check(
				Arr.every(requests, ({ task }) => task === exact),
				"neither the fuzzy match nor the clamped thinking level receives the assignment",
			);
			yield* run.check(
				wrongModel.details.outcome.status === "failed" &&
					Str.includes("gpt-5-mini")(wrongModel.details.outcome.detail ?? ""),
				"the parent learns which wrong model Pi selected",
			);
			yield* run.check(
				wrongThinking.details.outcome.status === "failed" &&
					Str.includes("off")(wrongThinking.details.outcome.detail ?? ""),
				"the parent learns that Pi clamped medium to off",
			);

			const session = yield* run.waitFor("the successful child session", "10 seconds", ({ delegates }) =>
				Arr.findFirst(delegates, ({ id }) => id === right.details.session),
			);

			yield* run.check(
				right.details.outcome.status === "done" &&
					Arr.join(
						Arr.map(requests, ({ provider }) => provider),
						",",
					) === "ultra-a,ultra-b" &&
					Arr.every(requests, ({ model }) => model === claude) &&
					session.requests.length === 2 &&
					Arr.every(session.requests, (request) => Arr.contains(Str.split(request, "\n"), "medium")) &&
					Arr.some(
						session.entries,
						(entry) => entry.type === "thinking_level_change" && entry.thinkingLevel === "medium",
					),
				"Claude retries the same model on ultra-b at the requested thinking level",
			);
		}),
});
