interface Ban {
	readonly owner: string;
	readonly use: string;
	readonly globals?: ReadonlyArray<string>;
	readonly properties?: ReadonlyArray<readonly [object: string, property: string]>;
	readonly imports?: ReadonlyArray<readonly [module: string, names?: ReadonlyArray<string>]>;
	readonly offs?: ReadonlyArray<string>;
}

const bans: ReadonlyArray<Ban> = [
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
		imports: [
			["node:fs"],
			["node:fs/promises"],
			["fs"],
			["fs/promises"],
			["bun", ["file", "write"]],
		],
		owner: "src/client/<fill-store-owner>/**",
		properties: [
			["Bun", "file"],
			["Bun", "write"],
		],
		use: "<fill-store-functions> from src/client/<fill-store-owner>/index.ts",
	},
	{
		imports: [["bun", ["serve"]]],
		owner: "src/client/<fill-server-owner>/**",
		properties: [["Bun", "serve"]],
		use: "<fill-server-function> from src/client/<fill-server-owner>/index.ts",
	},
];

export { bans };

export type { Ban };
