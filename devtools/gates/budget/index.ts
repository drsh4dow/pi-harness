import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import {
	type Finding,
	type Gate,
	type Measure,
	gates,
	knownPath,
	linesOf,
	measuredTools,
	parsed,
	ranUpTo,
	suppressions,
	suppressionsPath,
	textOf,
	wordsOf,
	write,
} from "./gates.ts";

const self = "devtools/gates/budget/index.ts";
const step = `bun ${self}`;
const budgetPath = "budget.txt";
const limitsPath = "size-limits.txt";
const manifestPath = "package.json";
const knipPath = "knip.jsonc";
const finishDeletes = [budgetPath, suppressionsPath, knownPath, "pins", "devtools/gates/budget"];

const recordHint = `Counts fell below the baseline. Run ${step} record and commit what it writes.`;
const riseHint = "Fix each new violation above.";
const refusedHint = `${step} record only lowers the baseline, so it wrote nothing. Fix each violation above, then run it again.`;
const finishHint = `${step} finish needs every count at zero. Fix what is left, run ${step} record, then finish again.`;

interface Planned {
	readonly tool: string;
	readonly raw: ReadonlyArray<string>;
	readonly gate: Gate;
}

const toolOf = (raw: ReadonlyArray<string>) => {
	const [program = "", script = ""] = raw;

	return program === "sh" ? Str.replace(/\.sh$/u, "")(Str.replace(/^.*\//u, "")(script)) : program;
};

const isWrapped = (argv: ReadonlyArray<string>) => {
	const [runner, file] = argv;

	return runner === "bun" && file === self;
};

const plannedOf = (argv: ReadonlyArray<string>): Option.Option<Planned> => {
	const wrapped = isWrapped(argv);
	const raw = wrapped ? Arr.drop(argv, 2) : argv;
	const tool = toolOf(raw);
	const gate = Option.fromNullishOr(gates.get(tool));

	return Option.map(
		Option.filter(gate, () => wrapped || Arr.contains(measuredTools, tool)),
		(kept) => ({ tool, raw, gate: kept }),
	);
};

const Scripts = Schema.Record(Schema.String, Schema.String);

const CheckInputs = Schema.Record(Schema.String, Schema.Array(Schema.String));

const Manifest = Schema.StructWithRest(Schema.Struct({ scripts: Scripts, checkInputs: Schema.optional(CheckInputs) }), [
	Schema.Record(Schema.String, Schema.Unknown),
]);

const ManifestJson = Schema.fromJsonString(Schema.Unknown, { space: "\t" });

const manifest = parsed({ path: manifestPath, schema: Schema.fromJsonString(Manifest), missing: { scripts: {} } });

const planned = Effect.map(manifest, ({ scripts }) =>
	Arr.getSomes(Arr.map(Rec.values(scripts), (command) => plannedOf(wordsOf(command)))),
);

const budgetLine = /^(?<key>\S+ \S+) (?<count>\d+)$/u;

const budget = Effect.map(textOf(budgetPath), (found) =>
	Option.map(found, (content) =>
		Rec.fromEntries(
			Arr.flatMap(linesOf(content), (line) => {
				const groups = budgetLine.exec(line)?.groups;

				return groups === undefined ? [] : [[groups["key"] ?? "", Number(groups["count"])] as const];
			}),
		),
	),
);

const toolOfKey = (key: string) => {
	const [, rule = ""] = Str.split(key, " ");
	const [tool] = Str.split(rule, "/");

	return tool;
};

const compared = (
	findings: ReadonlyArray<Finding>,
	allowed: Readonly<Record<string, number>>,
	tools: ReadonlyArray<string>,
) => {
	const counts = Rec.map(
		Arr.groupBy(findings, ({ key }) => key),
		(group) => group.length,
	);

	const budgeted = Rec.filter(allowed, (_count, key) => Arr.contains(tools, toolOfKey(key)));
	const keys = Arr.sort(Arr.union(Rec.keys(counts), Rec.keys(budgeted)), Str.Order);
	const found = (key: string) => counts[key] ?? 0;
	const most = (key: string) => budgeted[key] ?? 0;
	const described = (key: string) => `${key}: ${String(found(key))} found, ${budgetPath} allows ${String(most(key))}.`;

	const detailsOf = (key: string) =>
		Arr.map(
			Arr.filter(findings, (finding) => finding.key === key),
			({ detail }) => `  ${detail}`,
		);

	const risen = Arr.filter(keys, (key) => found(key) > most(key));
	const fallen = Arr.filter(keys, (key) => found(key) < most(key));

	return {
		counts,
		rises: Arr.flatMap(risen, (key: string) => [described(key), ...detailsOf(key)]),
		falls: Arr.map(fallen, described),
	};
};

const reported = (problems: ReadonlyArray<string>, hint: string) =>
	Effect.gen(function* () {
		if (Arr.isReadonlyArrayEmpty(problems)) {
			return false;
		}

		yield* Console.error(Arr.join([...problems, hint], "\n"));
		process.exitCode = 1;

		return true;
	});

const auditOf = (plans: ReadonlyArray<Planned>) =>
	Effect.gen(function* () {
		const audits = yield* Effect.forEach(plans, ({ gate, raw }) => gate.audit(raw), { concurrency: "unbounded" });
		const allowed = yield* budget;
		const findings = Arr.flatMap(audits, (audit) => audit.findings);
		const tools = Arr.map(plans, ({ tool }) => tool);

		const counted = compared(
			findings,
			Option.getOrElse(allowed, () => ({})),
			tools,
		);

		return {
			allowed,
			counts: counted.counts,
			measures: Arr.flatMap(audits, (audit) => audit.measures),
			rises: [...Arr.flatMap(audits, (audit) => audit.rises), ...counted.rises],
			falls: [...Arr.flatMap(audits, (audit) => audit.falls), ...counted.falls],
		};
	});

const check = (raw: ReadonlyArray<string>, gate: Gate) =>
	Effect.gen(function* () {
		const { rises, falls } = yield* auditOf([{ tool: toolOf(raw), raw, gate }]);

		yield* reported(rises, riseHint);
		yield* reported(falls, recordHint);
	});

const pathOfLine = (line: string) => {
	const [path = ""] = wordsOf(line);

	return path;
};

const baselineOf = (measure: Measure) =>
	measure.count > measure.limit ? [`${measure.path} ${String(measure.count)} baseline`] : [];

const limitsAfter = (content: string, measures: ReadonlyArray<Measure>) => {
	const byPath = new Map(Arr.map(measures, (measure) => [measure.path, measure] as const));
	const listed = new Set(Arr.map(linesOf(content), pathOfLine));

	const kept = Arr.flatMap(linesOf(content), (line) => {
		const measure = byPath.get(pathOfLine(line));

		return measure === undefined ? [line] : baselineOf(measure);
	});

	const added = Arr.flatMap(
		Arr.filter(measures, ({ path }) => !listed.has(path)),
		baselineOf,
	);

	return Arr.join([...kept, ...added, ""], "\n");
};

const budgetText = (counts: Readonly<Record<string, number>>) => {
	const keys = Arr.sort(Rec.keys(counts), Str.Order);

	return Arr.join([...Arr.map(keys, (key) => `${key} ${String(counts[key] ?? 0)}`), ""], "\n");
};

const record = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const plans = yield* planned;
	const audit = yield* auditOf(plans);

	if (Option.isSome(audit.allowed) && (yield* reported(audit.rises, refusedHint))) {
		return;
	}

	yield* Effect.forEach(plans, ({ gate, raw }) => gate.record(raw), { discard: true });

	const written = yield* Effect.filter([suppressionsPath, knownPath], (path) => fs.exists(path));

	if (Arr.isReadonlyArrayNonEmpty(written)) {
		yield* ranUpTo(0)(["oxfmt", ...written]);
	}

	const limits = yield* textOf(limitsPath);

	if (Option.isSome(limits)) {
		yield* write({ path: limitsPath, content: limitsAfter(limits.value, audit.measures) });
	}

	yield* write({ path: budgetPath, content: budgetText(audit.counts) });
});

