import { afterAll, expect, test } from "bun:test";
import { bans, store, storeEdge } from "./bans.ts";
import { mkdtemp, rm } from "node:fs/promises";
import { $ } from "bun";
import type { Ban } from "./bans.ts";
import os from "node:os";
import path from "node:path";

const reservedFile = "src/features/gate-fixture/route.ts";

interface Gate {
	readonly command: ReadonlyArray<string>;
	readonly files: Readonly<Record<string, string>>;
	readonly messages: ReadonlyArray<string> | "pass";
	readonly name: string;
}

type BannedImport = NonNullable<Ban["imports"]>[number];

const exitSuccess = 0;
const bytesOverFileCap = 20_001;
const gateTimeoutMs = 60_000;
const entriesOverFolderCap = 21;
const singleFile = "src/gate-fixture.ts";
const repo = path.join(import.meta.dir, "..");
const bin = (name: string): string => path.join(repo, "node_modules", ".bin", name);
const oxlint = [bin("oxlint"), "--format=agent", singleFile];
const testFile = "src/gate-fixture.test.ts";
const lintBoth = [...oxlint, testFile];

const adjacent =
	'const base = new URL("https://example.org");\nconst page = new URL("page", base);\n\nexport { base, page };\n';

const joined =
	'const base = URL("https://example.org"), page = new URL("page", base);\n\nexport { base, page };\n';

const listed = await $`git ls-files -z -co --exclude-standard`.cwd(repo).text();
const repoFiles = listed.split("\0").filter((file) => file !== "");

const ignoreKnown = (): Array<string> => {
	if (repoFiles.includes(".dependency-cruiser-known-violations.json")) {
		return ["--ignore-known"];
	}

	return [];
};

const depcruise = [bin("depcruise"), "src", "--output-type", "err-long", ...ignoreKnown()];

const importMetaEnv = [
	bin("ast-grep"),
	"scan",
	"--rule",
	"rules/no-import-meta-env.yml",
	singleFile,
];

const envRule = await Bun.file(path.join(repo, "rules", "no-import-meta-env.yml")).text();
const [, configMessage = ""] = /^message: (?<message>.+)$/mu.exec(envRule) ?? [];
const placeholder = "<fill-[a-z-]+>";

const envReads = [
	"import.meta.env;",
	"import.meta?.env;",
	'import.meta["env"];',
	"({ env } = import.meta);",
	"({ env: renamed } = import.meta);",
	...["const", "let"].flatMap((keyword) =>
		["{ env }", "{ env: renamed }", "{ env, url }", "{ url, env: renamed }"].map(
			(pattern) => `${keyword} ${pattern} = import.meta;`,
		),
	),
];

const importSpellings = ([module, names]: BannedImport): Array<string> => {
	if (names) {
		return names.map((name) => `import { ${name} as banned } from "${module}";`);
	}

	return [`import "${module}";`];
};

const banGate = (ban: Ban): Gate => {
	const imports = (ban.imports ?? [])
		.flatMap((banned) => importSpellings(banned))
		.map((spelling, index) => spelling.replace(" as banned ", ` as banned${String(index)} `));

	const uses = [
		...(ban.globals ?? []).flatMap((name) => [`${name};`, `globalThis.${name};`]),
		...(ban.properties ?? []).flatMap(([object, property]) => [
			`${object}.${property};`,
			`const { ${property}: _ } = ${object};`,
		]),
	];

	const spellings = [...imports, ...uses];

	return {
		command: oxlint,
		files: { [singleFile]: [...imports, ...uses.map((use) => `{\n\t${use}\n}`)].join("\n") },
		messages: spellings.map(() => `Call ${ban.use}.`),
		name: `the ban owned by ${ban.owner} rejects ${spellings.join(" ")}`,
	};
};

const boundaryGate = (rule: string, files: Readonly<Record<string, string>>): Gate => ({
	command: depcruise,
	files,
	messages: [`error ${rule}:`],
	name: `boundaries reject ${rule}`,
});

const detail = path.join(path.dirname(storeEdge), "gate-database.ts");

const database = `import { Database } from "bun:sqlite";

const database = new Database(":memory:");

const display = (name: string): string => name.trim();

const readName = (): string => display(database.filename);

export { database, readName };
`;

