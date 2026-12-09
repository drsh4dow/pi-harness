import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";

import { web } from "./index.ts";

const registered = () => {
	const tools: Array<{ readonly name: string }> = [];

	const feature = web({})({
		registerTool: (tool) => {
			tools.push(tool);
		},
	});

	return { feature, tools };
};

test("the web entry gives pi web_search, web_fetch and the folder holding both skills", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const { feature, tools } = registered();

			const skillFiles = Arr.flatMap(feature.resourcesDiscover().skillPaths, (path) => [
				`${path}/web-docs/SKILL.md`,
				`${path}/deep-research/SKILL.md`,
			]);

			const present = yield* Effect.forEach(skillFiles, (file) => fs.exists(file));

			yield* Effect.promise(feature.shutdown);
			expect({ names: Arr.map(tools, (tool) => tool.name), present }).toEqual({
				names: ["web_search", "web_fetch"],
				present: [true, true],
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("the tool definitions stay under 3 KB", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { feature, tools } = registered();
			const json = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(tools);

			yield* Effect.promise(feature.shutdown);
			expect(Buffer.byteLength(json)).toBeLessThan(3072);
		}),
	));
