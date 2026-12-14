import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { offerOf } from "./offer.ts";

const agentDir = `${import.meta.dirname}/../../agent`;

const roleOf = (preamble: string) =>
	offerOf({ role: "system", content: "", timestamp: 0, sections: { preamble } }).role;

const agentFile = (path: string) =>
	FileSystem.FileSystem.pipe(Effect.flatMap((fs) => fs.readFileString(`${agentDir}/${path}`)));

const runTest = <Value, Failure>(effect: Effect.Effect<Value, Failure, FileSystem.FileSystem>) =>
	effect.pipe(Effect.provide(NodeServices.layer), Effect.runPromise);

test.each(["owner", "leaf"] as const)("the %s role file of this checkout reads as that role", (role) =>
	runTest(
		Effect.gen(function* () {
			const block = yield* agentFile(`roles/${role}.md`);

			expect(roleOf(block)).toBe(role);
		}),
	),
);

test("the SYSTEM.md of this checkout, with no role block, reads as the root", () =>
	runTest(
		Effect.gen(function* () {
			const system = yield* agentFile("SYSTEM.md");

			expect(roleOf(system)).toBe("root");
		}),
	));

test("a historical root role block still reads as the root", () => {
	expect(roleOf("<role>\nYou work for the human at this terminal.\n</role>")).toBe("root");
});

test.each(["owner", "leaf"] as const)("the %s role block after SYSTEM.md reads as that role", (role) =>
	runTest(
		Effect.gen(function* () {
			const system = yield* agentFile("SYSTEM.md");
			const block = yield* agentFile(`roles/${role}.md`);

			expect(roleOf(`${system}\n${block}`)).toBe(role);
		}),
	),
);

test("a preamble with no role block that does not open as SYSTEM.md does reads as none", () => {
	expect(roleOf("You are a helpful assistant.")).toBe("none");
});
