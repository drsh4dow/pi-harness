import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { Turn, scenario, scripted, wakesWith } from "#devtools/driver/index.ts";

const leafName = "tools leaf";

const start = "Start the leaf.";

const delegate = Turn.Tools({
	calls: [
		{
			name: "delegate",
			input: {
				name: leafName,
				role: "leaf",
				model: "ultra-a/claude-opus-5-5",
				goal: "Prove a leaf starts in a project whose .pi/tools/ holds a custom tool",
				message: "Reply with the single word done.",
			},
		},
	],
});

const model = scripted({
	reply: ({ agent, last }) => {
		if (agent !== "root") {
			return Turn.Text({ text: "done" });
		}

		return last === start ? delegate : Turn.Text({ text: "noted" });
	},
});

const Details = Schema.Struct({
	name: Schema.Literal(leafName),
	outcome: Schema.Struct({ status: Schema.String, text: Schema.optionalKey(Schema.String) }),
});

const wakesIn = wakesWith(Details);

scenario({
	env: process.env,
	model: "ultra-a/claude-fable-5-2",
	models: { "ultra-a": model.provider("ultra-a"), "ultra-b": model.provider("ultra-b") },
	play: (run) =>
		Effect.gen(function* () {
			yield* run.exec(["sh", "-c", "mkdir -p .pi/tools/oxlint && echo 'export {};' > .pi/tools/oxlint/rule.js"]);
			yield* run.root.prompt(start, "1 minute");

			const wake = yield* Effect.option(
				run.waitFor(`the wake of ${leafName}`, "25 seconds", ({ root }) =>
					Option.map(Arr.head(wakesIn(root.entries)), ({ details }) => details),
				),
			);

			if (Option.isNone(wake)) {
				const screen = yield* run.exec(["hc", "read", "tools-leaf"]);

				yield* run.say(`the leaf's screen:\n${screen.output}`);
			}

			yield* run.say(
				wake.pipe(
					Option.map(({ outcome }) => outcome),
					Option.getOrNull,
				),
			);
			yield* run.check(
				Option.exists(wake, ({ outcome }) => outcome.status === "done" && outcome.text === "done"),
				"a leaf started in a project whose .pi/tools/ holds a custom tool wakes the root done, with no key pressed",
			);
		}),
});
