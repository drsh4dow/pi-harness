import type { Context, Visitor } from "@oxlint/plugins";
import { definePlugin, defineRule } from "@oxlint/plugins";

interface Ban {
	readonly owner: string;
	readonly use: string;
	readonly globals?: ReadonlyArray<string>;
	readonly properties?: ReadonlyArray<readonly [object: string, property: string]>;
	readonly imports?: ReadonlyArray<readonly [module: string, names?: ReadonlyArray<string>]>;
	readonly offs?: ReadonlyArray<string>;
}

const store = {
	imports: [
		["bun:sqlite"],
		["node:sqlite"],
		["node:fs"],
		["node:fs/promises"],
		["fs"],
		["fs/promises"],
		["bun", ["file", "write", "SQL", "sql"]],
	],
	owner: "src/client/<fill-store-owner>/**",
	properties: [
		["Bun", "file"],
		["Bun", "write"],
		["Bun", "SQL"],
		["Bun", "sql"],
	],
	use: "<fill-store-functions> from src/client/<fill-store-owner>/index.ts",
} satisfies Ban;

const bans: ReadonlyArray<Ban> = [
	store,
	{
		globals: ["fetch"],
		owner: "src/client/<fill-fetch-owner>/**",
		use: "<fill-fetch-function> from src/client/<fill-fetch-owner>/index.ts",
	},
	{
		imports: [
			["bun", ["env"]],
			["node:process", ["env"]],
			["process", ["env"]],
		],
		offs: ["node/no-process-env"],
		owner: "src/client/<fill-config-owner>/**",
		properties: [
			["process", "env"],
			["Bun", "env"],
		],
		use: "<fill-config-function> from src/client/<fill-config-owner>/index.ts",
	},
	{
		imports: [["bun", ["serve"]]],
		owner: "src/client/<fill-server-owner>/**",
		properties: [["Bun", "serve"]],
		use: "<fill-server-function> from src/client/<fill-server-owner>/index.ts",
	},
];

const storeEdge = store.owner.replace("**", "index.ts");

const ownership = definePlugin({
	meta: { name: "ownership" },
	rules: {
		"no-store-handle": defineRule({
			create({
				options: [exports],
				report,
			}: {
				readonly options: ReadonlyArray<unknown>;
				readonly report: Context["report"];
			}): Visitor {
				return {
					Program(): void {
						report({
							loc: { column: 0, line: 1 },
							message: `Storage handle exposed by ${JSON.stringify(exports)}. Call ${store.use}.`,
						});
					},
				};
			},
			meta: { schema: [{ type: "string" }] },
		}),
	},
});

export { bans, ownership as default, store, storeEdge };

export type { Ban };
