import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { transcriptTexts, withoutLineNumbers } from "./index.ts";
import { recordedTranscriptRows } from "./transcript.fixture.ts";

const scratch = scratchFolder("agy-transcript");

const encodeRow = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

const logsWith = (name: string, lines: ReadonlyArray<string>) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const logs = `${scratch}/${name}/.system_generated/logs`;

		yield* fs.makeDirectory(logs, { recursive: true });
		yield* fs.writeFileString(`${logs}/transcript_full.jsonl`, `${Arr.join(lines, "\n")}\n`);

		return logs;
	});

const recordedLines = Effect.forEach(recordedTranscriptRows, (row) => encodeRow(row));

test("a recorded session gives the user's request and each tool result, with read_file's line numbers stripped", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const logs = yield* Effect.flatMap(recordedLines, (lines) => logsWith("recorded", lines));
			const seen = yield* transcriptTexts(`${logs}/transcript_full.jsonl`);

			expect({
				by: Arr.map(seen, ({ by }) => by),
				request: Str.startsWith("<USER_REQUEST>\nDo these steps in order")(seen[0]?.text ?? ""),
				read: seen[1]?.text,
				run: Str.endsWith("Command output:\nhello\r\n")(seen[4]?.text ?? ""),
				systemOrPlanner: Arr.filter(seen, ({ text }) => Str.includes("PELICAN")(text)),
			}).toEqual({
				by: ["person", "agent", "agent", "agent", "agent"],
				request: true,
				read: "Created At: 2026-12-07T19:52:40-03:00\nCompleted At: 2026-12-07T19:52:40-03:00\nShowing lines 1-5 of 5\n# Notes\n\nalpha line\nbeta line\ngamma line",
				run: true,
				systemOrPlanner: [],
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("the full transcript is read when the hook names its truncated sibling, and a row that is not JSON is skipped", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const logs = yield* logsWith("sibling", [
				"not json",
				'{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","content":"read 12: it"}',
			]);

			const seen = yield* transcriptTexts(`${logs}/transcript.jsonl`);

			expect(seen).toEqual([{ text: "read 12: it", by: "person" }]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("a conversation with no transcript yet has seen nothing", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const seen = yield* transcriptTexts(`${scratch}/absent/.system_generated/logs/transcript_full.jsonl`);

			expect(seen).toEqual([]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("only a line number at the start of a line is stripped", () => {
	expect(withoutLineNumbers("Showing lines 1-3 of 3\n1: a\n2: b: 3: c\n3:no space")).toBe(
		"Showing lines 1-3 of 3\na\nb: 3: c\n3:no space",
	);
});
