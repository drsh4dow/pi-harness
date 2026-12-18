import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Record from "effect/Record";
import * as Str from "effect/String";

import { run } from "#devtools/testing/index.ts";
import { shippedSkills, triggerCases } from "./routing.fixture.ts";
import { skillsSection } from "./skills.ts";

const explicit = [
	"automate-me",
	"blast-radius",
	"bro",
	"code-review",
	"correct",
	"create-formal-verification-skill",
	"create-verification-skill",
	"domain-modeling",
	"dunstify",
	"grill-with-docs",
	"how",
	"improve-codebase-architecture",
	"in-your-own-words",
	"ketchup",
	"ketchup-video",
	"maintain-formal-verification-skill",
	"maintain-verification-skill",
	"make-bot-ui",
	"no-prose",
	"prototype",
	"recall",
	"reflect",
	"reframe",
	"retro",
	"sharpen",
	"statechart",
	"tdd",
	"teach",
	"to-spec",
	"to-tickets",
	"typescript-best-practices",
	"wait-what",
	"why",
	"wizard",
	"writing-good-commits",
];

test("Pi discovers all 53 skills and lists exactly the skills with trigger cases", () =>
	run(
		Effect.gen(function* () {
			const { skills, diagnostics } = shippedSkills();
			const triggers = yield* triggerCases;
			const listed = Arr.sort(Record.keys(triggers), Str.Order);
			const names = Arr.map(skills, ({ name }) => name);
			const section = Option.getOrElse(skillsSection(skills), () => "");
			const rows = Str.matchAll(/^- (?<name>[a-z0-9-]+):/gmu)(section);
			const shown = Arr.map([...rows], (row) => row.groups?.["name"] ?? "");

			expect(diagnostics).toEqual([]);
			expect(skills).toHaveLength(53);
			expect(listed).toHaveLength(18);
			expect(Arr.sort(names, Str.Order)).toEqual(Arr.sort([...listed, ...explicit], Str.Order));
			expect(Arr.sort(shown, Str.Order)).toEqual(listed);
		}),
	));

test("all 14 skills named in SYSTEM.md are listed", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const system = yield* fs.readFileString(`${import.meta.dirname}/../../../agent/SYSTEM.md`);
			const { skills } = shippedSkills();
			const named = Arr.filter(skills, ({ name }) => Str.includes(`**${name}**`)(system));
			const hidden = Arr.filter(named, (skill) => skill.disableModelInvocation);

			expect(named).toHaveLength(14);
			expect(Arr.map(hidden, ({ name }) => name)).toEqual([]);
		}),
	));

test("skills and their references protect unrelated changes", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;

			const found = yield* Effect.forEach(shippedSkills().skills, ({ baseDir }) =>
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
