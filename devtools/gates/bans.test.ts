import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import { type Ban, type Zone, bans, sampleOf } from "./bans.ts";
import { bin, repo, run, workspaceOf } from "./scratch.fixture.ts";

interface Case {
	readonly name: string;
	readonly path: string;
	readonly text: string;
	readonly finding: string;
	readonly count: number;
}

const scratch = scratchFolder("bans-test");

const zones: ReadonlyArray<Zone> = ["runtime code", "runtime tests", "devtools code", "devtools tests"];

const pathIn: Readonly<Record<Zone, (name: string) => string>> = {
	"runtime code": (name) => `src/features/gate-fixture/${name}.ts`,
	"runtime tests": (name) => `src/features/gate-fixture/${name}.test.ts`,
	"devtools code": (name) => `devtools/gate-fixture/${name}.ts`,
	"devtools tests": (name) => `devtools/gate-fixture/${name}.test.ts`,
};

const importsOf = (ban: Ban): ReadonlyArray<string> =>
	Arr.flatMap(ban.imports ?? [], ([module, names], index) =>
		names === undefined
			? [`import "${module}";`]
			: Arr.map(names, (name) => `import { ${name} as banned${index}${name} } from "${module}";`),
	);

const usesOf = (ban: Ban): ReadonlyArray<string> => [
	...Arr.flatMap(ban.globals ?? [], (name) => [`${name};`, `globalThis.${name};`]),
	...Arr.flatMap(ban.properties ?? [], ([object, property]) => [
		`${object}.${property};`,
		`const { ${property}: _ } = ${object};`,
	]),
	...Arr.map(ban.methods ?? [], (method) => `Effect.${method};`),
];

const blocks = (statements: ReadonlyArray<string>): string =>
	Arr.join(
		Arr.map(statements, (statement) => `{\n\t${statement}\n}\n`),
		"",
	);

const spellingsOf = (ban: Ban): ReadonlyArray<string> => [
	...importsOf(ban),
	...Arr.map(ban.patterns ?? [], (pattern) => `import "${Str.replaceAll("*", "x")(pattern)}";`),
	...usesOf(ban),
];

const textOf = (ban: Ban): string =>
	`${Arr.join(importsOf(ban), "\n")}\n${Arr.join(
		Arr.map(ban.patterns ?? [], (pattern) => `import "${Str.replaceAll("*", "x")(pattern)}";\n`),
		"",
	)}${blocks(usesOf(ban))}`;

const banOf = (id: string): Ban =>
	Option.getOrThrowWith(
		Arr.findFirst(bans, (ban) => ban.id === id),
		() => new Error(`devtools/gates/bans.ts holds no ban with the id ${id}`),
	);

const zoneCases = Arr.flatMap(bans, (ban) =>
	Arr.map(zones, (zone) => ({
		count: ban.holds.includes(zone) ? spellingsOf(ban).length : 0,
		finding: ban.message,
		name: `the ${ban.id} ban ${ban.holds.includes(zone) ? "rejects" : "passes"} each spelling in ${zone}`,
		path: pathIn[zone](ban.id),
		text: textOf(ban),
	})),
);

const owned = Arr.filter(bans, (ban) => ban.owner !== undefined);

const alternativesOf = (glob: string): ReadonlyArray<string> => {
	const list = /\{(?<list>[^}]*)\}/u.exec(glob)?.groups?.["list"];

	return list === undefined
		? [glob]
		: Arr.map(Str.split(list, ","), (alternative) => Str.replace(`{${list}}`, alternative)(glob));
};

const ownerCases = Arr.flatMap(owned, (ban) => {
	const owner = ban.owner ?? "";

	const text = Arr.join(
		Arr.map(
			Arr.filter(owned, (sibling) => sibling.owner === owner),
			textOf,
		),
		"",
	);

	return Arr.map(alternativesOf(owner), (alternative) => ({
		count: 0,
		finding: ban.message,
		name: `${alternative} may use what the ${ban.id} ban names`,
		path: sampleOf(alternative),
		text,
	}));
});

const stillBanned = (path: string, id: string): Case => ({
	count: spellingsOf(banOf(id)).length,
	finding: banOf(id).message,
	name: `${path} still gets the ${id} ban another owner holds`,
	path,
	text: textOf(banOf(id)),
});

const envReads = [
	"import.meta.env;",
	"import.meta?.env;",
	'import.meta["env"];',
	"({ env } = import.meta);",
	"({ env: renamed } = import.meta);",
	...Arr.flatMap(["const", "let"], (keyword) =>
		Arr.map(
			["{ env }", "{ env: renamed }", "{ env, url }", "{ url, env: renamed }"],
			(pattern) => `${keyword} ${pattern} = import.meta;`,
		),
	),
];

const chainReads = [
	"globalThis.process.env;",
	"globalThis.Bun.env;",
	"const { env } = globalThis.process;",
	"const { env: renamed } = globalThis.Bun;",
	"({ env } = globalThis.process);",
];

const otherFields =
	'const deployment = { env: "prod" };\n\nexport const target = deployment.env;\n\nconst { url } = import.meta;\n\n({ url } = import.meta);\n';

const envRules = ["no-import-meta-env", "no-globalthis-chain"];

