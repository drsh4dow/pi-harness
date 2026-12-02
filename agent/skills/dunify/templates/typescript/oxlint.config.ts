import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "oxlint";
import type { DummyRule, DummyRuleMap, OxlintOverride } from "oxlint";

import { bans } from "./tools/bans.ts";
import type { Ban } from "./tools/bans.ts";

type Reasons = Readonly<Record<string, string>>;

type Narrowing = { readonly setting: DummyRule; readonly reason: string };

type JsPlugin = {
	readonly name: string;
	readonly rules: readonly string[];
	readonly specifier: string;
};

type Exemption = {
	readonly files: readonly string[];
	readonly bans: readonly string[];
	readonly offs: readonly string[];
	readonly reason: string;
};

const sourceFiles = ["src/**"];

const ignorePaths = ["tools/fixtures/**"];

const usesEffect = false;

const approvedOffs: Reasons = {
	"import/no-nodejs-modules":
		"the user approved at step 2 on 2026-12-02: Bun runs node: modules natively, and the file-system ban owned by src/client/links-store/ holds the one-writer rule",
};

const approvedNarrowings: Readonly<Record<string, Narrowing>> = {
	"eslint/one-var": {
		reason:
			'the user approved "never" at step 2 on 2026-12-02: "always" merges every const of a scope into one statement, so a guard between two values reorders work',
		setting: ["error", "never"],
	},
};

const approvedExemptions: readonly Exemption[] = [
	{
		bans: ["src/client/link-check/**", "src/client/config/**", "src/client/links-store/**"],
		files: ["src/links-api.test.ts"],
		offs: ["node/no-process-env"],
		reason:
			"the user approved at step 2 on 2026-12-02: the end-to-end test sets LINKS_FILE, drives the server over real HTTP and removes its links folder, until 2027-03-01",
	},
];

export const collisions: Reasons = {
	"import/no-named-export":
		"collides with import/no-default-export: a module that exports fails one of the two",
	"import/prefer-default-export":
		"collides with import/no-default-export on a module with one export",
	"node/no-top-level-await":
		"collides with unicorn/prefer-top-level-await: an awaited entry fails one of the two",
	"oxc/no-async-await":
		"collides with typescript/promise-function-async and promise/prefer-await-to-then",
};

export const narrowedCollisions: Readonly<Record<string, Narrowing>> = {
	"eslint/no-duplicate-imports": {
		reason:
			"collides with import/consistent-type-specifier-style prefer-top-level on a module imported for a type and a value; allowSeparateTypeImports ends it",
		setting: ["error", { allowSeparateTypeImports: true }],
	},
};

const standingChoices: Reasons = {
	"eslint/max-lines-per-function": "the user's standing choice",
	"eslint/max-statements": "the user's standing choice",
};

const presetLooseningsUndone: readonly string[] = [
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

const testFiles = ["**/*.test.ts"];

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
		specifier: "./tools/oxlint/anti-slop/index.ts",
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
					specifier: "./tools/oxlint/anti-slop/effect/index.ts",
				},
			]
		: []),
];

const off = (reasons: Reasons): DummyRuleMap =>
	Object.fromEntries(Object.keys(reasons).map((rule) => [rule, "off"]));

const set = (narrowings: Readonly<Record<string, Narrowing>>): DummyRuleMap =>
	Object.fromEntries(Object.entries(narrowings).map(([rule, { setting }]) => [rule, setting]));

const message = (ban: Ban): string => `Call ${ban.use}.`;

const restrictedProperties = (
	ban: Ban,
): Array<{ readonly message: string; readonly object?: string; readonly property: string }> => {
	const onEveryObject = ban.importMeta ?? [];

	return [
		...onEveryObject.map((property) => ({ message: message(ban), property })),
		...(ban.properties ?? [])
			.filter(([, property]) => !onEveryObject.includes(property))
			.map(([object, property]) => ({ message: message(ban), object, property })),
	];
};

const restrictions = (kept: readonly Ban[]): DummyRuleMap => {
	const globals = kept.flatMap((ban) =>
		(ban.globals ?? []).map((name) => ({ message: message(ban), name })),
	);
	const properties = kept.flatMap((ban) => [
		...(ban.globals ?? []).map((property) => ({
			message: message(ban),
			object: "globalThis",
			property,
		})),
		...restrictedProperties(ban),
	]);
	const paths = kept.flatMap((ban) =>
		(ban.imports ?? []).map(([name, importNames]) =>
			importNames
				? { importNames: [...importNames], message: message(ban), name }
				: { message: message(ban), name },
		),
	);

	return {
		"eslint/no-restricted-globals": globals.length > 0 ? ["error", ...globals] : "off",
		"eslint/no-restricted-imports": paths.length > 0 ? ["error", { paths }] : "off",
		"eslint/no-restricted-properties": properties.length > 0 ? ["error", ...properties] : "off",
	};
};

const exempt = (exemption: Exemption): OxlintOverride => ({
	files: [...exemption.files],
	rules: {
		...restrictions(bans.filter((ban) => !exemption.bans.includes(ban.owner))),
		...Object.fromEntries(exemption.offs.map((rule) => [rule, "off"])),
	},
});

const banOverrides: readonly OxlintOverride[] = [
	{ files: sourceFiles, rules: restrictions(bans) },
	...bans.map((ban) =>
		exempt({
			bans: [ban.owner],
			files: [ban.owner],
			offs: ban.offs ?? [],
			reason: `${ban.owner} owns the API its ban names`,
		}),
	),
	...approvedExemptions.map(exempt),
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
	extends: [
		{ ...cloudflare, plugins: (cloudflare.plugins ?? []).filter((plugin) => plugin !== "vitest") },
	],
	ignorePatterns: [
		...cloudflare.ignorePatterns,
		"oxlint.config.ts",
		"tools/oxlint/anti-slop/**",
		...ignorePaths,
	],
	jsPlugins: antiSlop.map(({ name, specifier }) => ({ name, specifier })),
	options: { reportUnusedDisableDirectives: "error", typeAware: true, typeCheck: true },
	overrides: [
		{
			files: typeScriptFiles,
			rules: Object.fromEntries(presetLooseningsUndone.map((rule) => [rule, "error"])),
		},
		{ files: testFiles, plugins: ["jest"] },
		...banOverrides,
	],
	plugins: [
		"eslint",
		"typescript",
		"unicorn",
		"oxc",
		"import",
		"promise",
		"node",
		"react",
		"jsx-a11y",
	],
	rules: {
		"eslint/max-lines": ["error", { max: 600 }],
		...off(standingChoices),
		...off(collisions),
		...set(narrowedCollisions),
		...off(approvedOffs),
		...set(approvedNarrowings),
		...Object.fromEntries(
			antiSlop.flatMap(({ name, rules }) => rules.map((rule) => [`${name}/${rule}`, "error"])),
		),
	},
});
