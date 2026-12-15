import process from "node:process";

const registryPath = "src/registry.ts";
const reservedFile = "route.ts";
const entryExport = "routes";
const entryType = "Route";
const entryTypeModule = "#src/client/<fill-server-owner>/index.ts";

const featuresPrefix = "src/features/";
const noFeatures = 0;
const reservedSuffix = `/${reservedFile}`;

const importName = (feature: string): string => {
	const camel = feature.replaceAll(/-(?<letter>[a-z0-9])/gu, (_match, letter: string) =>
		letter.toUpperCase(),
	);

	return `${camel}${entryExport.replace(/^./u, (first) => first.toUpperCase())}`;
};

const listFeatures = async (): Promise<Array<string>> => {
	const reserved = await Array.fromAsync(
		new Bun.Glob(`${featuresPrefix}*${reservedSuffix}`).scan(),
	);

	return reserved
		.map((file) => file.slice(featuresPrefix.length, -reservedSuffix.length))
		.toSorted();
};

const renderRegistry = (features: ReadonlyArray<string>): string => {
	if (features.length === noFeatures) {
		return `const ${entryExport}: ReadonlyArray<never> = [];\n\nexport { ${entryExport} };\n`;
	}

	const imports = features.map(
		(feature) =>
			`import { ${entryExport} as ${importName(feature)} } from "#src/features/${feature}/index.ts";\n`,
	);

	const entries = features.map((feature) => `...${importName(feature)}`);

	return [
		`import type { ${entryType} } from "${entryTypeModule}";\n`,
		...imports,
		`\nconst ${entryExport}: ReadonlyArray<${entryType}> = [${entries.join(", ")}];\n`,
		`\nexport { ${entryExport} };\n`,
	].join("");
};

const format = async (text: string): Promise<string> => {
	const formatter = Bun.spawn(["node_modules/.bin/oxfmt", `--stdin-filepath=${registryPath}`], {
		stdin: new Blob([text]),
	});

	const formatted = await new Response(formatter.stdout).text();

	return formatted;
};

const expected = await format(renderRegistry(await listFeatures()));
const registry = Bun.file(registryPath);

if (!process.argv.includes("--check")) {
	await Bun.write(registry, expected);
} else if (!(await registry.exists()) || (await registry.text()) !== expected) {
	process.stderr.write(
		`${registryPath} differs from the reserved files ${featuresPrefix}*${reservedSuffix}. Add or remove a feature's ${reservedFile}, then run bun tools/registry.ts. Never edit ${registryPath} by hand.\n`,
	);
	process.exitCode = 1;
}
