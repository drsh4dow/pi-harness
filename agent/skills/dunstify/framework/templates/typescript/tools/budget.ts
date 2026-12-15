import { $ } from "bun";
import process from "node:process";
import { rm } from "node:fs/promises";

interface Run {
	readonly code: number;
	readonly output: string;
}

interface Drift {
	readonly falls: ReadonlyArray<string>;
	readonly rises: ReadonlyArray<string>;
}

interface Cap {
	readonly command: ReadonlyArray<string>;
	readonly limit: number;
	readonly pattern: string;
}

interface Measure {
	readonly count: number;
	readonly limit: number;
	readonly path: string;
}

interface CapLine extends Measure {
	readonly line: string;
	readonly over: boolean;
}

type Counts = Readonly<Record<string, number>>;

interface Audit extends Drift {
	readonly counts: Counts;
	readonly measures: ReadonlyArray<Measure>;
}

type Groups = Readonly<Partial<Record<string, string>>>;

const budgetPath = "budget.txt";
const suppressionsPath = "oxlint-suppressions.json";
const knownPath = ".dependency-cruiser-known-violations.json";
const limitsPath = "size-limits.txt";
const sourceRoot = "src";
const budgetStep = "bun tools/budget.ts";
const folderCap = 20;
const fileCap = 5000;
const none = 0;
const exitSuccess = 0;
const lastMatchExit = 1;
const usageExit = 2;
const firstArgument = 2;
const compilerLine = /^[^:]+:\d+:\d+: \w+ (?:typescript\(TS\d+\)|effecttsgo\([^)]+\)): /u;
const lintLine = /^(?<file>[^:]+):\d+:\d+: \w+ (?<rule>\S+): /u.source;
const scanLine = /^(?<file>[^:]+):\d+:\d+: \w+\[(?<rule>[^\]]+)\]: /u.source;
const widthLine = /^(?<line>(?<path>\S+) holds (?<count>\d+) entries(?<over>, over)?.*)$/u.source;
const sizeLine = /^(?<line>(?<path>\S+) is (?<count>\d+) tokens(?<over>, over)?.*)$/u.source;
const suppressedFile = /^\t"(?<file>[^"]+)": \{$/u.source;
const budgetLine = /^(?<key>.+) (?<count>\d+)$/u.source;
const staleSuppressions = "There are suppressions that do not occur anymore.";
const uncovered = "There are new violations not covered by the suppressions file.";
const staleKnown = "stale known violations in the baseline";
const bin = (name: string): string => `node_modules/.bin/${name}`;
const ruleFiles = await Array.fromAsync(new Bun.Glob("rules/*.yml").scan());
const rules = ruleFiles.toSorted();

const rawSteps = [
	...rules.map((rule) => `ast-grep scan --rule ${rule} ${sourceRoot}`),
	`depcruise ${sourceRoot} --output-type err-long`,
	"oxlint",
].join(" && ");

const width: Cap = {
	command: ["sh", "tools/width.sh", limitsPath, sourceRoot],
	limit: folderCap,
	pattern: widthLine,
};

const fileSize: Cap = {
	command: ["sh", "tools/file-size.sh", limitsPath],
	limit: fileCap,
	pattern: sizeLine,
};

const run = async (command: ReadonlyArray<string>): Promise<Run> => {
	const done = await $`${command}`.nothrow().quiet();

	return { code: done.exitCode, output: `${done.stdout.toString()}${done.stderr.toString()}` };
};

const runOrThrow = async (command: ReadonlyArray<string>): Promise<string> => {
	const { code, output } = await run(command);

	if (code > lastMatchExit) {
		throw new Error(`${command.join(" ")} failed:\n${output}`);
	}

	return output;
};

const lines = (text: string): Array<string> => text.split("\n").filter((line) => line !== "");

const groupsIn = (pattern: string, text: string): Array<Groups> =>
	lines(text).flatMap((line) => {
		const match = new RegExp(pattern, "u").exec(line);

		if (match === null) {
			return [];
		}

		return [match.groups ?? {}];
	});

const keysIn = (pattern: string, text: string): Array<string> =>
	groupsIn(pattern, text).map(({ file = "", rule = "" }) => `${file} ${rule}`);

const textOf = async (path: string): Promise<string> => {
	const file = Bun.file(path);

	if (!(await file.exists())) {
		return "";
	}

	return file.text();
};

