import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import type * as PlatformError from "effect/PlatformError";
import * as Predicate from "effect/Predicate";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

export const suppressionsPath = "oxlint-suppressions.json";
export const knownPath = ".dependency-cruiser-known-violations.json";

class ToolFailed extends Schema.TaggedError<ToolFailed, { readonly brand: unique symbol }>()("ToolFailed", {
	message: Schema.String,
}) {}

export interface Finding {
	readonly key: string;
	readonly detail: string;
}

export interface Measure {
	readonly path: string;
	readonly count: number;
	readonly limit: number;
}

interface Audit {
	readonly rises: ReadonlyArray<string>;
	readonly falls: ReadonlyArray<string>;
	readonly findings: ReadonlyArray<Finding>;
	readonly measures: ReadonlyArray<Measure>;
}

type Services = FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner;

type Step<Value> = Effect.Effect<Value, ToolFailed | PlatformError.PlatformError, Services>;

export interface Gate {
	readonly audit: (argv: ReadonlyArray<string>) => Step<Audit>;
	readonly record: (argv: ReadonlyArray<string>) => Step<void>;
}

interface Ran {
	readonly code: number;
	readonly stdout: string;
	readonly output: string;
}

const audited = (parts: Partial<Audit>): Audit => ({ rises: [], falls: [], findings: [], measures: [], ...parts });

export const linesOf = (text: string) => Arr.filter(Str.split(text, "\n"), Str.isNonEmpty);

export const wordsOf = (command: string) => Arr.filter(Str.split(command, " "), Str.isNonEmpty);

const textOfStream = <Failure>(stream: Stream.Stream<Uint8Array, Failure>) =>
	stream.pipe(Stream.decodeText, Stream.mkString);

const ran = Effect.fn("ran")(function* (argv: ReadonlyArray<string>) {
	const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
	const [program = "", ...args] = argv;
	const binary = program === "sh" ? program : `node_modules/.bin/${program}`;
	const handle = yield* spawner.spawn(ChildProcess.make(binary, args, { stdin: "ignore" }));

	const { code, stdout, stderr } = yield* Effect.all(
		{ code: handle.exitCode, stdout: textOfStream(handle.stdout), stderr: textOfStream(handle.stderr) },
		{ concurrency: 3 },
	);

	return { code, stdout, output: `${stdout}${stderr}` } satisfies Ran;
}, Effect.scoped);

const failed = (argv: ReadonlyArray<string>, output: string) =>
	ToolFailed.make({ message: `${Arr.join(argv, " ")} failed:\n${output}` });

export const ranUpTo = (most: number) => (argv: ReadonlyArray<string>) =>
	Effect.filterOrFail(
		ran(argv),
		({ code }) => code <= most,
		({ output }) => failed(argv, output),
	);

const decoded =
	<Value>(schema: Schema.Codec<Value, string>) =>
	(argv: ReadonlyArray<string>, { stdout, output }: Ran) =>
		Effect.mapError(Schema.decodeEffect(schema)(stdout), () => failed(argv, output));

export const textOf = (path: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) =>
		Effect.flatMap(fs.exists(path), (exists) =>
			exists ? Effect.asSome(fs.readFileString(path)) : Effect.succeedNone,
		),
	);

export const write = ({ path, content }: { readonly path: string; readonly content: string }) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) =>
		Effect.andThen(fs.writeFileString(`${path}.budget-tmp`, content), fs.rename(`${path}.budget-tmp`, path)),
	);

export const parsed = <Value>({
	path,
	schema,
	missing,
}: {
	readonly path: string;
	readonly schema: Schema.Codec<Value, string>;
	readonly missing: Value;
}) =>
	Effect.flatMap(
		textOf(path),
		Option.match({
			onNone: () => Effect.succeed(missing),
			onSome: (content) =>
				Effect.mapError(Schema.decodeEffect(schema)(content), () =>
					ToolFailed.make({ message: `devtools/gates/budget cannot read ${path}.` }),
				),
		}),
	);