const Known = Schema.Unknown.pipe(Schema.Array, Schema.fromJsonString);

const knownLeft = Effect.map(parsed({ path: knownPath, schema: Known, missing: [] }), (known) =>
	known.length === 0 ? [] : [`${knownPath} still holds ${String(known.length)} known violations.`],
);

const suppressionsLeft = Effect.map(suppressions, (counted) => {
	const total = Num.sumAll(
		Arr.flatMap(Rec.values(counted), (rules) => Arr.map(Rec.values(rules), ({ count }) => count)),
	);

	return total === 0 ? [] : [`${suppressionsPath} still holds ${String(total)} suppressions.`];
});

const budgetIgnore =
	/^\s*(?:"(?:@ast-grep\/cli|dependency-cruiser)",?|\/\/ devtools\/gates\/budget\/index\.ts runs them .*)$/u;

const withoutBudgetIgnores = (content: string) =>
	Arr.join(
		Arr.filter(Str.split(content, "\n"), (line) => !budgetIgnore.test(line)),
		"\n",
	);

const unwrapped = (command: string) => {
	const argv = wordsOf(command);

	return isWrapped(argv) ? Arr.join(Arr.drop(argv, 2), " ") : command;
};

const finish = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const plans = yield* planned;
	const audit = yield* auditOf(plans);
	const limits = yield* textOf(limitsPath);
	const suppressed = yield* suppressionsLeft;
	const known = yield* knownLeft;

	const remaining = [
		...audit.rises,
		...audit.falls,
		...Arr.map(Rec.toEntries(audit.counts), ([key, count]) => `${key}: ${String(count)} left.`),
		...Arr.filter(linesOf(Option.getOrElse(limits, () => "")), Str.endsWith(" baseline")),
		...suppressed,
		...known,
	];

	if (yield* reported(remaining, finishHint)) {
		return;
	}

	const { scripts, checkInputs, ...rest } = yield* manifest;
	const kept = (paths: ReadonlyArray<string>) => Arr.filter(paths, (path) => !Arr.contains(finishDeletes, path));
	const inputs = checkInputs === undefined ? {} : { checkInputs: Rec.map(checkInputs, kept) };
	const rewritten = { ...rest, scripts: Rec.map(scripts, unwrapped), ...inputs };

	const json = yield* Effect.orDie(Schema.encodeEffect(ManifestJson)(rewritten));

	yield* write({ path: manifestPath, content: `${json}\n` });
	yield* ranUpTo(0)(["oxfmt", manifestPath]);

	const knip = yield* textOf(knipPath);

	if (Option.isSome(knip)) {
		yield* write({ path: knipPath, content: withoutBudgetIgnores(knip.value) });
	}

	yield* Effect.forEach(finishDeletes, (path) => fs.remove(path, { recursive: true, force: true }), {
		discard: true,
	});
});

const usage = `usage: ${step} record | finish | <gate command>, a call of ${Arr.join(Arr.fromIterable(gates.keys()), ", ")}`;

const stopped = ({ message }: { readonly message: string }) =>
	Effect.gen(function* () {
		yield* Console.error(message);
		process.exitCode = 2;
	});

const program = Effect.gen(function* () {
	const args = Arr.drop(process.argv, 2);
	const [verb] = args;

	if (verb === "record") {
		return yield* record;
	}

	if (verb === "finish") {
		return yield* finish;
	}

	const gate = Option.fromNullishOr(gates.get(toolOf(args)));

	if (Option.isNone(gate)) {
		return yield* stopped({ message: usage });
	}

	return yield* check(args, gate.value);
});

NodeRuntime.runMain(
	program.pipe(Effect.catchTags({ ToolFailed: stopped, PlatformError: stopped }), Effect.provide(NodeServices.layer)),
);
