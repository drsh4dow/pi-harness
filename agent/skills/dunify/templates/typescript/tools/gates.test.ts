import { afterEach, expect, test } from "bun:test";
import type { Ban } from "./bans.ts";
import { bans } from "./bans.ts";
import { rm } from "node:fs/promises";

const reservedFile = "src/features/gate-fixture/route.ts";

interface Gate {
	readonly command: ReadonlyArray<string>;
	readonly files: Readonly<Record<string, string>>;
	readonly messages: ReadonlyArray<string>;
	readonly name: string;
}

type BannedImport = NonNullable<Ban["imports"]>[number];

const exitSuccess = 0;
const linesOverFileCap = 601;
const gateTimeoutMs = 60_000;
const entriesOverFolderCap = 21;
const singleFile = "src/gate-fixture.ts";
const oxlint = ["node_modules/.bin/oxlint", singleFile];
const depcruise = ["node_modules/.bin/depcruise", "src", "--output-type", "err-long"];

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
		...(ban.importMeta ?? []).flatMap((property) => [
			`import.meta.${property};`,
			`const { ${property}: _ } = import.meta;`,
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

const wideFolder = Object.fromEntries(
	Array.from({ length: entriesOverFolderCap }, (_entry, index) => [
		`src/gate-fixture-wide/entry-${String(index)}.ts`,
		"export {};\n",
	]),
);

const gates: ReadonlyArray<Gate> = [
	{
		command: ["node_modules/.bin/oxfmt", "--check", singleFile],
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
		files: { [singleFile]: "export {};\n".repeat(linesOverFileCap) },
		messages: ["eslint(max-lines)"],
		name: "the file cap rejects a file over 600 lines",
	},
	{
		command: oxlint,
		files: { [singleFile]: 'export const widen = (value: "a" | "b") => value as string;\n' },
		messages: ["anti-slop(require-safety-comment-for-type-assertion)"],
		name: "the cast ban rejects an as",
	},
	...bans.map((ban) => banGate(ban)),
	{
		command: ["node_modules/.bin/ast-grep", "scan", "--rule", "rules/no-comments.yml", singleFile],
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

const placed = new Set<string>();

const fixtureRoot = (path: string): string =>
	path.replace(/(?<root>gate-fixture[^/]*).*$/u, "$<root>");

const runGate = async (
	command: ReadonlyArray<string>,
): Promise<{ code: number; output: string }> => {
	const gate = Bun.spawn([...command], { stderr: "pipe", stdout: "pipe" });
	const stdout = await new Response(gate.stdout).text();
	const stderr = await new Response(gate.stderr).text();

	return { code: await gate.exited, output: `${stdout}${stderr}` };
};

const linesWith = (output: string, message: string): Array<string> =>
	output.split("\n").filter((line) => line.includes(message));

afterEach(async () => {
	const paths = [...placed];

	placed.clear();
	await Promise.all(
		paths.map(async (path) => {
			await rm(path, { force: true, recursive: true });
		}),
	);
});

test.each(gates)(
	"$name",
	async (gate: Gate) => {
		await Promise.all(
			Object.entries(gate.files).map(async ([path, text]: readonly [string, string]) => {
				placed.add(fixtureRoot(path));
				await Bun.write(path, text);
			}),
		);

		const { code, output } = await runGate(gate.command);

		expect(code).not.toBe(exitSuccess);

		for (const message of new Set(gate.messages)) {
			expect(linesWith(output, message)).toHaveLength(
				gate.messages.filter((expected) => expected === message).length,
			);
		}
	},
	gateTimeoutMs,
);