const encapsulated = `import { Database } from "bun:sqlite";

class Store {
	private readonly connection = new Database(":memory:");

	public name(): string {
		return this.connection.filename;
	}
}

const store = new Store();

export { store };
`;

const storeGate = (
	name: string,
	[implementation, edge]: readonly [string, string],
	messages: Gate["messages"],
): Gate => ({
	command: [bin("oxlint"), "--format=agent", storeEdge, detail],
	files: { [detail]: implementation, [storeEdge]: edge },
	messages,
	name,
});

const operation = 'export { readName } from "./gate-database.ts";\n';
const handleMessage = [`${storeEdge}:1:1: error ownership(no-store-handle)`, `Call ${store.use}.`];

const feature = "src/features/gate-reader/index.ts";

const featureFiles = (source: string): Gate["files"] => ({
	[feature]: source,
	"src/features/gate-directory/index.ts": 'export { title } from "./title.ts";\n',
	"src/features/gate-directory/title.ts": 'export const title = "Directory";\n',
	"src/primitives/gate-label/index.ts":
		"export const label = (value: string): string => value.trim();\n",
});

const imports: ReadonlyArray<string> = [
	'import { title } from "#src/features/gate-directory/index.ts";',
	'import { label } from "#src/primitives/gate-label/index.ts";',
];

const wideFolder = Object.fromEntries(
	Array.from({ length: entriesOverFolderCap }, (_entry, index) => [
		`src/gate-fixture-wide/entry-${String(index)}.ts`,
		"export {};\n",
	]),
);

