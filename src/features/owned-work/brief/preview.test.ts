import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

import { valueAfter } from "#devtools/testing/index.ts";
import { selfFromEnv } from "#src/features/owned-work/child.ts";
import { aliases } from "#src/features/owned-work/models.ts";
import { type StagedLaunch, stagedLaunches } from "./preview.ts";

const instructionsFolder = `${import.meta.dirname}/../../../../agent/instructions`;

const message = "Say which tools you have.";

const messageFileOf = ({ argv }: StagedLaunch) => Arr.last(argv).pipe(Effect.fromOption, Effect.map(Str.slice(1)));

const acpModels = ["refine", "google-ai-ultra/gemini-4-neon", "antigravity/gemini-4-neon"];

const namesAcpLeaf = (text: string) =>
	Str.includes("\nrole: leaf\n")(text) && Arr.some(acpModels, (model) => Str.includes(`\nmodel: ${model}\n`)(text));

const staged = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const state = yield* fs.makeTempDirectoryScoped();

	yield* fs.writeFileString(`${state}/sketch.md`, "## Dispute resolution\n\n## Synthesis decision\n");

	const whileStaged = Effect.gen(function* () {
		const launches = yield* stagedLaunches({ cwd: state, dir: `${state}/delegates`, message, state, env: {} });

		const messages = yield* Effect.forEach(launches, (launch) =>
			Effect.flatMap(messageFileOf(launch), fs.readFileString),
		);

		return { launches, messages };
	});

	const shown = yield* Effect.scoped(whileStaged);

	const leftAfterScope = yield* Effect.filter(shown.launches, (launch) =>
		Effect.flatMap(messageFileOf(launch), fs.exists),
	);

	const listed = yield* fs.readDirectory(instructionsFolder);

	const instructionFiles = yield* Effect.filter(listed, (file) =>
		Effect.map(fs.readFileString(`${instructionsFolder}/${file}`), (text) => !namesAcpLeaf(text)),
	);

	return { ...shown, leftAfterScope, instructionFiles };
});

const stagedOnce = Effect.runPromise(staged.pipe(Effect.scoped, Effect.provide(NodeServices.layer)));

const shown = Effect.promise(() => stagedOnce);

const byName = Order.mapInput(Order.String, ({ name }: { readonly name: string }) => name);

test("one level-2 delegate per harness instructions file whose leaf runs on pi is staged, beside an owner and a leaf at level 2", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { launches, instructionFiles } = yield* shown;
			const fromFiles = Arr.map(instructionFiles, (file) => ({ name: Str.replace(/\.md$/u, "")(file), level: 2 }));

			const bare = [
				{ name: "owner", level: 2 },
				{ name: "leaf", level: 2 },
			];

			expect(
				Arr.sort(
					Arr.map(launches, ({ name, level }) => ({ name, level })),
					byName,
				),
			).toEqual(Arr.sort([...fromFiles, ...bare], byName));
		}),
	));

test("the code-reviewer, a review leaf that runs over agy acp, is not staged, since pi never builds its prompt", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { launches } = yield* shown;

			expect(Arr.map(launches, ({ name }) => name)).not.toContain("code-reviewer");
		}),
	));

test("each staged launch's environment starts a child that knows its role and level", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { launches } = yield* shown;

			const selves = yield* Effect.forEach(launches, ({ env }) =>
				selfFromEnv(env).pipe(Effect.option, Effect.map(Option.map(({ role, level }) => ({ role, level })))),
			);

			expect(selves).toEqual(Arr.map(launches, ({ role, level }) => Option.some({ role, level })));
		}),
	));

test("every staged delegate runs a model the table gives, on that model's own provider", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { launches } = yield* shown;
			const tableModels = Arr.map(Rec.values(aliases), ({ provider, id }) => `${provider}/${id}`);

			const models = Arr.map(launches, ({ argv }) =>
				Option.flatMap(valueAfter(argv, "--provider"), (provider) =>
					Option.filter(valueAfter(argv, "--model"), Str.startsWith(`${provider}/`)),
				),
			);

			expect(Arr.filter(models, (model) => !Option.exists(model, (key) => Arr.contains(tableModels, key)))).toEqual(
				[],
			);
		}),
	));

test("each staged delegate's message file holds the message until the caller's scope closes", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { launches, messages, leftAfterScope } = yield* shown;

			expect({ messages, leftAfterScope }).toEqual({
				messages: Arr.map(launches, () => message),
				leftAfterScope: [],
			});
		}),
	));
