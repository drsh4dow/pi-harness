import type { Api, Model } from "@earendil-works/pi-ai";
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type * as PlatformError from "effect/PlatformError";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import type { SessionAddress } from "#src/client/pi/sessions/index.ts";

const briefFields = {
	goal: Schema.String,
	state: Schema.OptionFromOptionalKey(Schema.String),
	facts: Schema.OptionFromOptionalKey(Schema.String),
	destinationFile: Schema.OptionFromOptionalKey(Schema.String),
	sharedDocuments: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	instructions: Schema.OptionFromOptionalKey(Schema.String),
};

export const Design = Schema.TaggedUnion({ Sketch: { path: Schema.String }, Yours: {} });

export type Design = typeof Design.Type;

const StagedReview = Schema.Struct({ pr: Schema.String, head: Schema.String });

export const StagedBrief = Schema.Union([
	Schema.Struct({
		role: Schema.Literal("owner"),
		...briefFields,
		ownerRules: Schema.OptionFromOptionalKey(Schema.String),
		design: Design,
		stepsFile: Schema.String,
	}),
	Schema.Struct({
		role: Schema.Literal("leaf"),
		...briefFields,
		review: Schema.optionalKey(StagedReview),
		allowPublish: Schema.optionalKey(Schema.Boolean),
	}),
]);

export type StagedBrief = typeof StagedBrief.Type;

const BriefJson = Schema.fromJsonString(StagedBrief);

const encodeBrief = (brief: StagedBrief) => Effect.orDie(Schema.encodeEffect(BriefJson)(brief));

export interface ChildPi {
	readonly session: SessionAddress;
	readonly name: string;
	readonly message: string;
	readonly model: Pick<Model<Api>, "provider" | "id">;
	readonly thinking: Option.Option<string>;
	readonly readOnly: boolean;
	readonly brief: StagedBrief;
}

interface StagedFiles {
	readonly message: string;
	readonly brief: string;
}

export class PiCli extends Context.Service<
	PiCli,
	{
		readonly stage: (
			child: Pick<ChildPi, "session" | "message" | "brief">,
		) => Effect.Effect<StagedFiles, PlatformError.PlatformError>;
		readonly launch: (
			child: ChildPi,
		) => Effect.Effect<readonly [string, ...Array<string>], PlatformError.PlatformError>;
		readonly unstage: (session: SessionAddress) => Effect.Effect<void>;
		readonly release: Effect.Effect<void>;
		readonly adopt: (sessions: ReadonlyArray<SessionAddress>) => Effect.Effect<void>;
	}
>()("pi-harness/client/pi/cli/PiCli") {}

const stagedFiles = ({ dir, id }: Pick<SessionAddress, "dir" | "id">): StagedFiles => ({
	message: `${dir}/${id}.message`,
	brief: `${dir}/${id}.brief.json`,
});

const ownerOnly = 0o600;

const argvOf = (
	childExtensions: ReadonlyArray<string>,
	{ session, name, model, thinking, readOnly }: ChildPi,
	files: StagedFiles,
) =>
	[
		"pi",
		"--provider",
		model.provider,
		"--model",
		`${model.provider}/${model.id}`,
		...Arr.flatMap(Option.toArray(thinking), (level) => ["--thinking", level]),
		"--session-id",
		session.id,
		"--session-dir",
		session.dir,
		"--name",
		name,
		"--no-extensions",
		...Arr.flatMap([...childExtensions, "builtin:codemode", "builtin:mcp"], (extension) => ["-e", extension]),
		"--no-context-files",
		"--tools",
		"+codemode",
		...(readOnly ? ["--exclude-tools", "edit,write"] : []),
		"--",
		`@${files.message}`,
	] as const;

export const piCliLayer = (childExtensions: ReadonlyArray<string>): Layer.Layer<PiCli, never, FileSystem.FileSystem> =>
	Layer.effect(
		PiCli,
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const staged = new Set<string>();

			const forget = (file: string) => Effect.sync(() => staged.delete(file));

			const remove = (files: Iterable<string>) =>
				Effect.forEach(files, (file) => Effect.andThen(forget(file), fs.remove(file, { force: true }))).pipe(
					Effect.ignore({ log: "Warn" }),
				);

			yield* Effect.addFinalizer(() => remove(staged));

			const stage = (child: Pick<ChildPi, "session" | "message" | "brief">) => {
				const files = stagedFiles(child.session);
				const write = (file: string, text: string) => fs.writeFileString(file, text, { mode: ownerOnly });

				return Effect.all([
					fs.makeDirectory(child.session.dir, { recursive: true, mode: 0o700 }),
					fs.chmod(child.session.dir, 0o700),
					Effect.sync(() => staged.add(files.message).add(files.brief)),
					write(files.message, child.message),
					Effect.flatMap(encodeBrief(child.brief), (json) => write(files.brief, json)),
				]).pipe(Effect.as(files));
			};

			return PiCli.of({
				stage,
				launch: (child) => Effect.map(stage(child), (files) => argvOf(childExtensions, child, files)),
				unstage: (session) => remove(Rec.values(stagedFiles(session))),
				release: Effect.sync(() => {
					staged.clear();
				}),
				adopt: (sessions) =>
					Effect.sync(() => {
						for (const session of sessions) {
							const files = stagedFiles(session);

							staged.add(files.message).add(files.brief);
						}
					}),
			});
		}),
	);

export const makeSessionFolder = (
	dir: string,
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem> =>
	Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeDirectory(dir, { recursive: true, mode: 0o700 }));

class BriefUnreadable extends Schema.TaggedError<BriefUnreadable, { readonly brand: unique symbol }>()(
	"BriefUnreadable",
	{ file: Schema.String, why: Schema.String },
) {}

export const readBriefFile = Effect.fn("readBriefFile")(function* (file: string) {
	const fs = yield* FileSystem.FileSystem;

	const json = yield* Effect.mapError(fs.readFileString(file), (error) =>
		BriefUnreadable.make({ file, why: error.reason._tag }),
	);

	return yield* Effect.mapError(Schema.decodeEffect(BriefJson)(json), (error) =>
		BriefUnreadable.make({ file, why: error.message }),
	);
});

export const readStagedBrief = (session: Pick<SessionAddress, "dir" | "id">) =>
	readBriefFile(stagedFiles(session).brief);

export const unwrapMessage =
	(session: Pick<SessionAddress, "dir" | "id">) =>
	(input: string): Option.Option<string> => {
		const opening = `<file name="${stagedFiles(session).message}">\n`;
		const closing = "\n</file>\n";

		return Str.startsWith(opening)(input) && Str.endsWith(closing)(input)
			? Option.some(Str.slice(opening.length, -closing.length)(input))
			: Option.none();
	};

export const delegatesFolder = (home: string) => `${home}/.local/state/pi-agent/delegates`;
