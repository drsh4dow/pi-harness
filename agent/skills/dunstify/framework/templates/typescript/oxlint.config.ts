import cloudflare from "@cloudflare/oxlint-config";
import { existsSync } from "node:fs";
import { join, matchesGlob } from "node:path";
import { isPrivateIdentifier, isPropertyDeclaration } from "typescript/unstable/ast/is";
import { API, ModifierFlags, SignatureKind } from "typescript/unstable/sync";
import type { Checker, Type } from "typescript/unstable/sync";
import { defineConfig } from "oxlint";
import type { DummyRule, DummyRuleMap, OxlintOverride } from "oxlint";

import { bans, store, storeEdge } from "./tools/bans.ts";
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
const approveSchemaStruct = false;

const approvedOffs: Reasons = {
	"import/no-nodejs-modules":
		"Bun runs node: modules natively, and the file-system ban in tools/bans.ts holds the one-writer rule",
};

const approvedNarrowings: Readonly<Record<string, Narrowing>> = {
	...(usesEffect && approveSchemaStruct
		? {
				"eslint/new-cap": {
					reason: "Effect's Schema.Struct builds a schema without new",
					setting: ["error", { capIsNewExceptions: ["Schema.Struct"] }],
				},
			}
		: {}),
	"eslint/one-var": {
		reason:
			'"never", since "always" merges every const of a scope into one statement, so a guard between two values reorders work',
		setting: ["error", "never"],
	},
};

const approvedExemptions: readonly Exemption[] = [];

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
	"eslint/max-lines": "a standing choice: tools/file-size.sh caps a file at 5000 tokens",
	"eslint/max-lines-per-function":
		"a standing choice: the file cap, eslint/complexity and eslint/max-depth bound a function",
	"eslint/max-statements":
		"a standing choice: the file cap, eslint/complexity and eslint/max-depth bound a function",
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
		...(ban.properties ?? []).map(([object, property]) => ({
			message: message(ban),
			object,
			property,
		})),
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

const ownsAny = (ban: Ban, files: readonly string[]): boolean =>
	files.some((file) => matchesGlob(file, ban.owner));

const exempt = (exemption: Exemption): OxlintOverride => ({
	files: [...exemption.files],
	rules: {
		...restrictions(
			bans.filter((ban) => !exemption.bans.includes(ban.owner) && !ownsAny(ban, exemption.files)),
		),
		...Object.fromEntries(exemption.offs.map((rule) => [rule, "off"])),
	},
});

const isHandle = (type: Type): boolean => {
	const symbol = type.getSymbol();
	const origin = symbol?.getParent()?.name ?? symbol?.name;

	if (origin === '"bun"') {
		return ["BunFile", "FileSink", "SQL", "file", "sql", "write"].includes(symbol?.name ?? "");
	}

	return store.imports.some(([source]) => source !== "bun" && origin === JSON.stringify(source));
};

const exposesHandle = (checker: Checker, root: Type): boolean => {
	const seen = new Set<number>();

	const visit = (type: Type | undefined): boolean => {
		if (!type || seen.has(type.id)) {
			return false;
		}

		seen.add(type.id);

		if (isHandle(type)) {
			return true;
		}

		if (type.isUnionType() || type.isIntersectionType()) {
			return type.getTypes().some(visit);
		}

		if (type.isTypeReference() && checker.getTypeArguments(type).some(visit)) {
			return true;
		}

		if (
			checker
				.getSignaturesOfType(type, SignatureKind.Call)
				.some((signature) => visit(checker.getReturnTypeOfSignature(signature)))
		) {
			return true;
		}

		const local = type
			.getSymbol()
			?.declarations.some(({ path }) => path.startsWith(join(import.meta.dirname, "src") + "/"));

		if (!local) return false;

		return checker.getPropertiesOfType(type).some((field) => {
			const declaration = field.valueDeclaration?.resolve();
			if (declaration && isPropertyDeclaration(declaration)) {
				if (
					isPrivateIdentifier(declaration.name) ||
					declaration.modifierFlags & (ModifierFlags.Private | ModifierFlags.Protected)
				)
					return false;
			}

			return visit(checker.getTypeOfSymbol(field));
		});
	};

	return visit(root);
};

const escapedExports = (cwd: string, filename: string): Array<string> => {
	const api = new API({ cwd });

	try {
		const config = join(cwd, "tsconfig.json");
		const project = api.updateSnapshot({ openProjects: [config] }).getProject(config);
		const file = project?.program.getSourceFile(filename);
		const moduleSymbol = file && project?.checker.getSymbolAtLocation(file);

		if (!project || !moduleSymbol) {
			throw new Error(`Cannot inspect exports of ${filename} in ${config}`);
		}

		const { checker } = project;

		return checker
			.getExportsOfModule(moduleSymbol)
			.filter((member) => {
				const type = checker.getTypeOfSymbol(member);

				return type && exposesHandle(checker, type);
			})
			.map((member) => member.name);
	} finally {
		api.close();
	}
};

const edge = join(import.meta.dirname, storeEdge);
const leaked = existsSync(edge) ? escapedExports(import.meta.dirname, edge) : [];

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
	jsPlugins: [
		...antiSlop.map(({ name, specifier }) => ({ name, specifier })),
		{ name: "ownership", specifier: "./tools/bans.ts" },
	],
	options: { reportUnusedDisableDirectives: "error", typeAware: true, typeCheck: true },
	overrides: [
		{
			files: typeScriptFiles,
			rules: Object.fromEntries(presetLooseningsUndone.map((rule) => [rule, "error"])),
		},
		{ files: testFiles, plugins: ["jest"] },
		...banOverrides,
		{
			files: [storeEdge],
			rules: { "ownership/no-store-handle": leaked.length ? ["error", leaked.join(", ")] : "off" },
		},
		// Oxlint loads a JS plugin through its default export.
		{ files: ["tools/bans.ts"], rules: { "import/no-default-export": "off" } },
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