const RuleCounts = Schema.Record(Schema.String, Schema.Struct({ count: Schema.Finite }));

const Suppressions = Schema.Record(Schema.String, RuleCounts).pipe(Schema.fromJsonString);

export const suppressions = parsed({ path: suppressionsPath, schema: Suppressions, missing: {} });

const goneFiles = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const counts = yield* suppressions;
	const gone = yield* Effect.filter(Rec.keys(counts), (file) => Effect.map(fs.exists(file), (exists) => !exists));

	return Arr.map(gone, (file) => `${suppressionsPath} counts ${file}, which is gone.`);
});

const Span = Schema.Struct({ line: Schema.Finite, column: Schema.Finite });

const Label = Schema.Struct({ span: Span });

const Diagnostic = Schema.Struct({
	code: Schema.optional(Schema.String),
	filename: Schema.String,
	message: Schema.String,
	labels: Schema.Array(Label),
});

type Diagnostic = typeof Diagnostic.Type;

const Linted = Schema.fromJsonString(Schema.Struct({ diagnostics: Schema.Array(Diagnostic) }));

const staleSuppression = "There are suppressions that do not occur anymore.";
const uncovered = "There are new violations not covered by the suppressions file.";

const placeOf = ({ filename, labels }: Diagnostic) => {
	const [label] = labels;

	return label === undefined ? filename : `${filename}:${String(label.span.line)}:${String(label.span.column)}`;
};

const diagnosticLine = (diagnostic: Diagnostic) =>
	`${placeOf(diagnostic)} ${diagnostic.code ?? ""} ${diagnostic.message}`;

const isCompiler = (diagnostic: Diagnostic) => Str.startsWith("typescript(TS")(diagnostic.code ?? "");

const oxlint: Gate = {
	audit: (argv) =>
		Effect.gen(function* () {
			const command = [...argv, "--format", "json"];
			const linted = yield* ran(command);
			const { diagnostics } = yield* decoded(Linted)(command, linted);
			const gone = yield* goneFiles;
			const reported = Arr.filter(diagnostics, (diagnostic) => !isCompiler(diagnostic));
			const stale = Arr.filter(reported, ({ message }) => message === staleSuppression);
			const fresh = Arr.filter(reported, ({ message }) => message !== staleSuppression && message !== uncovered);

			return audited({
				falls: [...Arr.map(stale, () => `${suppressionsPath} counts more than oxlint finds.`), ...gone],
				rises: Arr.map(fresh, diagnosticLine),
				findings: Arr.map(Arr.filter(diagnostics, isCompiler), (diagnostic) => ({
					key: `${diagnostic.filename} oxlint/${diagnostic.code ?? ""}`,
					detail: diagnosticLine(diagnostic),
				})),
			});
		}),
	record: (argv) =>
		Effect.andThen(ranUpTo(1)([...argv, "--suppress-all"]), ranUpTo(1)([...argv, "--prune-suppressions"])),
};

const staleKnown = "stale known violations in the baseline";

const staleKnownLines = (output: string) =>
	Arr.map(Arr.filter(linesOf(output), Str.includes(staleKnown)), (line) => `${knownPath}: ${Str.trim(line)}`);

const depcruise: Gate = {
	audit: (argv) =>
		Effect.map(ran([...argv, "--ignore-known"]), ({ code, output }) =>
			audited({ falls: staleKnownLines(output), rises: code === 0 ? [] : [Str.trim(output)] }),
		),
	record: (argv) =>
		Effect.flatMap(ranUpTo(0)([...argv, "--output-type", "baseline"]), ({ stdout }) =>
			write({ path: knownPath, content: stdout }),
		),
};

const Position = Schema.Struct({ line: Schema.Finite });

const Match = Schema.Struct({
	file: Schema.String,
	ruleId: Schema.String,
	message: Schema.String,
	range: Schema.Struct({ start: Position }),
});

const Matches = Match.pipe(Schema.Array, Schema.fromJsonString);

