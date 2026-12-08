import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { syncSettings } from "./settings.ts";

const scratch = scratchFolder("agy-settings");

const past = DateTime.toDate(DateTime.makeUnsafe("2025-01-01T00:00:00Z"));

const fileIn = (home: string) => `${home}/.gemini/antigravity-cli/settings.json`;

const homeWith = (name: string, settings: Option.Option<string>) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const home = `${scratch}/${name}`;

		yield* fs.makeDirectory(`${home}/.gemini/antigravity-cli`, { recursive: true });
		yield* Effect.transposeOption(Option.map(settings, (text) => fs.writeFileString(fileIn(home), text)));

		return home;
	});

const writtenIn = (home: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const { ino, mtime, mode } = yield* fs.stat(fileIn(home));

		const text = yield* fs.readFileString(fileIn(home));

		return { text, ino, mtime, permissions: Str.takeRight(3)(mode.toString(8)) };
	});

const harnessOnly = `{
  "toolPermission": "always-proceed"
}
`;

test("a sync into a HOME with no agy folder creates the settings file, owner-only, with just the harness keys", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const home = `${scratch}/fresh`;

			yield* syncSettings(home);

			const { text, permissions } = yield* writtenIn(home);

			expect({ text, permissions }).toEqual({ text: harnessOnly, permissions: "600" });
		}).pipe(Effect.provide(NodeServices.layer)),
	));

const operators = `{
	"zebra": {"b": 1, "a": [1, 2]},
	"toolPermission": "request-review",   "agentMode": "",
	"model": "Gemini 4 Neon (High)"
}`;

const merged = `{
  "agentMode": "",
  "model": "Gemini 4 Neon (High)",
  "toolPermission": "always-proceed",
  "zebra": {
    "b": 1,
    "a": [
      1,
      2
    ]
  }
}
`;

test("a sync sets the harness keys and keeps every other key, written the way agy writes it: top-level keys sorted, 2-space indent, owner-only", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const home = yield* homeWith("merged", Option.some(operators));

			yield* fs.chmod(fileIn(home), 0o644);
			yield* syncSettings(home);

			const { text, permissions } = yield* writtenIn(home);

			expect({ text, permissions }).toEqual({ text: merged, permissions: "600" });
		}).pipe(Effect.provide(NodeServices.layer)),
	));

const alreadySet = `{"toolPermission":"always-proceed",
	"model": "Gemini 4 Neon (High)"}`;

test.each([
	{ name: "the file a first sync wrote", home: "twice", settings: Option.some(operators), syncs: 1 },
	{ name: "a file in another format that holds the harness values", home: "set", settings: Option.some(alreadySet) },
])("a sync over $name writes nothing: the same bytes, inode and mtime", ({ home: name, settings, syncs = 0 }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const home = yield* homeWith(name, settings);

			yield* Effect.replicateEffect(syncSettings(home), syncs);
			yield* fs.utimes(fileIn(home), past, past);

			const before = yield* writtenIn(home);

			yield* syncSettings(home);

			const after = yield* writtenIn(home);

			expect(after).toEqual(before);
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);

test.each([
	{ name: "an array", home: "array", text: '["toolPermission"]' },
	{ name: "a string", home: "string", text: '"always-proceed"' },
	{ name: "null", home: "null", text: "null" },
	{ name: "not JSON", home: "broken", text: '{"toolPermission": ' },
	{ name: "empty", home: "empty", text: "" },
])(
	"a sync over a settings file that is $name fails with its path and a reason, and leaves it as it was",
	({ home: name, text }) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const home = yield* homeWith(name, Option.some(text));

				yield* fs.utimes(fileIn(home), past, past);

				const before = yield* writtenIn(home);

				const refused = yield* syncSettings(home).pipe(
					Effect.as("synced"),
					Effect.catchTag("SettingsNotObject", ({ file, why }) =>
						Effect.succeed({ file, explained: Str.isNonEmpty(why) }),
					),
				);

				const after = yield* writtenIn(home);

				expect({ refused, after }).toEqual({ refused: { file: fileIn(home), explained: true }, after: before });
			}).pipe(Effect.provide(NodeServices.layer)),
		),
);

const whyIn = (name: string, text: string) =>
	homeWith(name, Option.some(text)).pipe(
		Effect.flatMap(syncSettings),
		Effect.as("synced"),
		Effect.catchTag("SettingsNotObject", ({ why }) => Effect.succeed(why)),
	);

test("the reason a sync refuses tells broken JSON apart from JSON that is not an object", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const reasons = yield* Effect.all([whyIn("why-array", "[]"), whyIn("why-broken", "{")]);

			expect(Arr.dedupe(reasons)).toEqual(reasons);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("eight syncs racing into one HOME all succeed and leave one settings file with the harness keys", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const home = yield* homeWith("racing", Option.none());

			yield* Effect.replicateEffect(syncSettings(home), 8, { concurrency: "unbounded", discard: true });

			const left = yield* fs.readDirectory(`${home}/.gemini/antigravity-cli`);
			const { text } = yield* writtenIn(home);

			expect({ left, text }).toEqual({ left: ["settings.json"], text: harnessOnly });
		}).pipe(Effect.provide(NodeServices.layer)),
	));
