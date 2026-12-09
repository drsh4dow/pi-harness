import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Random from "effect/Random";

const maskStub = `---
description: Left out by the pi harness, which leaves ~/.agents/skills out of every agy session as pi does.
disable-model-invocation: true
---
`;

const userSkillNames = Effect.fn("userSkillNames")(function* (home: string) {
	const fs = yield* FileSystem.FileSystem;
	const skills = `${home}/.agents/skills`;

	const entries = yield* fs
		.readDirectory(skills)
		.pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed([])));

	return yield* Effect.filter(entries, (name) =>
		fs
			.exists(`${skills}/${name}/SKILL.md`)
			.pipe(Effect.catchReason("PlatformError", "BadResource", () => Effect.succeed(false))),
	);
});

const writeStub = Effect.fn("writeStub")(function* (folder: string) {
	const fs = yield* FileSystem.FileSystem;
	const file = `${folder}/SKILL.md`;

	const current = yield* fs
		.readFileString(file)
		.pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("")));

	if (current === maskStub) {
		return;
	}

	const nonce = yield* Random.nextInt;
	const temporary = `${file}.${String(nonce)}.tmp`;

	yield* fs.makeDirectory(folder, { recursive: true });
	yield* fs.writeFileString(temporary, maskStub).pipe(
		Effect.andThen(fs.rename(temporary, file)),
		Effect.onError(() => Effect.ignore(fs.remove(temporary))),
	);
});

export const syncSkillMask = Effect.fn("syncSkillMask")(function* ({
	home,
	cacheHome,
}: {
	readonly home: string;
	readonly cacheHome: string;
}) {
	const fs = yield* FileSystem.FileSystem;
	const mask = `${cacheHome}/pi-agent/agy/skill-mask`;
	const skills = `${mask}/.agents/skills`;
	const names = yield* userSkillNames(home);

	yield* fs.makeDirectory(skills, { recursive: true });

	const masked = yield* fs.readDirectory(skills);
	const gone = Arr.difference(masked, names);

	yield* Effect.forEach(gone, (name) => fs.remove(`${skills}/${name}`, { recursive: true, force: true }));
	yield* Effect.forEach(names, (name) => writeStub(`${skills}/${name}`));

	return mask;
});
