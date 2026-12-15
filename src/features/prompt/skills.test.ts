import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { run, scratchFolder } from "#devtools/testing/index.ts";
import { loadSkills } from "#src/client/pi/index.ts";
import { skillsSection } from "./skills.ts";

const scratch = scratchFolder("skills-test");
const harness = `${import.meta.dirname}/../../..`;

const shippedSkills = () =>
	loadSkills({
		cwd: scratch,
		agentDir: `${harness}/agent`,
		skillPaths: [`${harness}/src/features/web`],
		includeDefaults: true,
	}).skills;

test("the catalog lists design help but leaves explicit-only skills out", () => {
	const skills = shippedSkills();
	const shown = Option.getOrElse(skillsSection(skills), () => "");
	const names = Arr.map(skills, ({ name }) => name);

	expect(names).not.toContain("codebase-design");

	for (const name of ["reframe", "sharpen", "dunst"]) {
		expect(shown).toContain(`- ${name}:`);
	}

	for (const name of [
		"arena",
		"interrogate",
		"swarm",
		"unslop",
		"technical-writing",
		"ketchup-video",
		"reflect",
		"dunstify",
	]) {
		expect(names).toContain(name);
		expect(shown).not.toContain(`- ${name}:`);
	}
});

test("skills and their references protect unrelated changes", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;

			const found = yield* Effect.forEach(shippedSkills(), ({ baseDir }) =>
				Effect.gen(function* () {
					const entries = yield* fs.readDirectory(baseDir, { recursive: true });
					const files = Arr.map(Arr.filter(entries, Str.endsWith(".md")), (doc) => `${baseDir}/${doc}`);

					return yield* Effect.filter(files, (file) =>
						Effect.map(fs.readFileString(file), Str.includes("reset --hard")),
					);
				}),
			);

			expect(Arr.flatten(found)).toEqual([]);
		}),
	));
