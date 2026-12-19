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
		description: "Thinking level (overrides the profile)",
	},
);

export const delegateParams = Type.Object(
	{
		name: words("Worker name (required for new workers)"),
		message: words("Self-contained task or follow-up (required for new workers)"),
		continues: words("Ref of a finished worker to resume. Only message and group may change."),
		instructionsFile: words(
			"Profile path (relative, absolute or ~/). Only model, thinking and readonly apply. To use its instructions, ask the worker to read the file.",
		),
		model: words(`Use ${modelChoices}. Required unless set in the profile.`),
		thinking: Type.Optional(thinking),
		fast: Type.Optional(
			Type.Boolean({
				description:
					"Inherit /fast by default. Set false to opt out or true to require an active user authorization.",
			}),
		),
		cwd: words("Worker directory (defaults to the current directory)"),
		group: words("Group name for workers whose results should arrive together"),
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
