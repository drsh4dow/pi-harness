import { matchesGlob } from "node:path";

import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "oxlint";
import type { DummyRule, DummyRuleMap, OxlintOverride } from "oxlint";

import { bans, sampleOf } from "./devtools/gates/bans.ts";
import type { Ban, Zone } from "./devtools/gates/bans.ts";
import effect from "./oxlint-effect.json" with { type: "json" };

type Reasons = Readonly<Record<string, string>>;

type Narrowing = { readonly setting: DummyRule; readonly reason: string };

type JsPlugin = {
	readonly name: string;
	readonly rules: readonly string[];
	readonly specifier: string;
};

type Exemption = {
	readonly files: readonly string[];
	readonly offs?: readonly string[];
	readonly settings?: DummyRuleMap;
	readonly allowedProperties?: readonly string[];
	readonly reason: string;
};

const testFiles = ["**/*.{test,fixture,scenario}.ts"];

const ignorePaths = [
	".agent/**",
	".agents/**",
	".claude/**",
	".codex/**",
	".continue/**",
	".cursor/**",
	".gemini/**",
	".opencode/**",
	".pi/**",
	".roo/**",
	".windsurf/**",
	"devtools/oxlint/anti-slop/**",
	"devtools/gates/fixtures/**",
];

const usesEffect = true;

const approvedOffs: Reasons = {
	"eslint/sort-keys":
		"design.md Item 4: pi tools, Effect structs and JSON payloads order keys by meaning, and sorting them changes stored bytes",
	"typescript/prefer-readonly-parameter-types":
		"design.md Item 4: pi's ExtensionAPI and Effect callback parameter types are not deeply readonly",
	"typescript/explicit-function-return-type":
		"design.md Item 4: the compiler infers these return types, including Effect.fn generators",
	"eslint/no-magic-numbers": "design.md Item 4: Effect APIs take inline literals, such as Schedule.recurs(3)",
	"unicorn/no-array-callback-reference":
		"design.md Item 4: it misreads data-first Arr.map(xs, fn) and Effect.forEach(xs, fn) as native array methods",
	"unicorn/no-array-method-this-argument":
		"design.md Item 4: it misreads data-first Arr.map(xs, fn) as Array#map(callback, thisArg)",
	"eslint/func-names": "design.md Item 4: Effect.gen(function* () {}) is anonymous by convention",
	"import/group-exports": "design.md Item 4: Effect code exports each value by name, inline",
	"import/exports-last": "design.md Item 4: Effect code exports each value by name, inline",
	"oxc/no-rest-spread-properties":
		"design.md Item 4: updates and Effect options spread objects, and structuredClone throws on services and functions",
	"eslint/no-ternary": "design.md Item 4: Effect and pi code uses plain ternaries",
	"import/consistent-type-specifier-style":
		"design.md Item 4: a mixed import keeps its inline type, as in import { a, type B }",
	"effecttsgo/api-stability-leak":
		"design.md Item 4: exported code exposes the unstable Effect v4 services that allowedUnstableApis in tsconfig.json lists",
	"typescript/explicit-module-boundary-types": "design.md Item 4: the compiler infers module export types",
	"eslint/no-undefined": "design.md Item 4: pi's APIs and exactOptionalPropertyTypes take undefined explicitly",
	"effecttsgo/missing-concurrency-option":
		"design.md Item 4: it restates Effect's default, since Effect.forEach and Effect.all run one effect at a time unless told otherwise",
	"unicorn/no-array-for-each": "design.md Item 4: it misreads Effect.forEach as Array.prototype.forEach",
	"import/max-dependencies": "design.md Item 4: Effect's namespace imports give each module its own import line",
	"oxc/no-optional-chaining": "design.md Item 4: a?.b reads plainer than an Option pipeline for pi's optional fields",
	"unicorn/throw-new-error":
		"design.md Item 4: it misreads Schema.TaggedError<X>()(...) as an error thrown without new",
	"promise/prefer-await-to-callbacks": "design.md Item 4: it misreads Effect combinator callbacks",
	"eslint/no-underscore-dangle": "design.md Item 4: _tag is Effect's discriminant",
	"eslint/max-classes-per-file":
		"design.md Item 4: Effect declares tagged errors and services as classes, several per module",
};

const approvedNarrowings: Readonly<Record<string, Narrowing>> = {
	"eslint/one-var": {
		reason:
			'design.md Item 4: "never", since "always" merges every const of a scope into one statement, so a guard between two values reorders work',
		setting: ["error", "never"],
	},
	"eslint/new-cap": {
		reason: "design.md Item 4: Effect constructors are capitalized calls, such as Schema.Struct(...)",
		setting: ["error", { capIsNew: false }],
	},
	"eslint/no-use-before-define": {
		reason:
			"design.md Item 4: a reference inside a function body may name a later declaration, so mutual recursion passes",
		setting: ["error", { functions: false, variables: false }],
	},
};

