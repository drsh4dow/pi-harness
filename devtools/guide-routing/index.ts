import * as Arr from "effect/Array";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { runMain, stopped } from "#devtools/harness/index.ts";
import { liveRoots } from "./acp/index.ts";
import { listing, outputFolder, selection } from "./args.ts";
import { save } from "./commands.ts";
import type { Finding, Model } from "./contract.ts";
import { parity } from "./parity/index.ts";
import { execute } from "./run.ts";

export const verdict = (findings: ReadonlyArray<Finding>) => {
	const kinds = new Set(Arr.map(findings, (finding) => finding.kind));

	if (kinds.has("interrupted")) {
		return "interrupted";
	}

	if (kinds.has("failed")) {
		return "failed";
	}

	return kinds.has("inspect") ? "inspect" : "passed";
};

const cell = (model: Model, slot: string, out: string) => {
	if (slot === "P3") {
		return liveRoots(out, execute);
	}

	return slot === "P1" || slot === "P2" ? parity(slot, out, execute) : execute({ model, slot, out });
};

const program = Effect.gen(function* () {
	const selected = yield* selection(Arr.drop(process.argv, 2));

	if (selected.kind === "list") {
		yield* Console.log(listing);

		return 0;
	}

	const fs = yield* FileSystem.FileSystem;
	const folder = yield* outputFolder(selected.out);
	let passed = 0;

	for (const slot of selected.names) {
		const out = `${folder}/${slot}`;
		yield* fs.makeDirectory(out, { mode: 0o700 });

		const findings = yield* cell(selected.model, slot, out).pipe(
			Effect.orElseSucceed(
				() => [{ kind: "interrupted", message: "parity setup or verification interrupted" }] as const,
			),
		);

		const status = verdict(findings);
		yield* save(`${out}/verdict.json`, {
			verdict: status,
			findings: Arr.map(findings, ({ kind, message }) => ({ kind, message })),
		});
		yield* Console.log(slot, status);

		if (status === "passed") {
			passed += 1;
		}
	}

	yield* Console.log(`${passed}/${selected.names.length} passed/attempted; evidence: ${folder}`);

	return passed === selected.names.length ? 0 : 1;
});

if (import.meta.main) {
	runMain({ program: program.pipe(Effect.catchTag("UsageError", stopped)), failure: 2, disableErrorReporting: true });
}
