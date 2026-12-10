import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Order from "effect/Order";

import { scratchFolder } from "#devtools/testing/index.ts";
import { writeAtomic } from "./index.ts";

const scratch = scratchFolder("files-client-test");

const run = <Value, Failure>(body: Effect.Effect<Value, Failure, FileSystem.FileSystem>) =>
	body.pipe(Effect.provide(NodeServices.layer), Effect.runPromise);

const folderFor = (name: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) =>
		Effect.as(fs.makeDirectory(`${scratch}/${name}`, { recursive: true }), `${scratch}/${name}`),
	);

const namesIn = (folder: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) =>
		Effect.map(fs.readDirectory(folder), (names) => Arr.sort(names, Order.String)),
	);

test("text and bytes land whole at their paths, replacing what was there, with no temp file left", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const folder = yield* folderFor("written");

			yield* fs.writeFileString(`${folder}/notes.md`, "old notes that are longer than the new ones");
			yield* writeAtomic({ path: `${folder}/notes.md`, text: "new ✓\n" });
			yield* writeAtomic({ path: `${folder}/blob.bin`, bytes: new Uint8Array([0, 255, 10, 128, 13]) });

			const bytes = yield* fs.readFile(`${folder}/blob.bin`);

			expect({
				text: yield* fs.readFileString(`${folder}/notes.md`),
				bytes: Arr.fromIterable(bytes),
				names: yield* namesIn(folder),
			}).toEqual({ text: "new ✓\n", bytes: [0, 255, 10, 128, 13], names: ["blob.bin", "notes.md"] });
		}),
	));

test("a mode sets the file's permissions, and no mode gives those of a plain write", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const folder = yield* folderFor("modes");
			const permissions = (name: string) => Effect.map(fs.stat(`${folder}/${name}`), ({ mode }) => mode % 0o1000);

			yield* fs.writeFile(`${folder}/plain`, new Uint8Array([1]));
			yield* writeAtomic({ path: `${folder}/owner-text`, text: "x", mode: 0o600 });
			yield* writeAtomic({ path: `${folder}/owner-bytes`, bytes: new Uint8Array([1]), mode: 0o600 });
			yield* writeAtomic({ path: `${folder}/default`, text: "x" });

			expect({
				ownerText: yield* permissions("owner-text"),
				ownerBytes: yield* permissions("owner-bytes"),
				default: yield* permissions("default"),
			}).toEqual({ ownerText: 0o600, ownerBytes: 0o600, default: yield* permissions("plain") });
		}),
	));

test("a rename that fails fails the write with a PlatformError and leaves no temp file", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const folder = yield* folderFor("taken");

			yield* fs.makeDirectory(`${folder}/target/inside`, { recursive: true });

			const outcome = yield* writeAtomic({ path: `${folder}/target`, text: "x" }).pipe(
				Effect.as("written"),
				Effect.catchTag("PlatformError", () => Effect.succeed("PlatformError")),
			);

			expect({
				outcome,
				names: yield* namesIn(folder),
				inside: yield* namesIn(`${folder}/target`),
			}).toEqual({ outcome: "PlatformError", names: ["target"], inside: ["inside"] });
		}),
	));