const envCases: ReadonlyArray<Case> = [
	{
		count: envReads.length,
		finding: "no-import-meta-env",
		name: `no-import-meta-env rejects ${Arr.join(envReads, " ")}`,
		path: "src/features/gate-fixture/meta-env.ts",
		text: blocks(envReads),
	},
	{
		count: chainReads.length,
		finding: "no-globalthis-chain",
		name: `no-globalthis-chain rejects ${Arr.join(chainReads, " ")}`,
		path: "src/features/gate-fixture/chain-env.ts",
		text: blocks(chainReads),
	},
	...Arr.map(
		[
			["no-import-meta-env", envReads],
			["no-globalthis-chain", chainReads],
		] as const,
		([rule, reads]) => ({
			count: reads.length,
			finding: rule,
			name: `${rule} rejects agent/bin/${rule}.ts, a file outside agent/bin/cmd/`,
			path: `agent/bin/${rule}.ts`,
			text: blocks([...envReads, ...chainReads]),
		}),
	),
	...Arr.flatMap(envRules, (rule) => [
		{
			count: 0,
			finding: rule,
			name: `${rule} passes an env field on another object and other import.meta fields`,
			path: `src/features/gate-fixture/${rule}-other-fields.ts`,
			text: otherFields,
		},
		...Arr.map(
			[`agent/bin/cmd/${rule}.ts`, pathIn["runtime tests"](rule), pathIn["devtools code"](rule)],
			(path) => ({
				count: 0,
				finding: rule,
				name: `${rule} passes ${path}`,
				path,
				text: blocks([...envReads, ...chainReads]),
			}),
		),
	]),
];

const cases: ReadonlyArray<Case> = [
	...zoneCases,
	...ownerCases,
	...envCases,
	stillBanned("src/client/pi/host/fetch.ts", "fetch"),
	stillBanned("src/client/web/runners.ts", "runners"),
	stillBanned("src/client/web/pi.ts", "pi"),
	stillBanned("src/client/providers/agy.ts", "agy"),
	stillBanned("agent/bin/cmd/store.ts", "store"),
	...Arr.map(["agent/extensions/entry/index.ts", "agent/bin/cmd/entry.ts"], (path) => ({
		count: 0,
		finding: "node(no-process-env)",
		name: `the entry file ${path} may read process.env`,
		path,
		text: "export const home = process.env;\n",
	})),
	{
		count: 1,
		finding: "node(no-process-env)",
		name: "agent/bin/entry.ts, a file outside agent/bin/cmd/, may not read process.env",
		path: "agent/bin/entry.ts",
		text: "export const home = process.env;\n",
	},
	{
		count: 1,
		finding: banOf("sleep").message,
		name: "merge-gate.live.scenario.ts may wait with Effect.sleep and still not with Bun.sleep",
		path: "src/features/publish/pr/merge-gate.live.scenario.ts",
		text: blocks(["Effect.sleep;", "Bun.sleep;"]),
	},
];

const Finding = Schema.Struct({
	code: Schema.optional(Schema.String),
	filename: Schema.String,
	help: Schema.optional(Schema.String),
	message: Schema.String,
});

type Finding = typeof Finding.Type;

const Linted = Schema.Struct({ diagnostics: Schema.Array(Finding) });

const Scanned = Schema.Array(Schema.Struct({ file: Schema.String, message: Schema.String, ruleId: Schema.String }));

const decodeLinted = Schema.decodeUnknownEffect(Schema.fromJsonString(Linted));

const decodeScanned = Schema.decodeUnknownEffect(Schema.fromJsonString(Scanned));

const write = (path: string, text: string): Effect.Effect<number> =>
	Effect.promise(() => Bun.write(`${scratch}/${path}`, text));

const astGrep = [
	`${bin}/ast-grep`,
	"scan",
	"--config",
	`${repo}/sgconfig.yml`,
	"--filter",
	`^(${Arr.join(envRules, "|")})$`,
	"--json=compact",
	"src",
	"devtools",
	"agent",
];

const lint = Effect.gen(function* () {
	yield* workspaceOf(scratch);
	yield* Effect.forEach(cases, ({ path, text }) => write(path, text));

	const oxlint = [`${bin}/oxlint`, "--format", "json", "src", "devtools", "agent"];
	const linted = yield* run({ cwd: scratch, command: oxlint });
	const scanned = yield* run({ cwd: scratch, command: astGrep });
	const { diagnostics } = yield* Effect.orDie(decodeLinted(linted.stdout));
	const matches = yield* Effect.orDie(decodeScanned(scanned.stdout));

	return {
		codes: [linted.code, scanned.code],
		findings: [
			...diagnostics,
			...Arr.map(matches, ({ file, message, ruleId }): Finding => ({ code: ruleId, filename: file, message })),
		],
	};
});

const { codes, findings } = await Effect.runPromise(lint);

test("oxlint and ast-grep fail on the ban fixtures", () => {
	expect(codes).toEqual([1, 1]);
});

test.each(cases)("$name", ({ path, finding, count }) => {
	const found = Arr.filter(
		findings,
		(diagnostic) =>
			diagnostic.filename === path &&
			Str.includes(finding)(`${diagnostic.code ?? ""} ${diagnostic.message} ${diagnostic.help ?? ""}`),
	);

	expect(found).toHaveLength(count);
});
