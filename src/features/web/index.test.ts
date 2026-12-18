import { expect, test } from "bun:test";

import type { SessionShutdownEvent, SessionStartEvent } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Function from "effect/Function";
import * as Schema from "effect/Schema";

import { fakePiEvents } from "#devtools/testing/index.ts";
import { web } from "./index.ts";

interface Handlers {
	session_start: (event: SessionStartEvent) => Promise<void>;
	session_shutdown: (event: SessionShutdownEvent) => Promise<void>;
}

const quit: SessionShutdownEvent = { type: "session_shutdown", reason: "quit" };

const registered = () => {
	const tools: Array<{ readonly name: string }> = [];
	const { on, handlerOf } = fakePiEvents<Handlers>();

	web({})({
		registerTool: (tool) => {
			tools.push(tool);
		},
		appendUsage: Function.constVoid,
		on,
	});

	return { handlerOf, tools };
};

test("the web entry registers search and fetch under 3 KB", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { handlerOf, tools } = registered();
			const json = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(tools);

			yield* Effect.promise(() => handlerOf("session_shutdown")(quit));

			expect(Arr.map(tools, (tool) => tool.name)).toEqual(["web_search", "web_fetch"]);
			expect(Buffer.byteLength(json)).toBeLessThan(3072);
		}),
	));
