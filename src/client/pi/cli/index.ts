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

import { writeAtomic } from "#src/client/files/index.ts";
import { agentDir } from "#src/client/pi/runtime/index.ts";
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
	}),
]);

export type StagedBrief = typeof StagedBrief.Type;

const BriefJson = Schema.fromJsonString(StagedBrief);

const encodeBrief = (brief: StagedBrief) => Effect.orDie(Schema.encodeEffect(BriefJson)(brief));

export const PI_OWNED_WORK_BRIEF = "PI_OWNED_WORK_BRIEF";

export type StagedTarget = Pick<SessionAddress, "dir" | "id"> & { readonly ref: string };

export interface ChildPi {
	readonly session: SessionAddress;
	readonly ref: string;
	readonly name: string;
	readonly message: string;
	readonly model: Pick<Model<Api>, "provider" | "id">;
	readonly thinking: Option.Option<string>;
	readonly readOnly: boolean;
	readonly brief: StagedBrief;
}

export class PiCli extends Context.Service<
	PiCli,
	{
		readonly launch: (
			child: ChildPi,
		) => Effect.Effect<readonly [string, ...Array<string>], PlatformError.PlatformError>;
		readonly unstage: (target: StagedTarget) => Effect.Effect<void>;
		readonly release: Effect.Effect<void>;
		readonly adopt: (targets: ReadonlyArray<StagedTarget>) => Effect.Effect<void>;
		readonly warnsOnDeprecatedDirs: (cwd: string) => Effect.Effect<boolean>;
	}
>()("pi-harness/client/pi/cli/PiCli") {}

export const stagedBriefPath = ({ dir, id, ref }: StagedTarget): string => `${dir}/${id}.${ref}.brief.json`;

const agyContextPath = (brief: string) => `${brief}.context`;

const stagedFiles = (target: StagedTarget) => ({
	message: `${target.dir}/${target.id}.${target.ref}.message`,
	brief: stagedBriefPath(target),
	context: agyContextPath(stagedBriefPath(target)),
});

const ownerOnly = 0o600;

class BriefUnreadable extends Schema.TaggedError<BriefUnreadable, { readonly brand: unique symbol }>()(
	"BriefUnreadable",
	{ file: Schema.String, why: Schema.String },
) {}

const AgyContext = Schema.Struct({
	cwd: Schema.String,
	shared: Schema.String,
	appendSystemPrompt: Schema.String,
	contextFiles: Schema.Array(Schema.Struct({ path: Schema.String, content: Schema.String })),
	skills: Schema.optional(Schema.String),
});

const contextJson = Schema.fromJsonString(AgyContext);

export const stageAgyContext = Effect.fn("stageAgyContext")(function* (brief: string, context: typeof AgyContext.Type) {
	const text = yield* Schema.encodeEffect(contextJson)(context);

	yield* writeAtomic({ path: agyContextPath(brief), text, mode: ownerOnly });
});

export const readAgyContext = Effect.fn("readAgyContext")(function* (brief: string, cwd: string) {
	const fs = yield* FileSystem.FileSystem;
	const file = agyContextPath(brief);
	const context = yield* Effect.flatMap(fs.readFileString(file), Schema.decodeEffect(contextJson));

	if (context.cwd !== cwd) {
		return yield* BriefUnreadable.make({ file, why: `expected ${cwd}, found ${context.cwd}` });
	}

	return context;
});

