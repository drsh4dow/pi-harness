import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Random from "effect/Random";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, scenario } from "#devtools/driver/index.ts";
import { sha256Hex } from "#src/primitives/hash.ts";

const terminal = "agy-pickup";

const Terminal = Schema.Struct({ labels: Schema.Record(Schema.String, Schema.String) });
const labelsOf = Schema.decodeEffect(Schema.fromJsonString(Terminal));

const expectLabel = Effect.fn("expectLabel")(function* (run: Run, expected: string) {
	const { output } = yield* run.exec(["hc", "get", terminal]);
	const { labels } = yield* labelsOf(output);
	const label = labels["pi.state"] ?? "";

	yield* run.say({ label });
	yield* run.check(label === expected, `expected '${expected}', got '${label}'`);
});

const play = Effect.fn("play")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const base = `${run.home}/.local/state/pi-agent/ledger`;
	const folder = `${base}/export`;
	const path = `${folder}/STATE.md`;
	const opened = yield* run.exec(["hc", "run", "--bg", "--no-parent", "--name", terminal, "sleep", "infinity"]);

	yield* run.check(opened.code === 0, `hc opens the primary's terminal: ${opened.output}`);
	yield* run.root.prompt(
		"Start long-running work ledger/export with ow select_work. Write its STATE.md with Agreement 'Export all open rows.' and Progress 'Waiting for sample data.' End your turn.",
		"3 minutes",
	);
	yield* expectLabel(run, folder);

	const created = yield* fs.readFileString(path);
	const marker = yield* Random.nextIntBetween(1_000_000, 9_000_000);
	const code = `sample-${String(marker)}`;
	const other = `${base}/import`;

	yield* run.check(Str.includes("Export all open rows.")(created), `agy wrote the agreement: ${created}`);
	yield* run.root.newSession;
	yield* expectLabel(run, "");
	yield* fs.writeFileString(path, `${created}\nSample code: ${code}\n`);
	yield* fs.makeDirectory(other, { recursive: true });
	yield* fs.writeFileString(`${other}/STATE.md`, "Import code: midnight\n");

	const stamp = Effect.gen(function* () {
		const { mtime } = yield* fs.stat(path);
		const record = yield* fs.readFileString(path);
		const hash = yield* sha256Hex(record);

		return { mtime, hash };
	});

	const before = yield* stamp;

	const resumed = yield* run.root.prompt(
		"Resume ledger/export read-only using ow select_work. Reply with just its sample code. Don't change any files.",
		"3 minutes",
	);

	yield* run.check(Option.exists(resumed, Str.includes(code)), `the fresh session recovered ${code}`);
	yield* expectLabel(run, folder);

	const read = yield* run.root.prompt(
		`Read ${other}/STATE.md without switching work. Don't change any files. What is the import code?`,
		"3 minutes",
	);

	const after = yield* stamp;

	yield* run.check(Option.exists(read, Str.includes("midnight")), "agy read the other record");
	yield* expectLabel(run, folder);
	yield* run.say({ before: before.hash, after: after.hash });
	yield* run.check(
		before.hash === after.hash && Equal.equals(before.mtime, after.mtime),
		"pickup left the record untouched",
	);
});

scenario({ env: process.env, model: "antigravity/gemini-4-neon", rootEnv: { HC_TERMINAL_ID: terminal }, play });
