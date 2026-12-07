import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { agentFileText, markdownIn, skillFilesIn } from "./index.ts";

const scratch = scratchFolder("pi-agent-files");

test("an agent file reads as it is now, after it was rewritten", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const file = `${scratch}/role.md`;

			yield* fs.writeFileString(file, "first");
			yield* agentFileText(file);
			yield* fs.writeFileString(file, "second");

			const text = yield* agentFileText(file);

			expect(text).toBe("second");
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("markdownIn lists the markdown files directly in a folder by name, and none in a missing one", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const dir = `${scratch}/guides`;

			yield* fs.makeDirectory(`${dir}/reference`, { recursive: true });
			yield* fs.writeFileString(`${dir}/tdd.md`, "");
			yield* fs.writeFileString(`${dir}/notes.txt`, "");
			yield* fs.writeFileString(`${dir}/reference/deep.md`, "");

			expect({
				listed: yield* markdownIn(dir),
				missing: yield* markdownIn(`${scratch}/absent`),
			}).toEqual({
				listed: [{ name: "tdd", path: `${dir}/tdd.md` }],
				missing: [],
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("skillFilesIn lists each subfolder that holds a SKILL.md by the folder's name, and none in a missing folder", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const dir = `${scratch}/skills`;

			yield* fs.makeDirectory(`${dir}/tdd/references`, { recursive: true });
			yield* fs.makeDirectory(`${dir}/empty`, { recursive: true });
			yield* fs.writeFileString(`${dir}/tdd/SKILL.md`, "");
			yield* fs.writeFileString(`${dir}/tdd/references/SKILL.md`, "");
			yield* fs.writeFileString(`${dir}/loose.md`, "");

			expect({
				listed: yield* skillFilesIn(dir),
				missing: yield* skillFilesIn(`${scratch}/absent`),
			}).toEqual({
				listed: [{ name: "tdd", path: `${dir}/tdd/SKILL.md` }],
				missing: [],
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));