const astGrep: Gate = {
	audit: (argv) =>
		Effect.gen(function* () {
			const command = [...argv, "--json=compact"];
			const scanned = yield* ranUpTo(1)(command);
			const matches = yield* decoded(Matches)(command, scanned);

			return audited({
				findings: Arr.map(matches, ({ file, ruleId, message, range }) => ({
					key: `${file} ast-grep/${ruleId}`,
					detail: `${file}:${String(range.start.line + 1)} ${ruleId} ${message}`,
				})),
			});
		}),
	record: () => Effect.void,
};

const Named = Schema.Struct({ name: Schema.String, line: Schema.optional(Schema.Finite) });

const Found = Schema.Union([Named, Schema.Array(Named)]);

const IssueField = Schema.Union([Schema.String, Schema.Array(Found)]);

const Issue = Schema.StructWithRest(Schema.Struct({ file: Schema.String }), [Schema.Record(Schema.String, IssueField)]);

const Report = Schema.fromJsonString(Schema.Struct({ issues: Schema.Array(Issue) }));

const nameOf = ({ name, line }: typeof Named.Type) => (line === undefined ? name : `${name} at line ${String(line)}`);

const foundLine = (file: string, kind: string) => (found: typeof Found.Type) => {
	const names = "name" in found ? [nameOf(found)] : Arr.map(found, nameOf);

	return `${file} unused ${kind} ${Arr.join(names, ", ")}`;
};

const issueFindings = (issue: typeof Issue.Type) =>
	Arr.flatMap(Rec.toEntries(issue), ([kind, field]) => {
		const key = `${issue.file} knip/${kind}`;

		return Predicate.isString(field)
			? []
			: Arr.map(field, (found) => ({ key, detail: foundLine(issue.file, kind)(found) }));
	});

const knip: Gate = {
	audit: (argv) =>
		Effect.gen(function* () {
			const command = [...argv, "--reporter", "json", "--no-exit-code"];
			const reportRun = yield* ranUpTo(0)(command);
			const { issues } = yield* decoded(Report)(command, reportRun);

			const findings = Arr.flatMap(issues, issueFindings);

			return audited({ findings });
		}),
	record: () => Effect.void,
};

const strayMarkdown = /^(?<file>\S+) is markdown outside /u;

const markdown: Gate = {
	audit: (argv) =>
		Effect.map(ranUpTo(1)(argv), ({ output }) =>
			audited({
				findings: Arr.flatMap(linesOf(output), (line) => {
					const file = strayMarkdown.exec(line)?.groups?.["file"];

					return file === undefined ? [] : [{ key: `${file} markdown/outside`, detail: line }];
				}),
			}),
		),
	record: () => Effect.void,
};

const isOver = ({ line }: { readonly line: string }) => Str.includes(", over ")(line);

const lineOf = ({ line }: { readonly line: string }) => line;

const measured = (pattern: RegExp, limit: number): Gate => ({
	audit: (argv) =>
		Effect.map(ranUpTo(1)(argv), ({ output }) => {
			const readings = Arr.flatMap(linesOf(output), (line) => {
				const groups = pattern.exec(line)?.groups;

				return groups === undefined
					? []
					: [{ line, path: groups["path"] ?? "", count: Number(groups["count"]), limit }];
			});

			const over = Arr.filter(readings, isOver);
			const under = Arr.filter(readings, (reading) => !isOver(reading));

			return audited({ falls: Arr.map(under, lineOf), rises: Arr.map(over, lineOf), measures: readings });
		}),
	record: () => Effect.void,
});

export const gates = new Map([
	["oxlint", oxlint],
	["depcruise", depcruise],
	["ast-grep", astGrep],
	["knip", knip],
	["markdown", markdown],
	["file-size", measured(/^(?<path>\S+) is (?<count>\d+) tokens/u, 5000)],
	["width", measured(/^(?<path>\S+) holds (?<count>\d+) entries/u, 20)],
]);

export const measuredTools = ["file-size", "width"];
