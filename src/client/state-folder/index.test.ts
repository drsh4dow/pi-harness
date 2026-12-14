import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { run, scratchFolder } from "#devtools/testing/index.ts";
import { readState, stateRoot } from "./index.ts";

const home = scratchFolder("state-folder-client");

const write = (name: string, record: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const folder = `${stateRoot(home)}/.pi/${name}`;

		yield* fs.makeDirectory(folder, { recursive: true });
		yield* fs.writeFileString(`${folder}/STATE.md`, record);

		return folder;
	});

const read = (name: string, record: string) =>
	Effect.flatMap(write(name, record), (folder) => readState(home, folder)).pipe(Effect.map(Option.getOrUndefined));

const refusal = (name: string, record: string) =>
	Effect.flatMap(write(name, record), (folder) => Effect.flip(readState(home, folder)));

test("progress needs an Agreement or legacy Destination heading outside fenced examples", () =>
	run(
		Effect.gen(function* () {
			const example = "## Progress\nRecord shape:\n```md\n## Agreement\nGoal.\n```\n";
			const tilde = "## Progress\n   ~~~\n## Destination\n   ~~~\n";
			const indented = "    ```\n\n## Progress\nNext.\n";
			const agreement = "## Agreement\nGoal.\n## Progress\n```md\n## Notes\n```\n";
			const legacy = "## Destination\nGoal.\n## Progress\nNext.\n";
			const fencedProgress = "## Notes\n```\n## Progress\n```\n";

			const failures = [
				yield* refusal("example", example),
				yield* refusal("tilde", tilde),
				yield* refusal("indented", indented),
			];

			const records = [
				yield* read("agreement", agreement),
				yield* read("legacy", legacy),
				yield* read("fenced-progress", fencedProgress),
			];

			expect(Arr.map(failures, Str.includes("has progress but no agreement"))).toEqual([true, true, true]);
			expect(records).toEqual([agreement, legacy, fencedProgress]);
		}),
	));
