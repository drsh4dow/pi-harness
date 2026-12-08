import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { offerOf } from "./offer.ts";

const rolesDir = `${import.meta.dirname}/../../agent/roles`;

test.each(["root", "owner", "leaf"] as const)("the %s role file of this checkout reads as that role", (role) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const preamble = yield* fs.readFileString(`${rolesDir}/${role}.md`);

			expect(offerOf({ role: "system", content: "", timestamp: 0, sections: { preamble } }).role).toBe(role);
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);
