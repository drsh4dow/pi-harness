import { expect, test } from "bun:test";

import type { SessionShutdownEvent, SessionStartEvent } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { web } from "./index.ts";

interface Handlers {
	session_start: (event: SessionStartEvent) => Promise<void>;
	resources_discover: () => { readonly skillPaths: ReadonlyArray<string> };
	session_shutdown: (event: SessionShutdownEvent) => Promise<void>;
}

const quit: SessionShutdownEvent = { type: "session_shutdown", reason: "quit" };

const registered = () => {
	const tools: Array<{ readonly name: string }> = [];
	const handlers: Partial<Handlers> = {};

	web({})({
		registerTool: (tool) => {
			tools.push(tool);
		},
		on: <Name extends keyof Handlers>(event: Name, handler: Handlers[Name]) => {
			handlers[event] = handler;
		},
	});

	const handlerOf = <Name extends keyof Handlers>(event: Name) =>
		Option.getOrThrow(Option.fromUndefinedOr(handlers[event]));

	return { handlerOf, tools };
};

test("the web entry gives pi web_search, web_fetch and the folder holding both skills", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const { handlerOf, tools } = registered();

			const skillFiles = Arr.flatMap(handlerOf("resources_discover")().skillPaths, (path) => [
				`${path}/web-docs/SKILL.md`,
				`${path}/deep-research/SKILL.md`,
			]);

			const present = yield* Effect.forEach(skillFiles, (file) => fs.exists(file));

			yield* Effect.promise(() => handlerOf("session_shutdown")(quit));
			expect({ names: Arr.map(tools, (tool) => tool.name), present }).toEqual({
				names: ["web_search", "web_fetch"],
				present: [true, true],
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("the tool definitions stay under 3 KB", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { handlerOf, tools } = registered();
			const json = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(tools);

			yield* Effect.promise(() => handlerOf("session_shutdown")(quit));
			expect(Buffer.byteLength(json)).toBeLessThan(3072);
		}),
	));
