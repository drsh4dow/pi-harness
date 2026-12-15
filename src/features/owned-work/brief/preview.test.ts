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

const message = "Say which tools you have.";

const messageFileOf = ({ argv }: StagedLaunch) => Arr.last(argv).pipe(Effect.fromOption, Effect.map(Str.slice(1)));

const staged = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const state = yield* fs.makeTempDirectoryScoped();

	const whileStaged = Effect.gen(function* () {
		const launches = yield* stagedLaunches({ cwd: state, dir: `${state}/delegates`, message, env: {} });

		const messages = yield* Effect.forEach(launches, (launch) =>
			Effect.flatMap(messageFileOf(launch), fs.readFileString),
		);

		return { launches, messages };
	});

	const shown = yield* Effect.scoped(whileStaged);

	const leftAfterScope = yield* Effect.filter(shown.launches, (launch) =>
		Effect.flatMap(messageFileOf(launch), fs.exists),
	);

	return { ...shown, leftAfterScope };
});

const stagedOnce = Effect.runPromise(staged.pipe(Effect.scoped, Effect.provide(NodeServices.layer)));

const shown = Effect.promise(() => stagedOnce);

const byName = Order.mapInput(Order.String, ({ name }: { readonly name: string }) => name);

test("capture both worker levels and the direct profiles, without launching agy", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { launches } = yield* shown;

			const onPi = [
				{ name: "code-reviewer", level: 2 },
				{ name: "cold-reader", level: 2 },
				{ name: "nested-worker", level: 3 },
				{ name: "worker", level: 2 },
			] as const;

			expect(
				Arr.sort(
					Arr.map(launches, ({ name, level }) => ({ name, level })),
					byName,
				),
			).toEqual([...onPi]);
		}),
	));

test("each staged launch's environment starts a child that knows its role and level", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { launches } = yield* shown;

			const selves = yield* Effect.forEach(launches, ({ env }) =>
				selfFromEnv(env).pipe(Effect.option, Effect.map(Option.map(({ role, level }) => ({ role, level })))),
			);

			expect(selves).toEqual(Arr.map(launches, ({ level }) => Option.some({ role: "worker", level })));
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
