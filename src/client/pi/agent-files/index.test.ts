import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { scratchFolder } from "#devtools/testing/index.ts";
import { agentFileText, markdownFilesIn, skillFilesIn } from "./index.ts";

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

test("markdownFilesIn lists only direct Markdown files by stem and skips a missing folder", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const dir = `${scratch}/playbooks`;

			yield* fs.makeDirectory(`${dir}/folder.md`, { recursive: true });
			yield* fs.writeFileString(`${dir}/folder.md/nested.md`, "");
			yield* fs.writeFileString(`${dir}/bug-fix.md`, "");
			yield* fs.writeFileString(`${dir}/notes.txt`, "");

			const listed = yield* markdownFilesIn(dir);
			const missing = yield* markdownFilesIn(`${scratch}/absent`);

			expect(listed).toEqual([{ name: "bug-fix", path: `${dir}/bug-fix.md` }]);
			expect(missing).toEqual([]);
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
