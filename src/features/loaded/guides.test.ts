import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";

import { run } from "#devtools/testing/index.ts";
import { agentFileText, loadSkills } from "#src/client/pi/index.ts";
import { contextLabelOf, loadGuideIndex, loadedFrom } from "./index.ts";

const cwd = `${import.meta.dirname}/../../..`;
const agentDir = `${cwd}/agent`;

const shipped = Effect.gen(function* () {
	const { skills } = loadSkills({
		cwd,
		agentDir,
		includeDefaults: true,
		skillPaths: [`${cwd}/src/features/web`],
	});

	return yield* loadGuideIndex({
		agentDir,
		skills: Arr.map(skills, ({ name, filePath }) => ({ name, path: filePath })),
	});
});

test("each installed guide loads by its own body, including explicit skills and both prototypes", () =>
	run(
		Effect.gen(function* () {
			const index = yield* shipped;

			const label = contextLabelOf({ index, loaded: [] });

			expect(label.available).toEqual({ skill: 53, principle: 24, playbook: 22 });
			expect(index.guides).toHaveLength(99);

			const prototypes = Arr.filter(index.guides, ({ name }) => name === "prototype");

			expect(Arr.map(prototypes, ({ kind }) => kind)).toEqual(["skill", "playbook"]);

			for (const { path, kind, name } of index.guides) {
				const text = yield* agentFileText(path);
				const loaded = loadedFrom({ index, seen: [{ text, by: "agent" }] });

				expect(loaded).toEqual([{ kind, name, path, state: "full", by: "agent" }]);
			}
		}),
	));

test("guides with one or two unique lines require every marker", () =>
	run(
		Effect.gen(function* () {
			const index = yield* shipped;
			const sparse = Arr.filter(index.guides, ({ lines }) => lines.length < 3);

			for (const { lines, name, path, kind } of sparse) {
				const incomplete = Arr.dropRight(lines, 1);
				const load = (text: string) => loadedFrom({ index, seen: [{ text, by: "agent" }] });

				expect(load(Arr.join(incomplete, "\n"))).toEqual([]);
				expect(load(Arr.join(lines, "\n"))).toEqual([{ kind, name, path, state: "full", by: "agent" }]);
			}
		}),
	));
