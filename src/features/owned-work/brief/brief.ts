import * as Arr from "effect/Array";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Str from "effect/String";
import { type Static, Type } from "typebox";

import { BriefSources } from "#src/client/brief-sources/index.ts";
import { type ModelCaller, modelChoices, modelOf, thinkingLevels } from "#src/features/owned-work/models.ts";
import { BadDelegate, type Brief } from "#src/features/owned-work/work.ts";
import { parseProfile } from "./profile.ts";

const words = (description: string) => Type.Optional(Type.String({ pattern: String.raw`\S`, description }));

const thinking = Type.Union(
	Arr.map(thinkingLevels, (level) => Type.Literal(level)),
	{
		description: "Thinking level for this worker. Overrides the profile. Omit both to use Pi's default.",
	},
);

export const delegateParams = Type.Object(
	{
		name: words("A short name for this worker. Required for a new assignment."),
		message: words(
			"Give the worker its objective, constraints and relevant facts. It has its own session. Required for a new assignment.",
		),
		continues: words(
			"Resume a settled worker by ref. Only message and group can change. Without a message it checks what its last tool call did before continuing.",
		),
		instructionsFile: words(
			"A profile with instructions for this worker. Paths can start with ~/ or be relative to your working directory.",
		),
		model: words(`Choose ${modelChoices}. Required unless the profile names one. Overrides the profile.`),
		thinking: Type.Optional(thinking),
		cwd: words("Working directory for this worker, such as its git worktree. Defaults to yours."),
		group: words("Workers started with the same group name while the group runs wake you together."),
	},
	{ additionalProperties: false },
);

export type DelegateParams = typeof delegateParams;

const absoluteOf = Effect.fn("absoluteOf")(function* (cwd: string, file: string) {
	const path = yield* Path.Path;
	const home = yield* Effect.orElseSucceed(Config.String("HOME"), () => "~");

	return path.resolve(cwd, Str.replace(/^~(?=\/)/u, home)(file));
});

const instructionsOf = Effect.fn("instructionsOf")(function* (cwd: string, file: string) {
	const sources = yield* BriefSources;
	const absolute = yield* absoluteOf(cwd, file);

	const text = yield* Effect.mapError(sources.read(absolute), ({ why }) =>
		BadDelegate.make({ why: `cannot read instructionsFile ${file}: ${why}` }),
	);

	const profile = yield* Effect.mapError(parseProfile(text), (why) =>
		BadDelegate.make({ why: `instructionsFile ${file} has bad frontmatter: ${why}` }),
	);

	return { ...profile, file: absolute };
});

const folderOf = Effect.fn("folderOf")(function* (cwd: string, folder: string) {
	const sources = yield* BriefSources;
	const absolute = yield* absoluteOf(cwd, folder);

	return yield* Effect.mapError(sources.realFolder(absolute), ({ why }) =>
		BadDelegate.make({ why: `cannot start in cwd ${folder}: ${why}` }),
	);
});

export const parseCall = Effect.fn("parseCall")(function* (
	ctx: ModelCaller,
	call: Static<DelegateParams> & { readonly name: string; readonly message: string },
) {
	const cwd = yield* Option.fromUndefinedOr(call.cwd).pipe(
		Option.map((folder) => folderOf(ctx.cwd, folder)),
		Effect.transposeOption,
	);

	const profile = yield* Option.fromUndefinedOr(call.instructionsFile).pipe(
		Option.map((file) => instructionsOf(ctx.cwd, file)),
		Effect.transposeOption,
	);

	const named = Option.orElse(Option.fromUndefinedOr(call.model), () => Option.flatMap(profile, (own) => own.model));
	const wanted = yield* Effect.fromOption(named, () => BadDelegate.make({ why: `name a model: ${modelChoices}` }));
	const model = yield* modelOf(ctx, wanted);

	const brief: Brief = {
		name: call.name,
		message: call.message,
		model,
		thinking: Option.orElse(Option.fromUndefinedOr(call.thinking), () =>
			Option.flatMap(profile, (own) => own.thinking),
		),
		readOnly: Option.exists(profile, (own) => own.readOnly),
		instructions: Option.map(profile, ({ file, text }) => ({ file, text })),
	};

	return { brief, cwd: Option.getOrElse(cwd, () => ctx.cwd) };
});
