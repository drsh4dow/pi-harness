import { expect, test } from "bun:test";

import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import { childExtensions } from "#src/features/owned-work/index.ts";
import { googleAiUltra } from "./index.ts";

const scratch = scratchFolder("google-ai-ultra-feature");

const login = `{"google-ai-ultra":{"type":"oauth","access":"t","refresh":"r","expires":9999999999999}}`;

const listPrice = { input: 3, output: 15, cacheRead: 0.15, cacheWrite: 0 };

const pricedRuntime = (name: string, modelsJson: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const authPath = `${scratch}/${name}-auth.json`;
		const modelsPath = `${scratch}/${name}-models.json`;

		yield* fs.writeFileString(authPath, login);
		yield* fs.writeFileString(modelsPath, modelsJson);

		const runtime = yield* Effect.promise(() =>
			ModelRuntime.create({ allowModelNetwork: false, authPath, modelsPath }),
		);

		googleAiUltra(runtime);
		yield* Effect.promise(() => runtime.refresh({ allowNetwork: false }));

		return runtime;
	});

test("google-ai-ultra's models cost google's list prices and stay pi's own subscription models", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const runtime = yield* pricedRuntime("plain", `{"providers":{}}`);
			const neon = runtime.getModel("google-ai-ultra", "gemini-4-neon");

			expect(neon).toEqual({ ...getBuiltinModel("google-ai-ultra", "gemini-4-neon"), cost: listPrice });
			expect({
				api: neon?.api,
				oauth: runtime.isUsingOAuth("google-ai-ultra"),
				subscription: runtime.isUsingSubscription("google-ai-ultra"),
				models: runtime.getModels("google-ai-ultra").length,
			}).toEqual({ api: "google-interactions", oauth: true, subscription: true, models: 4 });
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("a models.json entry still moves a google-ai-ultra model to another api and endpoint, at the list price", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const baseUrl = "http://127.0.0.1:9/google-ai-ultra";

			const runtime = yield* pricedRuntime(
				"moved",
				`{"providers":{"google-ai-ultra":{"baseUrl":"${baseUrl}","api":"anthropic-messages","apiKey":"scripted","models":[{"id":"gemini-4-neon"}]}}}`,
			);

			const neon = runtime.getModel("google-ai-ultra", "gemini-4-neon");

			expect({ api: neon?.api, baseUrl: neon?.baseUrl, cost: neon?.cost }).toEqual({
				api: "anthropic-messages",
				baseUrl,
				cost: listPrice,
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("delegates price google-ai-ultra too", () => {
	expect(Arr.filter(childExtensions, Str.endsWith("/extensions/google-ai-ultra/index.ts"))).toHaveLength(1);
});
