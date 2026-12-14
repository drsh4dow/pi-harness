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

test("a worker shares the primary's engineering preferences but is counted separately", () =>
	runTest(
		Effect.gen(function* () {
			const system = yield* agentFile("SYSTEM.md");

			expect(roleOf(`${system}\n\nYou are a worker. Your final reply goes to your parent.`)).toBe("worker");
		}),
	));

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

test("historical owner and leaf sessions keep their recorded roles", () => {
	expect(roleOf("<role>\nYou own one slice.\n</role>")).toBe("owner");
	expect(roleOf("<role>\nYou are a leaf.\n</role>")).toBe("leaf");
});

test("a preamble with no role block that does not open as SYSTEM.md does reads as none", () => {
	expect(roleOf("You are a helpful assistant.")).toBe("none");
});