const gates: ReadonlyArray<Gate> = [
	{
		command: [bin("oxfmt"), "--check", singleFile],
		files: { [singleFile]: "const   badlyFormatted =   1\nexport { badlyFormatted }\n" },
		messages: ["Format issues found"],
		name: "the formatter rejects unformatted code",
	},
	{
		command: oxlint,
		files: { [singleFile]: "debugger;\n" },
		messages: ["eslint(no-debugger)"],
		name: "the linter rejects a ceiling rule",
	},
	{
		command: oxlint,
		files: { [singleFile]: 'const count: number = "one";\n\nexport { count };\n' },
		messages: ["typescript(TS2322)"],
		name: "the type checker rejects a type error",
	},
	{
		command: oxlint,
		files: { [singleFile]: 'export const widen = (value: "a" | "b") => value as string;\n' },
		messages: ["anti-slop(require-safety-comment-for-type-assertion)"],
		name: "the cast ban rejects an as",
	},
	{
		command: lintBoth,
		files: { [singleFile]: adjacent, [testFile]: adjacent },
		messages: "pass",
		name: "source and tests accept adjacent declarations and constructor calls with new",
	},
	{
		command: lintBoth,
		files: { [singleFile]: joined, [testFile]: joined },
		messages: [
			`${singleFile}:1:1: error eslint(one-var)`,
			`${singleFile}:1:14: error eslint(new-cap)`,
			`${testFile}:1:1: error eslint(one-var)`,
			`${testFile}:1:14: error eslint(new-cap)`,
		],
		name: "source and tests reject joined declarations and a missing new",
	},
	...bans.map((ban) => banGate(ban)),
	storeGate("a private SQLite driver may back an operation", [database, operation], "pass"),
	storeGate(
		"renaming a private helper preserves the operation",
		[database.replaceAll("display", "normalize"), operation],
		"pass",
	),
	storeGate(
		"replacing SQLite behind the same public operation and extracting a pure function",
		[
			'const normalize = (name: string): string => name.trim();\n\nconst readName = (): string => normalize(":memory:");\n\nexport { readName };\n',
			operation,
		],
		"pass",
	),
	storeGate(
		"a class keeps its private database",
		[encapsulated, 'export { store } from "./gate-database.ts";\n'],
		"pass",
	),
	storeGate(
		"a public field exposes the database",
		[
			encapsulated.replace("private readonly", "public readonly"),
			'export { store } from "./gate-database.ts";\n',
		],
		handleMessage,
	),
	{
		command: [bin("oxlint"), "--format=agent", storeEdge, detail, feature],
		files: {
			[detail]: database,
			[feature]: `import { handle } from "#${storeEdge}";\n\nhandle.exec("DELETE FROM links");\n`,
			[storeEdge]: 'export { database as handle } from "./gate-database.ts";\n',
		},
		messages: handleMessage,
		name: "a feature cannot write through an aliased database re-export",
	},
	storeGate(
		"the owner rejects a wildcard database re-export",
		[database, 'export * from "./gate-database.ts";\n'],
		handleMessage,
	),
	storeGate(
		"the owner rejects a returned driver",
		[
			'import { Database } from "bun:sqlite";\n\nconst readName = (): Database => new Database(":memory:");\n\nexport { readName };\n',
			operation,
		],
		handleMessage,
	),
	storeGate(
		"the owner rejects an unrestricted file handle",
		[
			'const readName = (): Bun.BunFile => Bun.file("links.json");\n\nexport { readName };\n',
			operation,
		],
		handleMessage,
	),
	{
		command: [bin("oxlint"), "--format=agent", feature],
		files: {
			[feature]:
				'import { Database } from "bun:sqlite";\n\nnew Database("links.db").exec("DELETE FROM links");\n',
		},
		messages: [`Call ${store.use}.`],
		name: "a feature cannot open a second durable writer",
	},
	...[imports, imports.toReversed()].map((order: ReadonlyArray<string>): Gate => ({
		command: [bin("depcruise"), feature, "--output-type", "err-long"],
		files: featureFiles(`${order.join("\n")}\n\nexport const name = label(title);\n`),
		messages: "pass",
		name: `features can import public edges in either order: ${order.join(" ")}`,
	})),
	boundaryGate(
		"edge-file",
		featureFiles('export { title } from "#src/features/gate-directory/title.ts";\n'),
	),
	{
		command: importMetaEnv,
		files: { [singleFile]: envReads.map((read) => `{\n\t${read}\n}\n`).join("") },
		messages: envReads.map(() => configMessage),
		name: `the import.meta.env rule rejects ${envReads.join(" ")}`,
	},
	{
		command: [bin("ast-grep"), "scan", "--rule", "rules/no-comments.yml", singleFile],
		files: {
			[singleFile]:
				"// a line comment\nconst commented = 1;\n\n/** a doc comment */\nexport { commented };\n",
		},
		messages: ["Delete this comment.", "Delete this comment."],
		name: "the comment check rejects a line comment and a doc comment",
	},
	boundaryGate("feature-imports", {
		"src/features/gate-fixture/index.ts": 'export * from "#src/registry.ts";\n',
	}),
	boundaryGate("client-imports", {
		"src/client/gate-fixture/index.ts": 'export * from "#src/features/gate-fixture/index.ts";\n',
		"src/features/gate-fixture/index.ts": "export {};\n",
	}),
	boundaryGate("primitives-imports", {
		"src/client/gate-fixture/index.ts": "export {};\n",
		"src/primitives/gate-fixture/index.ts": 'export * from "#src/client/gate-fixture/index.ts";\n',
	}),
	boundaryGate("edge-file", {
		"src/client/gate-fixture/inner.ts": "export {};\n",
		"src/gate-fixture.ts": 'export * from "#src/client/gate-fixture/inner.ts";\n',
	}),
	boundaryGate("root-files", {
		[singleFile]: 'export { join } from "node:path";\n',
	}),
	boundaryGate("root-files-orphan", { [singleFile]: "export const orphan = 1;\n" }),
	boundaryGate("root-imports", {
		"src/gate-fixture-app.ts": "export {};\n",
		"src/index.ts": 'export * from "#src/gate-fixture-app.ts";\n',
	}),
	boundaryGate("no-circular", {
		"src/gate-fixture-app.ts": 'export * from "#src/gate-fixture-routes.ts";\n',
		"src/gate-fixture-routes.ts": 'export * from "#src/gate-fixture-app.ts";\n',
	}),
	boundaryGate("folders-by-row", {
		"src/gate-fixture-utils/helper.ts": "export {};\n",
		"src/gate-fixture.ts": 'export * from "#src/gate-fixture-utils/helper.ts";\n',
	}),
	{
		command: ["sh", "tools/width.sh", "size-limits.txt", "src"],
		files: wideFolder,
		messages: ["Folder rule:"],
		name: "the width gate rejects a folder over the cap",
	},
	{
		command: ["sh", "tools/file-size.sh", "size-limits.txt"],
		files: { [singleFile]: "x".repeat(bytesOverFileCap) },
		messages: [
			`${singleFile} is 5001 tokens, over the cap of 5000. Apply the folder rule: make it a folder named for its concept`,
		],
		name: "the file size gate rejects a file over 5000 tokens",
	},
	{
		command: ["bun", "tools/registry.ts", "--check"],
		files: { [reservedFile]: "export {};\n" },
		messages: ["differs from the reserved files"],
		name: "registry drift rejects a reserved file missing from the registry",
	},
	{
		command: ["sh", "tools/expiry.sh", "src/gate-fixture-limits.txt"],
		files: {
			"src/gate-fixture-limits.txt": "src/gate-fixture 30 an expired exception until 2020-01-01\n",
		},
		messages: ["expired on 2020-01-01"],
		name: "expiry rejects an exception past its date",
	},
	{
		command: ["sh", "tools/expiry.sh", "src/gate-fixture-limits.txt"],
		files: {
			"src/gate-fixture-limits.txt": "src/gate-fixture 30 a far exception until 2999-01-01\n",
		},
		messages: ["An exception lasts at most 90 days"],
		name: "expiry rejects an exception more than 90 days out",
	},
	{
		command: ["sh", "tools/markdown.sh", "markdown-paths.txt"],
		files: { "src/gate-fixture.md": "# stray\n" },
		messages: ["is markdown outside markdown-paths.txt"],
		name: "the markdown gate rejects a stray markdown file",
	},
];

