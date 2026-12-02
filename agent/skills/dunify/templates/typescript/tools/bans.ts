interface Ban {
	readonly owner: string;
	readonly use: string;
	readonly globals?: ReadonlyArray<string>;
	readonly properties?: ReadonlyArray<readonly [object: string, property: string]>;
	readonly importMeta?: ReadonlyArray<string>;
	readonly imports?: ReadonlyArray<readonly [module: string, names?: ReadonlyArray<string>]>;
	readonly offs?: ReadonlyArray<string>;
}

const bans: ReadonlyArray<Ban> = [
	{
		globals: ["fetch"],
		owner: "src/client/link-check/**",
		use: "isReachable from src/client/link-check/index.ts",
	},
	{
		importMeta: ["env"],
		imports: [
			["bun", ["env"]],
			["node:process", ["env"]],
			["process", ["env"]],
		],
		offs: ["node/no-process-env"],
		owner: "src/client/config/**",
		properties: [
			["process", "env"],
			["Bun", "env"],
		],
		use: "readConfig from src/client/config/index.ts",
	},
	{
		imports: [
			["node:fs"],
			["node:fs/promises"],
			["fs"],
			["fs/promises"],
			["bun", ["file", "write"]],
		],
		owner: "src/client/links-store/**",
		properties: [
			["Bun", "file"],
			["Bun", "write"],
		],
		use: "readLinks or addLink from src/client/links-store/index.ts",
	},
	{
		imports: [["bun", ["serve"]]],
		owner: "src/client/http-server/**",
		properties: [["Bun", "serve"]],
		use: "startServer from src/client/http-server/index.ts",
	},
];

export { bans };

export type { Ban };
