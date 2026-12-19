import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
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
import { ChildReply, type SessionAddress } from "#src/client/pi/sessions/index.ts";

const AuthorizedMode = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("session") }),
	Schema.Struct({ kind: Schema.Literal("until"), deadline: Schema.Finite }),
]);

const FastGrant = Schema.Struct({
	path: Schema.NonEmptyString,
	id: Schema.NonEmptyString,
	mode: AuthorizedMode,
});

export type FastGrant = typeof FastGrant.Type;

export const StagedBrief = Schema.Struct({
	fast: Schema.optionalKey(FastGrant),
	model: Schema.Struct({ provider: Schema.NonEmptyString, id: Schema.NonEmptyString }),
	thinking: Schema.OptionFromNullOr(Schema.NonEmptyString),
	readOnly: Schema.Boolean,
	instructions: Schema.OptionFromOptionalKey(Schema.String),
});

export type StagedBrief = typeof StagedBrief.Type;

const BriefJson = Schema.fromJsonString(StagedBrief);

const encodeBrief = Schema.encodeEffect(BriefJson);

export const PI_OWNED_WORK_BRIEF = "PI_OWNED_WORK_BRIEF";

export type StagedTarget = Pick<SessionAddress, "dir" | "id"> & { readonly ref: string };

export interface ChildPi extends StagedBrief {
	readonly session: SessionAddress;
	readonly ref: string;
	readonly name: string;
	readonly message: string;
}

export class PiCli extends Context.Service<
	PiCli,
	{
		readonly launch: (
			child: ChildPi,
		) => Effect.Effect<readonly [string, ...Array<string>], PlatformError.PlatformError>;
		readonly rejection: (target: StagedTarget) => Effect.Effect<Option.Option<ChildReply>>;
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
	rejection: `${target.dir}/${target.id}.${target.ref}.rejection`,
});

const ownerOnly = 0o600;

class BriefUnreadable extends Schema.TaggedError<BriefUnreadable, { readonly brand: unique symbol }>()(
	"BriefUnreadable",
	{ file: Schema.String, why: Schema.String },
) {}

export const SkillRef = Schema.Struct({
	kind: Schema.Literal("skill"),
	name: Schema.NonEmptyString,
	path: Schema.NonEmptyString,
});

const AgyContext = Schema.Struct({
	cwd: Schema.NonEmptyString,
	role: Schema.Literal("worker"),
	level: Schema.Literals([2, 3]),
	readOnly: Schema.Boolean,
	brief: Schema.NonEmptyString,
	preamble: Schema.NonEmptyString,
	section: Schema.optional(Schema.NonEmptyString),
	skillRefs: Schema.Array(SkillRef),
});

const contextJson = Schema.fromJsonString(AgyContext);

export const stageAgyContext = Effect.fn("stageAgyContext")(function* (brief: string, context: typeof AgyContext.Type) {
	const text = yield* Schema.encodeEffect(contextJson)(context);

	yield* writeAtomic({ path: agyContextPath(brief), text, mode: ownerOnly });
});

type WorkerTarget = Pick<typeof AgyContext.Type, "brief" | "cwd" | "level" | "readOnly">;

export const readAgyContext = Effect.fn("readAgyContext")(function* (target: WorkerTarget) {
	const fs = yield* FileSystem.FileSystem;
	const file = agyContextPath(target.brief);
	const text = yield* fs.readFileString(file);
	const context = yield* Schema.decodeEffect(contextJson)(text);

	for (const key of ["brief", "cwd", "level", "readOnly"] as const) {
		if (context[key] !== target[key]) {
			return yield* BriefUnreadable.make({
				file,
				why: `expected ${key} ${String(target[key])}, found ${String(context[key])}`,
			});
		}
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
						encodeBrief(child).pipe(
							Effect.orDie,
							Effect.flatMap((json) => write(files.brief, json)),
						),
					]).pipe(Effect.as(argvOf(childExtensions, child, files)));
				},
				rejection: (target) =>
					fs.readFileString(stagedFiles(target).rejection).pipe(
						Effect.map((why) => Option.some(ChildReply.Errored({ why }))),
						Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedNone),
						Effect.orElseSucceed((error) => Option.some(ChildReply.Errored({ why: error.message }))),
					),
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

type Active = Pick<ExtensionContext, "thinkingLevel"> & { readonly model: StagedBrief["model"] | undefined };

const mismatch = ({ model, thinking }: StagedBrief, active: Active) => {
	const expected = `${model.provider}/${model.id}`;
	const actual = active.model;

	if (actual?.provider !== model.provider || actual.id !== model.id) {
		const selected = actual === undefined ? "no model" : `provider ${actual.provider}, model ${actual.id}`;

		return Option.some(`Requested provider ${model.provider}, model ${model.id}, but Pi selected ${selected}.`);
	}

	return thinking.pipe(
		Option.filter((level) => level !== active.thinkingLevel),
		Option.map(
			(level) =>
				`Requested ${expected} with thinking ${level}, but Pi selected ${active.thinkingLevel ?? "no level"}.`,
		),
	);
};

export const checkSelection = Effect.fn("checkSelection")(function* (session: StagedSession, active: Active) {
	const target = stagedTargetOf(session);

	if (Option.isNone(target)) {
		return Option.some("No staged brief for this session.");
	}

	const files = stagedFiles(target.value);
	const fs = yield* FileSystem.FileSystem;

	const problem = yield* readBriefFile(files.brief).pipe(
		Effect.match({
			onFailure: () => Option.some(`Cannot read the model selection in ${files.brief}.`),
			onSuccess: (selection) => mismatch(selection, active),
		}),
	);

	if (Option.isSome(problem)) {
		yield* fs
			.writeFileString(files.rejection, problem.value, { mode: ownerOnly })
			.pipe(Effect.ignore({ log: "Warn" }));
	}

	return problem;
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