const goneFiles = async (): Promise<Array<string>> => {
	const suppressed = groupsIn(suppressedFile, await textOf(suppressionsPath)).map(
		({ file = "" }) => file,
	);

	const gone = await Promise.all(
		suppressed.map(async (file) => {
			if (await Bun.file(file).exists()) {
				return [];
			}

			return [`${suppressionsPath} counts ${file}, which is gone.`];
		}),
	);

	return gone.flat();
};

const lint = async (): Promise<Drift & { readonly findings: ReadonlyArray<string> }> => {
	const { output } = await run([bin("oxlint"), "--format=agent"]);
	const reported = lines(output).filter((line) => !compilerLine.test(line));
	const compiler = lines(output).filter((line) => compilerLine.test(line));

	return {
		falls: [...reported.filter((line) => line.includes(staleSuppressions)), ...(await goneFiles())],
		findings: keysIn(lintLine, compiler.join("\n")),
		rises: reported.filter(
			(line) => !line.includes(staleSuppressions) && !line.includes(uncovered),
		),
	};
};

const boundaries = async (): Promise<Drift> => {
	const command = [bin("depcruise"), sourceRoot, "--output-type", "err-long"];

	if (await Bun.file(knownPath).exists()) {
		command.push("--ignore-known");
	}

	const { code, output } = await run(command);
	const stale = lines(output).filter((line) => line.includes(staleKnown));

	if (code === exitSuccess) {
		return { falls: stale, rises: [] };
	}

	return { falls: stale, rises: [output.trim()] };
};

const scans = async (): Promise<Array<string>> => {
	const found = await Promise.all(
		rules.map(async (rule) =>
			keysIn(
				scanLine,
				await runOrThrow([
					bin("ast-grep"),
					"scan",
					"--rule",
					rule,
					"--report-style",
					"short",
					sourceRoot,
				]),
			),
		),
	);

	return found.flat();
};

const measure = async (
	cap: Cap,
): Promise<Drift & { readonly measures: ReadonlyArray<Measure> }> => {
	const output = await runOrThrow(cap.command);

	const reported = groupsIn(cap.pattern, output).map(
		({ count = "", line = "", over, path = "" }): CapLine => ({
			count: Number(count),
			limit: cap.limit,
			line,
			over: over !== globalThis.undefined,
			path,
		}),
	);

	const linesWhere = (over: boolean): Array<string> =>
		reported
			.values()
			.filter((reading) => reading.over === over)
			.map((reading) => reading.line)
			.toArray();

	return { falls: linesWhere(false), measures: reported, rises: linesWhere(true) };
};

const committed = async (): Promise<Counts> => {
	const text = await textOf(budgetPath);

	return Object.fromEntries(
		groupsIn(budgetLine, text).map(({ count = "", key = "" }): readonly [string, number] => [
			key,
			Number(count),
		]),
	);
};

const tally = (findings: ReadonlyArray<string>): Counts =>
	Object.fromEntries(
		Map.groupBy(findings, (finding) => finding)
			.entries()
			.map(([key, group]: readonly [string, ReadonlyArray<string>]): readonly [string, number] => [
				key,
				group.length,
			]),
	);

const compare = (counts: Counts, budget: Counts): Drift => {
	const keys = [...new Set([...Object.keys(counts), ...Object.keys(budget)])].toSorted();
	const found = (key: string): number => counts[key] ?? none;
	const allowed = (key: string): number => budget[key] ?? none;

	const describe = (key: string): string =>
		`${key}: ${String(found(key))} found, ${budgetPath} allows ${String(allowed(key))}.`;

	const keysWhere = (kept: (key: string) => boolean): Array<string> =>
		keys
			.values()
			.filter((key) => kept(key))
			.map((key) => describe(key))
			.toArray();

	return {
		falls: keysWhere((key) => found(key) < allowed(key)),
		rises: keysWhere((key) => found(key) > allowed(key)),
	};
};

const audit = async (): Promise<Audit> => {
	const [linted, crossed, wide, sized, budget, scanned] = await Promise.all([
		lint(),
		boundaries(),
		measure(width),
		measure(fileSize),
		committed(),
		scans(),
	]);

	const counts = tally([...linted.findings, ...scanned].toSorted());
	const counted = compare(counts, budget);

	return {
		counts,
		falls: [...linted.falls, ...crossed.falls, ...wide.falls, ...sized.falls, ...counted.falls],
		measures: [...wide.measures, ...sized.measures],
		rises: [...linted.rises, ...crossed.rises, ...wide.rises, ...sized.rises, ...counted.rises],
	};
};

