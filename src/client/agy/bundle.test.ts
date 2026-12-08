import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Order from "effect/Order";

import { sourceStampLayer } from "#src/client/source-stamp/index.ts";
import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { buildHook, hookDrifted } from "./index.ts";

const services = Layer.provideMerge(sourceStampLayer, NodeServices.layer);

const scratch = scratchFolder("agy-bundle");

const folderFor = (name: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) =>
		Effect.gen(function* () {
			const folder = `${yield* fs.realPath(scratch)}/${name}`;

			yield* fs.makeDirectory(folder, { recursive: true });

			return folder;
		}),
	);

const entryText = `import { word } from "./word.ts";

console.log(word, globalThis.PI_AGY_HOOK_BUILD.stamp);
`;

test("a build stamps the sources it bundled, inlines its record, and drifts once a source changes", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const folder = yield* folderFor("stamped");
			const files = { entry: `${folder}/entry.ts`, outfile: `${folder}/build/hook.js` };

			yield* fs.writeFileString(files.entry, entryText);
			yield* fs.writeFileString(`${folder}/word.ts`, 'export const word = "one";\n');

			const { build } = yield* buildHook(files);
			const ran = Bun.spawn(["bun", "--no-env-file", files.outfile], { stdout: "pipe" });
			const stdout = yield* Effect.promise(() => new Response(ran.stdout).text());
			const drifted = yield* hookDrifted(build);

			yield* fs.writeFileString(`${folder}/word.ts`, 'export const word = "two";\n');

			const driftedAfterEdit = yield* hookDrifted(build);

			expect({
				files: Arr.sort(build.files, Order.String),
				stdout,
				drifted,
				driftedAfterEdit,
			}).toEqual({
				files: [files.entry, `${folder}/word.ts`],
				stdout: `one ${String(build.stamp)}\n`,
				drifted: false,
				driftedAfterEdit: true,
			});
		}).pipe(Effect.provide(services)),
	));

test("eight builds racing to one bundle, three rounds over, all succeed and leave only the bundle and its bytecode", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const folder = yield* folderFor("racing");
			const files = { entry: `${folder}/entry.ts`, outfile: `${folder}/build/hook.js` };
			const racing = Effect.replicateEffect(buildHook(files), 8, { concurrency: "unbounded", discard: true });

			yield* fs.writeFileString(files.entry, 'console.log("hook");\n');
			yield* Effect.replicateEffect(racing, 3, { discard: true });

			const left = yield* fs.readDirectory(`${folder}/build`);

			expect(Arr.sort(left, Order.String)).toEqual(["hook.js", "hook.js.jsc"]);
		}).pipe(Effect.provide(services)),
	));

test("a source that does not parse fails the build with the bundler's file, line and message, and writes no bundle", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const folder = yield* folderFor("broken");
			const files = { entry: `${folder}/entry.ts`, outfile: `${folder}/build/hook.js` };

			yield* fs.writeFileString(files.entry, entryText);
			yield* fs.writeFileString(`${folder}/word.ts`, "export const word = ;\n");

			const failure = yield* Effect.flip(buildHook(files));
			const written = yield* fs.exists(files.outfile);

			expect({ tag: failure._tag, bundle: failure.bundle, why: failure.why, written }).toEqual({
				tag: "HookBundleError",
				bundle: files.outfile,
				why: `${folder}/word.ts:1:21: Unexpected ;`,
				written: false,
			});
		}).pipe(Effect.provide(services)),
	));
