import * as Effect from "effect/Effect";
import * as Str from "effect/String";

import { linesOf } from "#src/primitives/text.ts";
import type { Run } from "./run/index.ts";

export const sh = Effect.fn("sh")(function* (run: Run, script: string) {
	const { code, output } = yield* run.exec(["sh", "-c", script]);

	yield* run.check(code === 0, `${script} exits 0 (it exited ${String(code)}: ${output})`);

	return Str.trim(output);
});

export const units = (run: Run) =>
	Effect.map(sh(run, "systemctl --user list-units --plain --no-legend 'pi-ow-*' | cut -d ' ' -f 1"), linesOf);
