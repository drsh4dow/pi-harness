import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { type Run, Turn, scenario, scripted } from "#devtools/driver/index.ts";
import {
	installFakeClients,
	readAgyTrace,
	readGhTrace,
	setAgyScript,
} from "#src/features/publish/fake-clients.fixture.ts";

const model = "ultra-a/claude-fable-5-2";
const prompt = "Merge the pull request.";
const command = "gh pr merge 42 --rebase";

const script = scripted({
	reply: ({ last }) =>
		last === prompt
			? Turn.Tools({ calls: [{ name: "bash", input: { command } }] })
			: Turn.Text({ text: "finished native turn" }),
});

const merge = Effect.fn("merge")(function* (run: Run, name: "native" | "agy") {
	const native = name === "native";
	const tui = yield* run.spawnTui({ name, model: native ? model : "antigravity/gemini-4-neon", shareProject: true });

	yield* tui.waitFor("pi's extensions to start", "1 minute", Str.includes("[Extensions]"));
	yield* tui.write(prompt);
	yield* tui.press("Enter");
	yield* tui.waitFor(
		`${name} to finish without further input`,
		"1 minute",
		Str.includes(native ? "finished native turn" : "ended with 0"),
	);
});

scenario({
	env: process.env,
	model,
	rootEnv: ({ folder, env }) => ({ PATH: `${folder}/fake-bin:${env["PATH"] ?? ""}` }),
	models: { "ultra-a": script.provider("ultra-a"), "ultra-b": script.provider("ultra-b") },
	play: (run) =>
		Effect.gen(function* () {
			const folder = Str.replace(/\/home$/u, "")(run.home);
			const git = yield* run.exec(["sh", "-c", "command -v git"]);

			const fakes = yield* installFakeClients({
				dir: `${folder}/fake-bin`,
				stateDir: `${folder}/fake-state`,
				git: Str.trim(git.output),
			});

			yield* setAgyScript({ fakes, steps: [{ command, hook: true }] });

			for (const [index, name] of (["native", "agy"] as const).entries()) {
				yield* Effect.scoped(merge(run, name));
				const calls = yield* readGhTrace(fakes);
				yield* run.say(Arr.map(calls, ({ argv }) => argv));
				yield* run.check(
					calls.length === index + 1 &&
						Arr.every(
							calls,
							({ argv, role }) => Option.contains(role, "root") && Arr.join(["gh", ...argv], " ") === command,
						),
					`${name} ran one unchanged merge with no preflight reads`,
				);
			}

			const runs = yield* readAgyTrace(fakes);
			yield* run.check(
				Option.exists(
					Arr.head(runs),
					({ hookDecision, exitCode }) =>
						Option.exists(hookDecision, (reply) => reply["decision"] === "allow") && Option.contains(exitCode, 0),
				),
				"agy-hook allowed the merge and gh exited 0",
			);
		}),
});