const approvedExemptions: readonly Exemption[] = [
	{
		files: [
			"agent/extensions/*/index.ts",
			"devtools/driver/sessions/probe.ts",
			"devtools/prompts/capture.ts",
			"devtools/oxlint/fixtures/effect-pi-idioms.ts",
		],
		offs: ["import/no-default-export"],
		reason: "design.md Item 4: pi and oxlint load these files' default export by path, until 2027-03-08",
	},
	{
		files: ["devtools/prompts/index.ts", "**/*.scenario.ts"],
		offs: ["node/no-process-env"],
		reason:
			"design.md Item 4: the prompt capture and the scenarios read the environment they start pi with, until 2027-03-08",
	},
	{
		files: ["src/client/web/guard.ts"],
		settings: { "import/no-nodejs-modules": ["error", { allow: ["node:dns", "node:net"] }] },
		reason:
			"design.md Item 4: the URL guard pins the address it checked by replacing node:http's DNS lookup, which only node:dns and node:net offer, until 2027-03-08",
	},
	{
		files: [
			"src/features/owned-work/session/tools.ts",
			"src/features/skill-menu/index.ts",
			"devtools/oxlint/fixtures/effect-pi-idioms.ts",
		],
		settings: { "eslint/max-params": ["error", { max: 5 }] },
		reason: "design.md Item 4: pi's tool and completion handlers take five arguments, until 2027-03-08",
	},
	{
		files: ["src/features/publish/pr/merge-gate.live.scenario.ts"],
		allowedProperties: ["Effect.sleep"],
		reason:
			"design.md Item 4: the scenario keeps its fixed 20 s wait before the first pr-wait reading, until 2027-03-08",
	},
];

export const collisions: Reasons = {
	"import/no-named-export": "collides with import/no-default-export: a module that exports fails one of the two",
	"import/prefer-default-export": "collides with import/no-default-export on a module with one export",
	"node/no-top-level-await": "collides with unicorn/prefer-top-level-await: an awaited entry fails one of the two",
	"typescript/promise-function-async":
		"collides with effecttsgo/async-function and oxc/no-async-await: a function that returns a promise fails it without async and the others with it",
	"import/no-namespace":
		"collides with effecttsgo/prefer-namespace-import under namespaceImportPackages in tsconfig.json, which requires import * as",
};

export const narrowedCollisions: Readonly<Record<string, Narrowing>> = {
	"eslint/no-duplicate-imports": {
		reason:
			"collides with import/consistent-type-specifier-style prefer-top-level on a module imported for a type and a value; allowSeparateTypeImports ends it",
		setting: ["error", { allowSeparateTypeImports: true }],
	},
	"eslint/sort-imports": {
		reason:
			"its declaration order collides with oxfmt's sortImports; ignoreDeclarationSort ends it and keeps member sorting",
		setting: ["error", { ignoreDeclarationSort: true }],
	},
};

const standingChoices: Reasons = {
	"eslint/max-lines": "a standing choice: devtools/file-size.sh caps a file at 5000 tokens",
	"eslint/max-lines-per-function":
		"a standing choice: the file cap, eslint/complexity and eslint/max-depth bound a function",
	"eslint/max-statements": "a standing choice: the file cap, eslint/complexity and eslint/max-depth bound a function",
};

const presetLooseningsUndone: readonly string[] = [
	"eslint/constructor-super",
	"eslint/no-unused-vars",
	"eslint/no-warning-comments",
	"eslint/prefer-arrow-callback",
	"typescript/await-thenable",
	"typescript/no-explicit-any",
	"typescript/no-non-null-assertion",
	"typescript/no-unsafe-argument",
	"typescript/no-unsafe-assignment",
	"typescript/no-unsafe-member-access",
	"typescript/only-throw-error",
	"typescript/return-await",
	"typescript/switch-exhaustiveness-check",
	"typescript/unbound-method",
];

const typeScriptFiles = ["**/*.ts"];

const antiSlop: readonly JsPlugin[] = [
	{
		name: "anti-slop",
		rules: [
			"no-runtime-typeof",
			"no-shape-in-symbol-names",
			"no-unknown-parameters",
			"require-readable-spacing",
			"require-safety-comment-for-type-assertion",
		],
		specifier: import.meta.resolve("./devtools/oxlint/anti-slop/index.ts"),
	},
	...(usesEffect
		? [
				{
					name: "anti-slop-effect",
					rules: [
						"no-manual-effect-error-tag",
						"no-manual-tag-comparison",
						"no-manual-tagged-construction",
						"no-service-constructor-imports",
					],
					specifier: import.meta.resolve("./devtools/oxlint/anti-slop/effect/index.ts"),
				},
			]
		: []),
];

const off = (rules: readonly string[]): DummyRuleMap => Object.fromEntries(rules.map((rule) => [rule, "off"]));

const set = (narrowings: Readonly<Record<string, Narrowing>>): DummyRuleMap =>
	Object.fromEntries(Object.entries(narrowings).map(([rule, { setting }]) => [rule, setting]));

