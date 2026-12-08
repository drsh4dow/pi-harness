import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Order from "effect/Order";
import * as Path from "effect/Path";

import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { syncSkillMask } from "./index.ts";

const scratch = scratchFolder("agy-skill-mask");

const stub = `---
description: Left out by the pi harness, which leaves ~/.agents/skills out of every agy session as pi does.
disable-model-invocation: true
---
`;

const skill = "---\nname: some-skill\ndescription: Does a thing.\n---\n\nThe body.\n";

const writeFile = (file: string, content: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;

		yield* fs.makeDirectory(path.dirname(file), { recursive: true });
		yield* fs.writeFileString(file, content);
	});

const maskedFiles = (mask: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const skills = `${mask}/.agents/skills`;
		const entries = yield* fs.readDirectory(skills, { recursive: true });

		const files = yield* Effect.filter(entries, (path) =>
			Effect.map(fs.stat(`${skills}/${path}`), ({ type }) => type === "File"),
		);

		return yield* Effect.forEach(Arr.sort(files, Order.String), (path) =>
			Effect.all({
				path: Effect.succeed(path),
				content: fs.readFileString(`${skills}/${path}`),
				written: Effect.map(fs.stat(`${skills}/${path}`), ({ ino, mtime }) => ({ ino, mtime })),
			}),
		);
	});

const userSkills = (world: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const skills = `${world}/home/.agents/skills`;

		yield* writeFile(`${skills}/kept/SKILL.md`, skill);
		yield* writeFile(`${world}/elsewhere/linked/SKILL.md`, skill);
		yield* fs.symlink(`${world}/elsewhere/linked`, `${skills}/linked`);
		yield* writeFile(`${skills}/notes.md`, skill);
		yield* writeFile(`${skills}/no-skill/README.md`, skill);
		yield* writeFile(`${world}/cache/pi-agent/agy/skill-mask/.agents/skills/gone/SKILL.md`, stub);
		yield* writeFile(`${world}/cache/pi-agent/agy/skill-mask/.agents/skills/kept/SKILL.md`, "an older stub\n");

		return { home: `${world}/home`, cacheHome: `${world}/cache` };
	});

test("the skill mask holds the stub for exactly each user skill with a SKILL.md, linked ones included, and a second sync writes nothing", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const world = `${scratch}/user-skills`;
			const homes = yield* userSkills(world);

			const mask = yield* syncSkillMask(homes);
			const first = yield* maskedFiles(mask);
			yield* syncSkillMask(homes);
			const second = yield* maskedFiles(mask);

			expect({ mask, files: Arr.map(first, ({ path, content }) => ({ path, content })), second }).toEqual({
				mask: `${world}/cache/pi-agent/agy/skill-mask`,
				files: [
					{ path: "kept/SKILL.md", content: stub },
					{ path: "linked/SKILL.md", content: stub },
				],
				second: first,
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("eight syncs at once all succeed and leave the same stubs", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const homes = yield* userSkills(`${scratch}/race`);

			const masks = yield* Effect.all(
				Arr.makeBy(8, () => syncSkillMask(homes)),
				{ concurrency: "unbounded" },
			);

			const files = yield* maskedFiles(`${homes.cacheHome}/pi-agent/agy/skill-mask`);

			expect({ masks: Arr.dedupe(masks).length, files: Arr.map(files, ({ path }) => path) }).toEqual({
				masks: 1,
				files: ["kept/SKILL.md", "linked/SKILL.md"],
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("a home without ~/.agents/skills leaves the skill mask empty", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const world = `${scratch}/no-skills`;

			yield* writeFile(`${world}/cache/pi-agent/agy/skill-mask/.agents/skills/gone/SKILL.md`, stub);

			const mask = yield* syncSkillMask({ home: `${world}/home`, cacheHome: `${world}/cache` });
			const files = yield* maskedFiles(mask);

			expect(files).toEqual([]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));
