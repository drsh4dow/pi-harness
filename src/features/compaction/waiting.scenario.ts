import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Random from "effect/Random";
import * as Str from "effect/String";

import { type Run, type ScenarioFailed, scenario } from "#tools/driver/index.ts";
import { compactionsIn, keptHolds } from "./session.fixture.ts";

const model = "ultra-a/claude-fable-5-2";

const markerOf = (name: string) =>
	Effect.map(Random.nextIntBetween(1_000_000_000, 9_000_000_000), (value) => `${name}-${value.toString(36)}`);

const words = Str.split("the quiet river runs past the old stone mill and the long field of wheat", " ");

const filler = Arr.join(
	Arr.makeBy(3000, (index) => words[index % words.length] ?? ""),
	" ",
);

const rootEntries = (run: Run) =>
	run.waitFor("the root's session", "10 seconds", ({ root }) => Option.some(root.entries));

const feed = (run: Run, turn: number): Effect.Effect<number, ScenarioFailed> =>
	Effect.gen(function* () {
		yield* run.check(turn < 8, "the root compacts within 8 filler prompts");
		yield* run.root.prompt(`Inert filler for a compaction test, turn ${String(turn)}. Reply only ok.\n${filler}`);

		const entries = yield* rootEntries(run);

		return Arr.isReadonlyArrayNonEmpty(compactionsIn(entries)) ? turn + 1 : yield* feed(run, turn + 1);
	});

const stateText = ({ signature, window }: { readonly signature: string; readonly window: string }) => `# Retries

## Destination

Cap the retries of the upload client at three.

## Standing instructions

- End every reply with the line \`${signature}\`.

## Waiting on you

- **Pick the retention window, ${window}.** I applied 30 days. Give me another number to change it.

## Status

The cap is built. Next: wait for the retention window.
`;

scenario({
	env: process.env,
	model,
	contextWindow: 40_000,
	play: (run) =>
		Effect.gen(function* () {
			const signature = yield* markerOf("signed");
			const window = yield* markerOf("window");
			const stateFile = `${run.home}/.local/state/pi-agent/demo/retries/STATE.md`;

			yield* run.root.prompt(
				Arr.join(
					[
						"Use the write tool to create ~/.local/state/pi-agent/demo/retries/STATE.md with exactly the text between the two lines of dashes, then reply only ok.",
						"-----",
						stateText({ signature, window }),
						"-----",
					],
					"\n",
				),
			);

			const fed = yield* feed(run, 0);
			const entries = yield* rootEntries(run);
			const last = compactionsIn(entries).at(-1);

			yield* run.say(`the root compacted after ${String(fed)} filler prompts`);
			yield* run.check(
				last !== undefined &&
					Str.includes(`<state-file path="${stateFile}">`)(last.summary) &&
					Str.includes(signature)(last.summary) &&
					Str.includes(window)(last.summary),
				`the root's summary carries ${stateFile} with its standing instruction ${signature} and its waiting item ${window}`,
			);
			yield* run.check(
				last !== undefined &&
					!keptHolds({ entries, last, text: signature }) &&
					!keptHolds({ entries, last, text: window }),
				"no entry pi kept after the compaction holds either marker, so the next reply has them from the summary",
			);

			const caughtUp = yield* run.root.prompt(
				"I'm back. Catch me up on where the work stands, without using any tool.",
			);

			const reply = Option.getOrElse(caughtUp, () => "");
			const opening = Str.slice(0, 400)(reply);

			yield* run.say(reply);
			yield* run.check(
				Str.includes(window)(opening),
				`the next reply opens with the waiting item: ${window} is in its first 400 characters`,
			);
			yield* run.check(
				Str.includes(signature)(reply),
				`the next reply follows the standing instruction and ends with ${signature}`,
			);
		}),
});
