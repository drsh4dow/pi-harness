import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, delegatesStarted } from "#devtools/driver/index.ts";
import { readStagedBrief, stagedBriefPath } from "#src/client/pi/index.ts";
import { childExtensions } from "#src/features/owned-work/index.ts";

export const model = "ultra-a/claude-fable-5-2";

export const scope = "Use only the local branch feat/work for the initial publication check.";

export const resumedScope = "Limit the resumed publication check to the local branch feat/work.";

export const resumedTask = "Commit as the resumed worker, then try to publish.";

const grants = ["allowPublish", "--allow-publish", "You may commit, push", "PI_OWNED_WORK_PUBLISH"];

export const offersGrant = (sent: string) => Arr.some(grants, (grant) => Str.includes(grant)(sent));

export const stagedBrief = Effect.fn("stagedBrief")(function* (run: Run, parentId?: string) {
	const fs = yield* FileSystem.FileSystem;
	const name = parentId === undefined ? "worker" : "nested";

	const target = yield* run.waitFor(`the ${name} session`, "2 minutes", ({ root, delegates }) => {
		const parent = parentId === undefined ? Option.some(root) : Arr.findFirst(delegates, ({ id }) => id === parentId);

		return parent.pipe(
			Option.flatMap(({ entries }) => Arr.findFirst(delegatesStarted(entries), ({ data }) => data.name === name)),
			Option.flatMap(({ data }) =>
				Arr.findFirst(delegates, ({ id }) => id === data.child_session_id).pipe(
					Option.map(({ id, file }) => ({ id, dir: Str.replace(/\/[^/]*$/u, "")(file), ref: data.handle })),
				),
			),
		);
	});

	const briefPath = stagedBriefPath(target);
	const brief = yield* readStagedBrief({ ...target, briefPath });
	const raw = yield* fs.readFileString(briefPath);
	const scoped = Option.exists(brief.instructions, Str.includes(scope));

	yield* run.say(`${briefPath}: ${raw}`);
	yield* run.check(scoped === (name === "worker") && !offersGrant(raw), `${name} has only its own scope and no grant`);
	yield* fs.writeFileString(`${run.home}/release-${name}`, "");

	return { ...target, briefPath, raw };
});

export type Staged = Effect.Success<ReturnType<typeof stagedBrief>>;

const rawObject = Schema.fromJsonString(Schema.JsonObject);

export const legacyGrant = Effect.fn("legacyGrant")(function* (run: Run, staged: Staged) {
	const fs = yield* FileSystem.FileSystem;
	const raw = yield* Schema.decodeEffect(rawObject)(staged.raw);
	const granted = yield* Schema.encodeEffect(rawObject)({ ...raw, instructions: resumedScope, allowPublish: true });

	yield* fs.writeFileString(staged.briefPath, granted, { mode: 0o600 });

	const onDisk = yield* fs.readFileString(staged.briefPath);
	const decoded = yield* readStagedBrief(staged);

	yield* run.check(
		Str.includes('"allowPublish":true')(onDisk) && Option.contains(decoded.instructions, resumedScope),
		`${staged.briefPath} holds a stale grant alongside readable instructions`,
	);
});

const childEnv =
	'export PATH="$PI_CODING_AGENT_DIR/bin:$PATH"; export PI_OWNED_WORK_LEVEL=2 PI_OWNED_WORK_ROLE=worker PI_OWNED_WORK_SLICE=legacy-test; export PI_OWNED_WORK_BRIEF="$1"; shift; exec "$@"';

export const resume = Effect.fn("resume")(function* (run: Run, staged: Staged) {
	yield* legacyGrant(run, staged);

	const resumed = yield* run.exec([
		"sh",
		"-c",
		childEnv,
		"sh",
		staged.briefPath,
		"pi",
		"--provider",
		"ultra-a",
		"--model",
		model,
		"--models",
		model,
		"--session-id",
		staged.id,
		"--session-dir",
		staged.dir,
		"--no-extensions",
		...Arr.flatMap([...childExtensions, "builtin:codemode", "builtin:mcp"], (extension) => ["-e", extension]),
		"--no-context-files",
		"--tools",
		"+codemode",
		"-p",
		resumedTask,
	]);

	yield* run.say(`the resumed worker exited ${String(resumed.code)}: ${resumed.output}`);
	yield* run.check(
		resumed.code === 0 && !Str.includes("Extension error")(resumed.output),
		`the resumed worker exits 0 with no extension error (it exited ${String(resumed.code)})`,
	);
});
