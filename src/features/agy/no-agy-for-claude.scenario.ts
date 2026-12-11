import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, Turn, scenario, scripted, wakesWith } from "#devtools/driver/index.ts";
import { terminalNameOf } from "#src/client/terminals/index.ts";
import { installShim, spawnsOf } from "./agy.fixture.ts";

const leafName = "claude leaf";

const leafTask = "Reply with the single word done.";

const noMatch = "No models match pattern";

const start = "Start the Claude leaf.";

const delegate = Turn.Tools({
	calls: [
		{
			name: "delegate",
			input: {
				name: leafName,
				role: "leaf",
				model: "ultra-a/claude-opus-5-5",
				goal: "Prove that a Claude leaf never runs agy",
				message: leafTask,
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
	session: Schema.String,
	outcome: Schema.Struct({ status: Schema.String, text: Schema.optionalKey(Schema.String) }),
});

const wakesIn = wakesWith(Details);

const antigravityModels = (run: Run) =>
	Effect.map(run.exec(["pi", "--list-models", "antigravity"]), ({ output }) =>
		Arr.filter(Str.split(output, "\n"), Str.startsWith("antigravity ")),
	);

scenario({
	env: process.env,
	model: "ultra-a/claude-fable-5-2",
	settings: { enabledModels: ["ultra-a/claude-opus-5-5", "antigravity/gemini-4-neon"] },
	models: { "ultra-a": model.provider("ultra-a"), "ultra-b": model.provider("ultra-b") },
	play: (run) =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;

			yield* installShim(run);
			yield* run.root.prompt(start, "1 minute");

			const wake = yield* run.waitFor(`the wake of ${leafName}`, "1 minute", ({ root }) =>
				Option.map(Arr.head(wakesIn(root.entries)), ({ details }) => details),
			);

			const spawns = yield* spawnsOf(run);
			const pluginWritten = yield* fs.exists(`${run.home}/.cache/pi-agent/agy`);
			const rootModels = yield* antigravityModels(run);
			const rootFile = yield* run.waitFor("the root's session", "10 seconds", ({ root }) => Option.some(root.file));
			const rootText = yield* fs.readFileString(rootFile);
			const probed = yield* Effect.andThen(run.exec(["agy", "--version"]), spawnsOf(run));
			const leafScreen = yield* run.exec(["hc", "read", "--lines", "1000", terminalNameOf(leafName)]);
			const leafLines = Str.split(leafScreen.output, "\n");
			const noMatchLines = Arr.filter(leafLines, Str.includes(noMatch));

			yield* run.say(wake);
			yield* run.say({ rootModels });
			yield* run.check(
				wake.outcome.status === "done" && wake.outcome.text === "done",
				`the Claude leaf settled done with its scripted answer (it settled ${wake.outcome.status} with ${wake.outcome.text ?? "no text"})`,
			);
			yield* run.check(
				Arr.isReadonlyArrayEmpty(spawns),
				`the agy shim first on PATH recorded no start (it recorded ${Arr.join(
					Arr.map(spawns, ({ pid, args }) => `${pid} ${args}`),
					"; ",
				)})`,
			);
			yield* run.check(
				!pluginWritten,
				`no pi wrote the agy plugin or skill mask under ${run.home}/.cache/pi-agent/agy`,
			);
			yield* run.check(
				Arr.some(rootModels, Str.includes(" gemini-4-neon ")),
				`a pi on the root's environment lists antigravity/gemini-4-neon, so /model offers it (it lists ${Arr.join(rootModels, "; ")})`,
			);
			yield* run.check(
				!Str.includes("antigravity")(rootText),
				`the root's session file ${rootFile} never names antigravity`,
			);
			yield* run.check(
				Arr.some(probed, ({ args }) => args === "--version"),
				`the shim records an agy the run starts by name, so its empty record above is real (it recorded ${String(probed.length)})`,
			);
			yield* run.check(
				leafScreen.code === 0 && Arr.some(leafLines, Str.includes(leafTask)),
				`hc reads the Claude leaf's terminal, which shows its task (it exits ${String(leafScreen.code)} and shows ${leafScreen.output})`,
			);
			yield* run.check(
				Arr.isReadonlyArrayEmpty(noMatchLines),
				`the Claude leaf's terminal shows no "${noMatch}" warning for the root's enabledModels (it shows ${Arr.join(noMatchLines, "; ")})`,
			);
		}),
});