const argvOf = (
	childExtensions: ReadonlyArray<string>,
	{ session, name, model, thinking, readOnly }: ChildPi,
	files: ReturnType<typeof stagedFiles>,
) =>
	[
		"pi",
		"--provider",
		model.provider,
		"--model",
		`${model.provider}/${model.id}`,
		"--models",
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

const piOwnTools: ReadonlySet<string> = new Set(["fd", "rg", "fd.exe", "rg.exe"]);

const isCustomTool = (entry: string) => !Str.startsWith(".")(entry) && !piOwnTools.has(Str.toLowerCase(entry));

const deprecationChecks = (fs: FileSystem.FileSystem) => (dir: string) => [
	fs.exists(`${dir}/hooks`),
	Effect.map(fs.readDirectory(`${dir}/tools`), Arr.some(isCustomTool)),
];

export const piCliLayer = (childExtensions: ReadonlyArray<string>): Layer.Layer<PiCli, never, FileSystem.FileSystem> =>
	Layer.effect(
		PiCli,
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const staged = new Set<string>();

			const remember = (files: ReturnType<typeof stagedFiles>) => {
				for (const file of Rec.values(files)) {
					staged.add(file);
				}
			};

			const forget = (file: string) => Effect.sync(() => staged.delete(file));

			const remove = (files: Iterable<string>) =>
				Effect.forEach(files, (file) => Effect.andThen(forget(file), fs.remove(file, { force: true }))).pipe(
					Effect.ignore({ log: "Warn" }),
					Effect.uninterruptible,
				);

			yield* Effect.addFinalizer(() => remove(staged));

			return PiCli.of({
				launch: (child) => {
					const files = stagedFiles({ dir: child.session.dir, id: child.session.id, ref: child.ref });
					const write = (file: string, text: string) => fs.writeFileString(file, text, { mode: ownerOnly });

					return Effect.all([
						fs.makeDirectory(child.session.dir, { recursive: true, mode: 0o700 }),
						fs.chmod(child.session.dir, 0o700),
						Effect.sync(() => {
							remember(files);
						}),
						write(files.message, child.message),
						Effect.flatMap(encodeBrief(child.brief), (json) => write(files.brief, json)),
					]).pipe(Effect.as(argvOf(childExtensions, child, files)));
				},
				unstage: (target) => remove(Rec.values(stagedFiles(target))),
				release: Effect.sync(() => {
					staged.clear();
				}),
				adopt: (targets) =>
					Effect.sync(() => {
						for (const target of targets) {
							remember(stagedFiles(target));
						}
					}),
				warnsOnDeprecatedDirs: (cwd) =>
					Effect.forEach(Arr.flatMap([agentDir(), `${cwd}/.pi`], deprecationChecks(fs)), (check) =>
						Effect.orElseSucceed(check, () => false),
					).pipe(Effect.map(Arr.some(Boolean))),
			});
		}),
	);

export const makeSessionFolder = (
	dir: string,
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem> =>
	Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeDirectory(dir, { recursive: true, mode: 0o700 }));

export const readBriefFile = Effect.fn("readBriefFile")(function* (file: string) {
	const fs = yield* FileSystem.FileSystem;

	const json = yield* Effect.mapError(fs.readFileString(file), (error) =>
		BriefUnreadable.make({ file, why: error.reason._tag }),
	);

	return yield* Effect.mapError(Schema.decodeEffect(BriefJson)(json), (error) =>
		BriefUnreadable.make({ file, why: error.message }),
	);
});

type StagedSession = Pick<SessionAddress, "dir" | "id"> & { readonly briefPath: string | undefined };

const plainRef = /^[A-Za-z0-9_-]+$/u;

const stagedTargetOf = ({ dir, id, briefPath }: StagedSession): Option.Option<StagedTarget> => {
	const prefix = `${dir}/${id}.`;
	const suffix = ".brief.json";

	return Option.fromUndefinedOr(briefPath).pipe(
		Option.filter((path) => Str.startsWith(prefix)(path) && Str.endsWith(suffix)(path)),
		Option.map(Str.slice(prefix.length, -suffix.length)),
		Option.filter((ref) => plainRef.test(ref)),
		Option.map((ref) => ({ dir, id, ref })),
	);
};

export const readStagedBrief = Effect.fn("readStagedBrief")(function* (session: StagedSession) {
	const target = stagedTargetOf(session);

	if (Option.isNone(target)) {
		return yield* BriefUnreadable.make({
			file: session.briefPath ?? PI_OWNED_WORK_BRIEF,
			why: `not ${session.dir}/${session.id}.<ref>.brief.json`,
		});
	}

	return yield* readBriefFile(stagedBriefPath(target.value));
});

export const unwrapMessage =
	(session: StagedSession) =>
	(input: string): Option.Option<string> =>
		Option.flatMap(stagedTargetOf(session), (target) => {
			const opening = `<file name="${stagedFiles(target).message}">\n`;
			const closing = "\n</file>\n";

			return Str.startsWith(opening)(input) && Str.endsWith(closing)(input)
				? Option.some(Str.slice(opening.length, -closing.length)(input))
				: Option.none();
		});
