import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";

import { run } from "#devtools/testing/index.ts";
import { repo } from "./scratch.fixture.ts";

const installedHash = Effect.fn("installedHash")(function* (dir: string) {
	const fs = yield* FileSystem.FileSystem;
	const root = yield* fs.lstat(dir);

	expect(root.type).toBe("Directory");

	const entries = yield* fs.readDirectory(dir, { recursive: true });
	const hash = new Bun.CryptoHasher("sha256");

	const paths = Arr.sort(entries, (left: string, right: string) =>
		Buffer.compare(Buffer.from(left), Buffer.from(right)),
	);

	for (const path of paths) {
		const file = `${dir}/${path}`;
		const info = yield* fs.lstat(file);

		if (info.type !== "Directory") {
			expect({ path, type: info.type }).toEqual({ path, type: "File" });

			const content = yield* fs.readFile(file);

			hash.update(`${path}\0${String(content.byteLength)}\0`).update(content);
		}
	}

	return hash.digest("hex");
});

const skill = Schema.Struct({
	commit: Schema.String,
	ref: Schema.String,
	computedHash: Schema.String,
	installMode: Schema.Literal("copy"),
	skillPath: Schema.String,
	source: Schema.Literal("drsh4dow/dunst"),
	sourceType: Schema.Literal("github"),
});

const lock = Schema.fromJsonString(
	Schema.Struct({ version: Schema.Literal(2), skills: Schema.Struct({ dunst: skill, dunstify: skill }) }),
);

test("both installed Dunst skills match the same Git pin and their skills.sh v2 hashes", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const text = yield* fs.readFileString(`${repo}/skills-lock.json`);
			const { skills } = yield* Schema.decodeEffect(lock)(text);
			const { commit } = skills.dunst;

			expect(commit).toMatch(/^[0-9a-f]{40}$/u);

			for (const name of ["dunst", "dunstify"] as const) {
				const computedHash = yield* installedHash(`${repo}/agent/skills/${name}`);

				expect(skills[name]).toMatchObject({
					commit,
					ref: commit,
					skillPath: `skills/${name}/SKILL.md`,
					computedHash,
				});
			}
		}),
	));

test("the skills.sh hash covers nested files, including changes outside SKILL.md", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const dir = yield* fs.makeTempDirectoryScoped();

			yield* fs.makeDirectory(`${dir}/docs`);
			yield* fs.writeFileString(`${dir}/docs/b.md`, "b\n");
			yield* fs.writeFileString(`${dir}/SKILL.md`, "a\n");

			const before = yield* installedHash(dir);

			expect(before).toBe("b22c4d22aa319d2924312fa18fcbfedc88fa89c74dbd8f298c683e1caf7b7f24");

			yield* fs.writeFileString(`${dir}/docs/b.md`, "c\n");

			const after = yield* installedHash(dir);

			expect(after).not.toBe(before);
		}),
	));
