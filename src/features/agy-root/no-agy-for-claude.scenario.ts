import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { scenario, scripted, Turn } from "#devtools/driver/index.ts";
import {
	bundlesBuiltSincePiStarted,
	installShim,
	markerInAppendSystemPrompt,
	spawnsOf,
	systemMarker,
} from "./frames.fixture.ts";

const model = scripted({
	reply: ({ turn, last }) => {
		if (turn === 0) {
			return Turn.Tools({ calls: [{ name: "bash", input: { command: "echo scripted-ok" } }] });
		}

		return Turn.Text({ text: Str.trim(last) === "scripted-ok" ? "done" : `bash failed: ${last}` });
	},
});

scenario({
	env: process.env,
	model: "ultra-a/claude-fable-5-2",
	models: { "ultra-a": model.provider("ultra-a"), "ultra-b": model.provider("ultra-b") },
	files: markerInAppendSystemPrompt,
	play: (run) =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;

			yield* installShim(run);

			const reply = yield* run.root.prompt("Run echo scripted-ok, then reply done.", "1 minute");

			const loaded = yield* run.waitFor("the root's loaded extensions", "10 seconds", ({ root }) => root.loaded);
			const agyRoot = Arr.some(loaded.extensions, Str.endsWith("/extensions/agy-root/index.ts"));
			const marked = Arr.some(model.asked(), ({ system }) => Str.includes(systemMarker)(system));
			const built = yield* bundlesBuiltSincePiStarted(run);
			const gemini = yield* fs.exists(`${run.home}/.gemini`);
			const spawns = yield* spawnsOf(run);

			yield* run.check(
				Option.contains(reply, "done"),
				`the Claude root ran bash and finished its scripted turn (it replied ${Option.getOrElse(reply, () => "nothing")})`,
			);
			yield* run.check(
				agyRoot,
				`the root loaded the agy-root extension (it loaded ${Arr.join(loaded.extensions, ", ")})`,
			);
			yield* run.check(marked, `Pi's system prompt holds ${systemMarker} from APPEND_SYSTEM.md`);
			yield* run.check(
				Arr.isReadonlyArrayEmpty(built),
				`no hook bundle was built in this run (built: ${Arr.join(built, ", ")})`,
			);
			yield* run.check(
				!gemini,
				"no agy ran in the scratch HOME: it has no .gemini folder, so no plugin was installed",
			);
			yield* run.check(
				Arr.isReadonlyArrayEmpty(spawns),
				`the agy shim recorded no start (it recorded ${Arr.join(spawns, "; ")})`,
			);
		}),
});
