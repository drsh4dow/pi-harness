import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { run } from "#devtools/testing/index.ts";
import { loadSkills } from "#src/client/pi/index.ts";
import { skillsSection } from "./skills.ts";

const harness = `${import.meta.dirname}/../../..`;

const shippedSkills = () =>
	loadSkills({
		cwd: harness,
		agentDir: `${harness}/agent`,
		skillPaths: [`${harness}/src/features/web`],
		includeDefaults: true,
	}).skills;

test("the Poteto workflows are available to the model and the three explicit-only commands stay unlisted", () => {
	const skills = shippedSkills();
	const shown = Option.getOrElse(skillsSection(skills), () => "");
	const names = Arr.map(skills, ({ name }) => name);

	const listed = [
		"agent-browser",
		"architect",
		"arena",
		"benchmark-checklist",
		"control-cli",
		"control-ui",
		"deslop",
		"dunst",
		"figure-it-out",
		"grilling",
		"interrogate",
		"no-comments",
		"show-me-your-work",
		"swarm",
		"technical-writing",
		"unslop",
		"writing-good-tickets",
	];

	const explicit = ["dunstify", "grill-with-docs", "writing-good-commits"];

	expect(Arr.sort(names, Str.Order)).toEqual(Arr.sort([...listed, ...explicit], Str.Order));

	for (const name of listed) {
		expect(shown).toContain(`- ${name}:`);
	}

	for (const name of explicit) {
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
