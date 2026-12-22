import ledger from "./oxlint.config.ts";

export default {
	...ledger,
	overrides: [
		...ledger.overrides,
		{
			files: ["src/features/grid/grid.ts"],
			rules: { "eslint/new-cap": ["error", { capIsNewExceptions: ["Context.Service"] }] },
		},
		{
			files: ["src/features/grid/missing-point.ts"],
			rules: {
				"eslint/new-cap": ["error", { capIsNewExceptions: ["Schema.TaggedError"] }],
				// Schema.TaggedError returns the base class. Only instances take new.
				"unicorn/throw-new-error": "off",
			},
		},
	],
};
