import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";

import { todayGuides } from "./client.ts";
import { keyOf } from "./guides.ts";

test("the usage inventory includes the canonical guides and both prototypes", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const files = yield* todayGuides;
			const keys = Arr.map(files, keyOf);

			expect(Arr.filter(files, ({ kind }) => kind === "skill")).toHaveLength(53);
			expect(Arr.filter(files, ({ kind }) => kind === "principle")).toHaveLength(24);
			expect(Arr.filter(files, ({ kind }) => kind === "playbook")).toHaveLength(22);
			expect(keys).toContain("skill:prototype");
			expect(keys).toContain("playbook:prototype");
		}).pipe(Effect.provide(NodeServices.layer)),
	));