const report = (problems: ReadonlyArray<string>, hint: string): boolean => {
	if (problems.length === none) {
		return false;
	}

	process.stderr.write(`${[...problems, hint].join("\n")}\n`);
	process.exitCode = lastMatchExit;

	return true;
};

const gateBlock = (steps: string): string => ` && ${steps}"`;

const checkedManifest = async (expected: string): Promise<string> => {
	const manifest = await textOf("package.json");

	if (!manifest.includes(gateBlock(expected))) {
		throw new Error(`Restore the gate block in package.json: ${expected}`);
	}

	return manifest;
};

const switchGates = async (from: string, to: string): Promise<void> => {
	const manifest = await checkedManifest(from);

	await Bun.write("package.json", manifest.replace(gateBlock(from), gateBlock(to)));
};

const limitsAfter = async (measures: ReadonlyArray<Measure>): Promise<string> => {
	const reported = new Set(measures.map(({ path }) => path));
	const text = await textOf(limitsPath);

	const kept = lines(text).filter((line) => {
		const [path = ""] = line.split(" ");

		return !reported.has(path);
	});

	const baselines = measures.flatMap(({ count, limit, path }) => {
		if (count <= limit) {
			return [];
		}

		return [`${path} ${String(count)} baseline`];
	});

	return [...kept, ...baselines].map((line) => `${line}\n`).join("");
};

const check = async (): Promise<void> => {
	const { falls, rises } = await audit();

	report(rises, "Fix each new violation above.");
	report(
		falls,
		`Counts fell below the baseline. Run ${budgetStep} record and commit the lower baseline.`,
	);
};

const record = async (): Promise<void> => {
	const found = await audit();
	const hasBaseline = await Bun.file(budgetPath).exists();

	if (hasBaseline) {
		await checkedManifest(budgetStep);

		const refused = report(
			found.rises,
			`${budgetStep} record only lowers the baseline, so it wrote nothing. Fix each violation above, then run it again.`,
		);

		if (refused) {
			return;
		}
	} else {
		await checkedManifest(rawSteps);
	}

	await runOrThrow([bin("oxlint"), "--suppress-all"]);
	await runOrThrow([bin("oxlint"), "--prune-suppressions"]);
	await runOrThrow([bin("depcruise"), sourceRoot, "--baseline"]);
	await runOrThrow([bin("oxfmt"), suppressionsPath, knownPath]);
	await Bun.write(limitsPath, await limitsAfter(found.measures));

	await Bun.write(
		budgetPath,
		Object.entries(found.counts)
			.map(([key, count]: readonly [string, number]) => `${key} ${String(count)}\n`)
			.join(""),
	);

	if (!hasBaseline) {
		await switchGates(rawSteps, budgetStep);
	}
};

const left = async (path: string, empty: string): Promise<Array<string>> => {
	const text = await textOf(path);

	if (text.trim() === "" || text.trim() === empty) {
		return [];
	}

	return [`${path} still holds counts.`];
};

const finish = async (): Promise<void> => {
	const { counts, falls, rises } = await audit();
	const limits = await textOf(limitsPath);

	const remaining = [
		...rises,
		...falls,
		...Object.entries(counts).map(
			([key, count]: readonly [string, number]) => `${key}: ${String(count)} left.`,
		),
		...lines(limits).filter((line) => line.endsWith(" baseline")),
		...(await left(suppressionsPath, "{}")),
		...(await left(knownPath, "[]")),
	];

	const blocked = report(
		remaining,
		`${budgetStep} finish needs every count at zero. Fix what is left, run ${budgetStep} record, then finish again.`,
	);

	if (blocked) {
		return;
	}

	await switchGates(budgetStep, rawSteps);

	await Promise.all(
		[budgetPath, suppressionsPath, knownPath, "pins", "tools/budget.ts"].map(async (path) => {
			await rm(path, { force: true, recursive: true });
		}),
	);
};

const verbs = new Map([
	["check", check],
	["finish", finish],
	["record", record],
]);

const [verb = "check"] = process.argv.slice(firstArgument);
const chosen = verbs.get(verb);

if (chosen === globalThis.undefined) {
	process.stderr.write(`usage: ${budgetStep} [record | finish]\n`);
	process.exitCode = usageExit;
} else {
	await chosen();
}