const restrictions = (kept: readonly Ban[], allowedProperties: readonly string[]): DummyRuleMap => {
	const globals = kept.flatMap((ban) => (ban.globals ?? []).map((name) => ({ message: ban.message, name })));
	const properties = kept
		.flatMap((ban) => [
			...(ban.globals ?? []).map((property) => ({ message: ban.message, object: "globalThis", property })),
			...(ban.properties ?? []).map(([object, property]) => ({ message: ban.message, object, property })),
			...(ban.methods ?? []).map((property) => ({ message: ban.message, property })),
		])
		.filter(
			(restricted) =>
				!("object" in restricted && allowedProperties.includes(`${restricted.object}.${restricted.property}`)),
		);
	const paths = kept.flatMap((ban) =>
		(ban.imports ?? []).map(([name, importNames]) =>
			importNames ? { importNames: [...importNames], message: ban.message, name } : { message: ban.message, name },
		),
	);
	const patterns = kept.flatMap((ban) =>
		(ban.patterns ?? []).map((group) => ({ group: [group], message: ban.message })),
	);

	return {
		"eslint/no-restricted-globals": globals.length > 0 ? ["error", ...globals] : "off",
		"eslint/no-restricted-imports": paths.length + patterns.length > 0 ? ["error", { paths, patterns }] : "off",
		"eslint/no-restricted-properties": properties.length > 0 ? ["error", ...properties] : "off",
	};
};

const isTest = (path: string): boolean => testFiles.some((glob) => matchesGlob(path, glob));

const zoneAt = (path: string): Zone =>
	`${matchesGlob(path, "devtools/**") ? "devtools" : "runtime"} ${isTest(path) ? "tests" : "code"}`;

const owns = (ban: Ban, path: string): boolean => ban.owner !== undefined && matchesGlob(path, ban.owner);

const banZone = (files: readonly string[], excludeFiles: readonly string[] = []): OxlintOverride => {
	const sample = sampleOf(files[0] ?? "");

	return {
		excludeFiles: [...excludeFiles],
		files: [...files],
		rules: {
			...restrictions(
				bans.filter((ban) => ban.holds.includes(zoneAt(sample)) && !owns(ban, sample)),
				[],
			),
			...off(bans.filter((ban) => owns(ban, sample)).flatMap((ban) => ban.offs ?? [])),
		},
	};
};

const testsIn = (owner: string): readonly string[] =>
	owner.endsWith("/**") ? testFiles.map((glob) => `${owner.slice(0, -"**".length)}${glob}`) : [owner];

const ownerZones = (owner: string): readonly OxlintOverride[] => [
	...(isTest(sampleOf(owner)) ? [] : [banZone([owner], testFiles)]),
	...(isTest(sampleOf(testsIn(owner)[0] ?? "")) ? [banZone(testsIn(owner))] : []),
];

const owners = [...new Set(bans.flatMap((ban) => (ban.owner === undefined ? [] : [ban.owner])))].toSorted(
	(broad, narrow) => sampleOf(broad).split("/").length - sampleOf(narrow).split("/").length,
);

const exempt = (exemption: Exemption): OxlintOverride => {
	const sample = sampleOf(exemption.files[0] ?? "");
	const allowed = exemption.allowedProperties ?? [];

	return {
		files: [...exemption.files],
		rules: {
			...(allowed.length > 0
				? restrictions(
						bans.filter((ban) => ban.holds.includes(zoneAt(sample)) && !owns(ban, sample)),
						allowed,
					)
				: {}),
			...off(exemption.offs ?? []),
			...exemption.settings,
		},
	};
};

const banOverrides: readonly OxlintOverride[] = [
	banZone(["src/**", "agent/extensions/**", "agent/bin/**"], testFiles),
	banZone(testFiles),
	banZone(["devtools/**"], testFiles),
	banZone(testFiles.map((glob) => `devtools/${glob}`)),
	...owners.flatMap(ownerZones),
];

export default defineConfig({
	categories: {
		correctness: "error",
		pedantic: "error",
		perf: "error",
		restriction: "error",
		style: "error",
		suspicious: "error",
	},
	env: cloudflare.env,
	extends: [{ ...cloudflare, plugins: (cloudflare.plugins ?? []).filter((plugin) => plugin !== "vitest") }, effect],
	ignorePatterns: [...cloudflare.ignorePatterns, "oxlint.config.ts", ...ignorePaths],
	jsPlugins: antiSlop.map(({ name, specifier }) => ({ name, specifier })),
	options: { denyWarnings: true, reportUnusedDisableDirectives: "error", typeAware: true, typeCheck: true },
	overrides: [
		{
			files: typeScriptFiles,
			rules: Object.fromEntries(presetLooseningsUndone.map((rule) => [rule, "error"])),
		},
		{ files: ["**/*.test.ts"], plugins: ["jest"] },
		...banOverrides,
		...approvedExemptions.map(exempt),
	],
	plugins: ["eslint", "typescript", "unicorn", "oxc", "import", "promise", "node", "react", "jsx-a11y"],
	rules: {
		...off(Object.keys(standingChoices)),
		...off(Object.keys(collisions)),
		...set(narrowedCollisions),
		...off(Object.keys(approvedOffs)),
		...set(approvedNarrowings),
		...Object.fromEntries(antiSlop.flatMap(({ name, rules }) => rules.map((rule) => [`${name}/${rule}`, "error"]))),
	},
});
