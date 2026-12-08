import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "oxlint";

import effect from "./oxlint-effect.json" with { type: "json" };

export default defineConfig({
	extends: [cloudflare, effect],
	env: cloudflare.env,
	plugins: ["eslint", "typescript", "unicorn", "oxc", "import", "promise", "node"],
	categories: {
		correctness: "error",
		suspicious: "error",
		pedantic: "error",
		perf: "error",
		style: "error",
		restriction: "error",
	},
	options: {
		typeAware: true,
		typeCheck: false,
		denyWarnings: true,
		reportUnusedDisableDirectives: "error",
	},
	ignorePatterns: [
		...cloudflare.ignorePatterns,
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
	],
	jsPlugins: [
		{ name: "anti-slop", specifier: import.meta.resolve("./devtools/oxlint/anti-slop/index.ts") },
		{ name: "anti-slop-effect", specifier: import.meta.resolve("./devtools/oxlint/anti-slop/effect/index.ts") },
	],
	rules: {
		// anti-slop rules @cloudflare/oxlint-config does not cover; its quality/* rules carry the other twelve
		"anti-slop/no-runtime-typeof": "error",
		"anti-slop/no-shape-in-symbol-names": "error",
		"anti-slop/no-unknown-parameters": "error",
		"anti-slop/require-readable-spacing": "error",
		"anti-slop/require-safety-comment-for-type-assertion": "error",
		"anti-slop-effect/no-manual-effect-error-tag": "error",
		"anti-slop-effect/no-manual-tag-comparison": "error",
		"anti-slop-effect/no-manual-tagged-construction": "error",
		"anti-slop-effect/no-service-constructor-imports": "error",
		// oxlint's default options, which the preset loosens; loosening a rule needs the user's approval
		"eslint/no-unused-vars": "error",
		"eslint/no-warning-comments": "error",
		"eslint/prefer-arrow-callback": "error",
		"typescript/await-thenable": "error",
		"typescript/return-await": "error",
		// Bans: each names the one owner allowed to use the API, which the overrides below exempt
		"eslint/no-restricted-imports": [
			"error",
			{
				paths: [
					{
						name: "effect/FileSystem",
						message:
							"Read and write disk through the src/client/ folder that owns the file, such as #src/client/web-cache/index.ts. Add a client for a new store.",
					},
					{
						name: "node:fs",
						message:
							"Read and write disk through the src/client/ folder that owns the file, such as #src/client/web-cache/index.ts. Add a client for a new store.",
					},
					{
						name: "node:fs/promises",
						message:
							"Read and write disk through the src/client/ folder that owns the file, such as #src/client/web-cache/index.ts. Add a client for a new store.",
					},
					{
						name: "node:child_process",
						message:
							"Run outside commands through the src/client/ folder for that system, such as #src/client/github/index.ts. Add a client for a new one.",
					},
					{
						name: "@effect/platform-node/NodeHttpClient",
						message:
							"Call the src/client/ folder for that service, such as #src/client/web/index.ts. Add a client for a new one.",
					},
				],
				patterns: [
					{
						group: ["effect/http/*"],
						message:
							"Call the src/client/ folder for that service, such as #src/client/web/index.ts. Add a client for a new one.",
					},
					{
						group: ["effect/process/*"],
						message:
							"Run outside commands through the src/client/ folder for that system, such as #src/client/github/index.ts. Add a client for a new one.",
					},
				],
			},
		],
		"eslint/no-restricted-properties": [
			"error",
			{
				property: "runPromise",
				message:
					"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
			},
			{
				property: "runPromiseExit",
				message:
					"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
			},
			{
				property: "runPromiseWith",
				message:
					"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
			},
			{
				property: "runPromiseExitWith",
				message:
					"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
			},
			{
				property: "runFork",
				message:
					"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
			},
			{
				property: "runForkWith",
				message:
					"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
			},
			{
				property: "runSync",
				message:
					"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
			},
			{
				property: "runSyncExit",
				message:
					"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
			},
			{
				property: "runSyncWith",
				message:
					"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
			},
			{
				property: "runSyncExitWith",
				message:
					"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
			},
			{
				property: "runCallback",
				message:
					"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
			},
			{
				property: "runCallbackWith",
				message:
					"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
			},
			{
				object: "Bun",
				property: "env",
				message:
					"Read the environment in the entry file and pass it in, or read one variable with Effect's Config.",
			},
			{
				object: "Bun",
				property: "file",
				message:
					"Read and write disk through the src/client/ folder that owns the file, such as #src/client/web-cache/index.ts. Add a client for a new store.",
			},
			{
				object: "Bun",
				property: "write",
				message:
					"Read and write disk through the src/client/ folder that owns the file, such as #src/client/web-cache/index.ts. Add a client for a new store.",
			},
			{
				object: "Bun",
				property: "spawn",
				message:
					"Run outside commands through the src/client/ folder for that system, such as #src/client/github/index.ts. Add a client for a new one.",
			},
			{
				object: "Bun",
				property: "spawnSync",
				message:
					"Run outside commands through the src/client/ folder for that system, such as #src/client/github/index.ts. Add a client for a new one.",
			},
			{
				object: "Bun",
				property: "$",
				message:
					"Run outside commands through the src/client/ folder for that system, such as #src/client/github/index.ts. Add a client for a new one.",
			},
		],
		// Effect's own setting; pi writes `string[]`, Effect wins
		"typescript/array-type": ["error", { default: "generic", readonly: "generic" }],
		// the preset lets a default case stand in for a union member a switch leaves out
		"typescript/switch-exhaustiveness-check": ["error", { considerDefaultExhaustiveForUnions: false }],
		// an entry file runs its program with NodeRuntime.runMain, and a scenario file registers itself with scenario
		"vitest/require-hook": ["error", { allowedFunctionCalls: ["NodeRuntime.runMain", "scenario"] }],
		"eslint/max-lines": ["error", { max: 600 }],
		"eslint/max-lines-per-function": "off", // the user's standing choice
		"eslint/max-statements": "off", // the user's standing choice
		"eslint/max-params": "error",
		// With the user's approval (2026-11-25): Effect constructors are capitalized calls, e.g. Schema.Struct(...)
		"eslint/new-cap": ["error", { capIsNew: false }],
		"eslint/one-var": ["error", "never"],
		// Each rule turned off from here on names its collision, or the user approved it on 2026-11-17
		// Effect declares tagged errors and services as classes, several per module
		"eslint/max-classes-per-file": "off",
		// oxfmt sorts imports, as Biome does for pi
		"eslint/sort-imports": "off",
		// misreads Schema.TaggedError<...>()(...) as an error thrown without new
		"unicorn/throw-new-error": "off",
		// Effect and pi use plain ternaries
		"eslint/no-ternary": "off",
		// Effect APIs take inline literals, e.g. Schedule.recurs(3)
		"eslint/no-magic-numbers": "off",
		// Effect.gen(function* () {}) is anonymous by convention
		"eslint/func-names": "off",
		// misreads Effect combinator callbacks such as catchTag handlers
		"promise/prefer-await-to-callbacks": "off",
		// Effect and pi order keys by meaning, e.g. a pi tool's name, label, description
		"eslint/sort-keys": "off",
		// pi's ExtensionAPI and Effect callback parameter types are not deeply readonly
		"typescript/prefer-readonly-parameter-types": "off",
		// collides with effecttsgo/prefer-namespace-import under tsconfig's namespaceImportPackages, which requires `import * as`
		"import/no-namespace": "off",
		// Effect's namespace imports give each module its own import line, so a feature passes ten at once
		"import/max-dependencies": "off",
		// collide with import/no-default-export: a module with exports fails one side whichever form it takes
		"import/no-named-export": "off",
		"import/prefer-default-export": "off",
		// Effect code exports each value by name, inline
		"import/group-exports": "off",
		"import/exports-last": "off",
		// Off with the user's approval (2026-11-17)
		"import/consistent-type-specifier-style": "off",
		// `_tag` is Effect's discriminant
		"eslint/no-underscore-dangle": "off",
		// Effect pairs a schema value with its type, `const Turn` and `type Turn`
		"eslint/no-redeclare": "off",
		// misread Effect's Array module functions as native array methods
		"unicorn/no-array-callback-reference": "off",
		"unicorn/no-array-method-this-argument": "off",
		// Off with the user's approval (2026-11-25): it reported 188, 184 and 178 on three runs of one tree
		"effecttsgo/api-stability-leak": "off",
		// Off with the user's approval (2026-11-17): tsc infers these return types, including Effect.fn generators
		"typescript/explicit-function-return-type": "off",
		"typescript/explicit-module-boundary-types": "off",
		// Off with the user's approval (2026-11-17): pi's APIs and exactOptionalPropertyTypes take undefined explicitly
		"eslint/no-undefined": "off",
		// Off with the user's approval (2026-11-17): a?.b reads plainer than an Option pipeline for pi's optional fields
		"oxc/no-optional-chaining": "off",
		// Off with the user's approval (2026-11-17): misreads Effect.forEach as Array.prototype.forEach
		"unicorn/no-array-for-each": "off",
		// With the user's approval (2026-11-17): a reference inside a function body may name a later declaration, so mutual recursion passes
		"eslint/no-use-before-define": ["error", { functions: false, variables: false }],
		// collides with effecttsgo/async-function, oxc/no-async-await and eslint/require-await: a function that returns a promise fails it without async and the others with it
		"typescript/promise-function-async": "off",
		// collides with eslint/prefer-object-spread: an object spread fails it, and Object.assign fails the other
		"oxc/no-rest-spread-properties": "off",
		// collides with oxfmt, which lowercases a hex literal's digits
		"unicorn/number-literal-case": "off",
		// Off with the user's approval (2026-12-02): it states Effect's default, since Effect.forEach and Effect.all run one effect at a time unless told otherwise
		"effecttsgo/missing-concurrency-option": "off",
	},
	overrides: [
		{
			// the presets turn these off in TypeScript files, most on the theory that the compiler catches them
			files: ["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts"],
			rules: {
				// the pinned tsc accepts a derived constructor that calls super() on only some paths, and `new` then throws
				"eslint/constructor-super": "error",
				"eslint/no-class-assign": "off", // tsc reports this as TS2629
				"eslint/no-const-assign": "off", // tsc reports this as TS2588
				"eslint/no-dupe-keys": "off", // tsc reports this as TS1117
				"eslint/no-func-assign": "off", // tsc reports this as TS2630
				"eslint/no-import-assign": "off", // tsc reports this as TS2540
				"eslint/no-new-native-nonconstructor": "off", // tsc reports this as TS7009
				"eslint/no-obj-calls": "off", // tsc reports this as TS2349
				"eslint/no-setter-return": "off", // tsc reports this as TS2408
				"eslint/no-this-before-super": "off", // tsc reports this as TS17009
				"eslint/no-unreachable": "off", // tsc reports this as TS7027, since tsconfig.json sets allowUnreachableCode to false
				"eslint/no-unsafe-negation": "off", // tsc reports this as TS2322, and oxfmt's parentheses hide it from the rule
				"eslint/no-undef": "off", // tsc reports this as TS2304
				"eslint/getter-return": "off", // oxlint skips it in TypeScript files, and tsc reports this as TS2378
				"eslint/no-dupe-class-members": "off", // oxlint skips it in TypeScript files, and tsc reports this as TS2393
				"eslint/no-with": "off", // a module is strict, so the parser rejects it first, and tsc reports this as TS1101
				"eslint/no-throw-literal": "off", // typescript/only-throw-error, which the preset turns on, reports this
			},
		},
		{
			files: ["**/*.test.ts"],
			plugins: ["jest"],
		},
		{
			files: ["**/*.{test,spec,integration,e2e}.{ts,tsx,mts,cts}", "**/__tests__/**/*.{ts,tsx,mts,cts}"],
			// the preset lets tests skip these, and this repo's tests held them before it
			rules: {
				"typescript/no-explicit-any": "error",
				"typescript/no-non-null-assertion": "error",
				"typescript/no-unsafe-argument": "error",
				"typescript/no-unsafe-assignment": "error",
				"typescript/no-unsafe-member-access": "error",
				"typescript/only-throw-error": "error",
				"typescript/unbound-method": "error",
			},
		},
		{
			// src/client/ owns disk, HTTP and processes
			files: ["src/client/**"],
			rules: {
				"eslint/no-restricted-imports": "off",
				"eslint/no-restricted-properties": [
					"error",
					{
						object: "Bun",
						property: "env",
						message:
							"Read the environment in the entry file and pass it in, or read one variable with Effect's Config.",
					},
					{
						property: "runPromise",
						message:
							"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
					},
					{
						property: "runPromiseExit",
						message:
							"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
					},
					{
						property: "runPromiseWith",
						message:
							"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
					},
					{
						property: "runPromiseExitWith",
						message:
							"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
					},
					{
						property: "runFork",
						message:
							"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
					},
					{
						property: "runForkWith",
						message:
							"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
					},
					{
						property: "runSync",
						message:
							"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
					},
					{
						property: "runSyncExit",
						message:
							"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
					},
					{
						property: "runSyncWith",
						message:
							"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
					},
					{
						property: "runSyncExitWith",
						message:
							"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
					},
					{
						property: "runCallback",
						message:
							"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
					},
					{
						property: "runCallbackWith",
						message:
							"Return the Effect and hand it to run or fork from piHost in #src/client/pi/index.ts, the one place that runs Effects.",
					},
				],
			},
		},
		{
			// pi-host owns the Effect runners
			files: ["src/client/pi/host/**"],
			rules: {
				"eslint/no-restricted-imports": "off",
				"eslint/no-restricted-properties": [
					"error",
					{
						object: "Bun",
						property: "env",
						message:
							"Read the environment in the entry file and pass it in, or read one variable with Effect's Config.",
					},
				],
			},
		},
		{
			// entry files own process.env and hand what a feature needs to it; devtools/prompts and scenarios with the user's approval (2026-11-17)
			files: ["agent/extensions/*/index.ts", "agent/bin/*.ts", "devtools/prompts/index.ts", "**/*.scenario.ts"],
			rules: {
				"node/no-process-env": "off",
			},
		},
		{
			// devtools/ is outside the runtime the bans guard
			files: ["devtools/**"],
			rules: {
				"eslint/no-restricted-imports": "off",
				"eslint/no-restricted-properties": [
					"error",
					{
						object: "Bun",
						property: "env",
						message:
							"Read the environment in the entry file and pass it in, or read one variable with Effect's Config.",
					},
				],
			},
		},
		{
			// test code sets up files and processes itself, and waits on conditions
			files: ["**/*.test.ts", "**/*.fixture.ts", "**/*.scenario.ts"],
			rules: {
				"eslint/no-restricted-imports": "off",
				"eslint/no-restricted-properties": [
					"error",
					{
						object: "Effect",
						property: "sleep",
						message:
							"Wait on a condition, never a fixed time: call eventually from #src/primitives/eventually.ts.",
					},
					{
						object: "Bun",
						property: "sleep",
						message:
							"Wait on a condition, never a fixed time: call eventually from #src/primitives/eventually.ts.",
					},
				],
			},
		},
		{
			// With the user's approval (2026-11-25): pi and oxlint load these files' default export, so no other export form works
			files: [
				"agent/extensions/*/index.ts",
				"devtools/driver/sessions/probe.ts",
				"devtools/prompts/capture.ts",
				"devtools/oxlint/fixtures/effect-pi-idioms.ts",
			],
			rules: {
				"import/no-default-export": "off",
			},
		},
		{
			// With the user's approval (2026-11-25): the URL guard pins the address it checked by replacing node:http's DNS lookup, which only node:dns and node:net offer
			files: ["src/client/web/guard.ts"],
			rules: {
				"import/no-nodejs-modules": ["error", { allow: ["node:dns", "node:net"] }],
			},
		},
		{
			// pi's tool and completion handlers take five arguments, approved 2026-11-25
			files: [
				"src/features/owned-work/session/tools.ts",
				"src/features/skill-menu/index.ts",
				"devtools/oxlint/fixtures/effect-pi-idioms.ts",
			],
			rules: {
				"eslint/max-params": ["error", { max: 5 }],
			},
		},
		{
			// the user kept a fixed 20 s wait before the first pr-wait reading, made a ledger line 2026-11-25
			files: ["src/features/pr/merge-gate.scenario.ts"],
			rules: {
				"eslint/no-restricted-properties": [
					"error",
					{
						object: "Bun",
						property: "sleep",
						message:
							"Wait on a condition, never a fixed time: call eventually from #src/primitives/eventually.ts.",
					},
				],
			},
		},
	],
});