const scratch = await mkdtemp(path.join(os.tmpdir(), "gates-"));

await $`cp -a ${path.join(repo, "node_modules")} ${scratch}`;

const copyOfRepo = async (copy: string): Promise<void> => {
	await Promise.all(
		repoFiles.map(async (file) => {
			const source = Bun.file(path.join(repo, file));

			if (await source.exists()) {
				await Bun.write(path.join(copy, file), source);
			}
		}),
	);
	await $`git init -q`.cwd(copy);
};

const runInCopy = async (
	files: Readonly<Record<string, string>>,
	command: ReadonlyArray<string>,
): Promise<{ code: number; output: string }> => {
	let copy = scratch;

	if (!command.includes("tools/registry.ts")) {
		copy = await mkdtemp(path.join(scratch, "gate-"));
	}

	await copyOfRepo(copy);

	await Promise.all(
		Object.entries(files).map(async ([file, text]: readonly [string, string]) => {
			await Bun.write(path.join(copy, file), text);
		}),
	);

	const gate = Bun.spawn([...command], { cwd: copy, stderr: "pipe", stdout: "pipe" });
	const stdout = await new Response(gate.stdout).text();
	const stderr = await new Response(gate.stderr).text();

	return { code: await gate.exited, output: `${stdout}${stderr}` };
};

const linesWith = (output: string, message: string): Array<string> =>
	output.split("\n").filter((line) => line.includes(message));

afterAll(async () => {
	await rm(scratch, { force: true, recursive: true });
});

test.concurrent.each(gates)(
	"$name",
	async (gate: Gate) => {
		const { code, output } = await runInCopy(gate.files, gate.command);

		if (gate.messages === "pass") {
			expect(code, output).toBe(exitSuccess);

			if (gate.command.includes(bin("depcruise"))) {
				expect(output).toContain("no dependency violations found");
			} else {
				expect(output).toBe("");
			}

			return;
		}

		expect(code).not.toBe(exitSuccess);

		for (const message of new Set(gate.messages)) {
			expect(linesWith(output, message), output).toHaveLength(
				gate.messages.filter((expected) => expected === message).length,
			);
		}
	},
	gateTimeoutMs,
);

test("every placeholder from the kit is filled", async () => {
	const found = await $`git grep --untracked -n -o -E ${placeholder}`.cwd(repo).nothrow().quiet();

	const unfilled = found
		.text()
		.split("\n")
		.values()
		.filter((line) => line !== "")
		.map((line) => `${line}: replace it with the repo's own value from the layout map`)
		.toArray();

	expect(unfilled).toEqual([]);
});

test(
	"the import.meta.env rule passes an env field on another object and other import.meta fields",
	async () => {
		const { code, output } = await runInCopy(
			{
				[singleFile]:
					'const deployment = { env: "prod" };\n\nexport const target = deployment.env;\n\nconst { url } = import.meta;\n\n({ url } = import.meta);\n',
			},
			importMetaEnv,
		);

		expect({ code, matches: linesWith(output, configMessage) }).toEqual({
			code: exitSuccess,
			matches: [],
		});
	},
	gateTimeoutMs,
);
