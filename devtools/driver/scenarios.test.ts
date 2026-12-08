import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Str from "effect/String";

import { fastScenarios, liveScenarios } from "./scenarios.ts";

const repo = Str.replace(/\/devtools\/driver$/u, "")(import.meta.dirname);

const scenarioFiles = Effect.promise(() =>
	Array.fromAsync(new Bun.Glob("**/*.scenario.ts").scan({ cwd: repo, onlyFiles: true })),
).pipe(Effect.map((files) => Arr.filter(files, (file) => !Str.includes("node_modules/")(file))));

test("every scenario in the repo is listed exactly once, as fast or live, and every listed file exists", () =>
	Effect.runPromise(
		Effect.map(scenarioFiles, (files) => {
			const listed = [...fastScenarios, ...liveScenarios];

			expect(Arr.sort(listed, Str.Order)).toEqual(Arr.sort(files, Str.Order));
		}),
	));
