import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import { bin, copyOf, rejects, repo, run } from "./scratch.fixture.ts";

const scratch = scratchFolder("gates-test");

interface BunUse {
	readonly ban: string;
	readonly spellings: number;
	readonly rejectedIn: ReadonlyArray<string>;
	readonly passedIn: ReadonlyArray<string>;
}

const bunUses: ReadonlyArray<BunUse> = [
	{
		ban: "store",
		spellings: 14,
		rejectedIn: ["src/features/sample/store.ts", "agent/bin/cmd/store.ts"],
		passedIn: ["src/client/sample/store.ts", "devtools/sample/store.ts", "src/features/sample/store.test.ts"],
	},
	{
		ban: "process",
		spellings: 21,
		rejectedIn: ["src/features/sample/process.ts", "agent/extensions/sample/index.ts"],
		passedIn: [
			"src/client/sample/process.ts",
			"devtools/sample/process.ts",
			"src/features/sample/process.fixture.ts",
		],
	},
	{
		ban: "server",
		spellings: 7,
		rejectedIn: ["src/features/sample/server.ts", "devtools/sample/server.ts"],
		passedIn: [
			"devtools/driver/scripted/server.ts",
			"devtools/sample/server.test.ts",
			"src/features/sample/server.scenario.ts",
		],
	},
	{
		ban: "sleep",
		spellings: 7,
		rejectedIn: ["src/features/sample/sleep.test.ts", "devtools/sample/sleep.scenario.ts"],
		passedIn: ["src/features/sample/sleep.ts", "devtools/sample/sleep.ts"],
	},
];

const placements = Arr.flatMap(bunUses, ({ ban, spellings, rejectedIn, passedIn }) => [
	...Arr.map(rejectedIn, (path) => ({
		ban,
		count: spellings,
		name: `no-globalthis-bun-${ban} rejects each spelling in ${path}`,
		path,
	})),
	...Arr.map(passedIn, (path) => ({ ban, count: 0, name: `no-globalthis-bun-${ban} passes ${path}`, path })),
]);

const Scanned = Schema.Struct({ file: Schema.String, ruleId: Schema.String }).pipe(Schema.Array, Schema.fromJsonString);

const scanBunUses = Effect.gen(function* () {
	const dir = `${scratch}/globalthis-bun`;

	yield* Effect.forEach(placements, ({ ban, path }) =>
		Effect.promise(
			() =>
				Bun.$`mkdir -p ${dir}/${Str.replace(/\/[^/]+$/u, "")(path)} && cp ${import.meta.dirname}/fixtures/globalthis-bun/${ban}.ts ${dir}/${path}`,
		),
	);

	const { stdout } = yield* run({
		cwd: dir,
		command: [
			`${bin}/ast-grep`,
			"scan",
			"--config",
			`${repo}/sgconfig.yml`,
			"--filter",
			"^no-globalthis-bun-",
			"--json=compact",
			"src",
			"devtools",
			"agent",
		],
	});

	return yield* Effect.orDie(Schema.decodeEffect(Scanned)(stdout));
});

const bunMatches = await Effect.runPromise(scanBunUses);

test.each(placements)("$name", ({ ban, path, count }) => {
	const found = Arr.filter(bunMatches, ({ file, ruleId }) => file === path && ruleId === `no-globalthis-bun-${ban}`);

	expect(found).toHaveLength(count);
});

interface GateRun {
	readonly fixture: string;
	readonly gate: string;
	readonly command: ReadonlyArray<string>;
	readonly messages: ReadonlyArray<string>;
}

const failsWith = ({ fixture, gate, command, messages }: GateRun): Promise<void> =>
	rejects({ setup: copyOf({ fixture, dir: `${scratch}/${gate}` }), command, messages });

const wideFolder = (entries: number): Effect.Effect<string> =>
	Effect.gen(function* () {
		const dir = `${scratch}/width`;
		const wide = `${dir}/src/features/wide`;
		const files = Array.from({ length: entries }, (_entry, index) => `${wide}/${index}.ts`);

		yield* Effect.promise(() => Bun.$`mkdir -p ${wide} && touch ${dir}/size-limits.txt ${files}`);

		return dir;
	});

test("the boundary gate rejects a client that imports a type from a feature", () =>
	failsWith({
		fixture: "boundaries",
		gate: "boundaries",
		command: [`${bin}/depcruise`, "src", "--config", `${repo}/.dependency-cruiser.json`, "--output-type", "err-long"],
		messages: ["error client-imports: src/client/leaky/index.ts → src/features/sample/index.ts"],
	}));

test("the boundary gate rejects an import three folders deep that reaches past an edge file in src", () =>
	failsWith({
		fixture: "edge-file",
		gate: "edge-file-src",
		command: [`${bin}/depcruise`, "src", "--config", `${repo}/.dependency-cruiser.json`, "--output-type", "err-long"],
		messages: [
			"error edge-file: src/features/sample/parts/deep/user.ts → src/features/sample/other/inner/leaf.ts",
			"Import a folder from outside it only through its edge file, index.ts.",
		],
	}));

test("the boundary gate rejects an import three folders deep that reaches past an edge file in devtools", () =>
	failsWith({
		fixture: "edge-file",
		gate: "edge-file-devtools",
		command: [
			`${bin}/depcruise`,
			"devtools",
			"--config",
			`${repo}/.dependency-cruiser.json`,
			"--output-type",
			"err-long",
		],
		messages: [
			"error devtools-edge-file: devtools/driver/guides/deep/user.ts → devtools/driver/align/inner/leaf.ts",
			"Import a folder from outside it only through its edge file, index.ts.",
		],
	}));

test("the delegate model ban rejects a registry lookup in owned-work outside models.ts", () =>
	failsWith({
		fixture: "bans",
		gate: "ast-grep-bans",
		command: [`${bin}/ast-grep`, "scan", "--config", `${repo}/sgconfig.yml`, "src"],
		messages: ["Call modelOf from src/features/owned-work/models.ts"],
	}));

test("the git ban rejects a git spawned outside src/client/git", () =>
	failsWith({
		fixture: "raw-git",
		gate: "raw-git",
		command: [`${bin}/ast-grep`, "scan", "--config", `${repo}/sgconfig.yml`, "src"],
		messages: [
			"Run git through `git` from #src/client/git/index.ts, which drops the caller's repository variables such as GIT_DIR.",
		],
	}));

test("the comment check rejects a line comment, a doc comment and an oxlint-disable directive", () =>
	failsWith({
		fixture: "comments",
		gate: "no-comments",
		command: [`${bin}/ast-grep`, "scan", "--config", `${repo}/sgconfig.yml`, "--filter", "^no-comments", "src"],
		messages: [
			"Delete this comment. Say it with a name, a type, an assertion, a test or an issue. A decision or a fact from outside the repository goes in the commit body.",
			"// Says what the next line does.",
			"/** Says what wire is. */",
			"// oxlint-disable-next-line eslint/no-console",
		],
	}));

test("the ast-grep checks reject a dynamic import and a relative import without .ts", () =>
	failsWith({
		fixture: "comments",
		gate: "imports",
		command: [`${bin}/ast-grep`, "scan", "--config", `${repo}/sgconfig.yml`, "src"],
		messages: ["Import at the top of the file", "End a relative import in .ts"],
	}));

test("the width gate rejects a folder of 21 entries and names the folder rule", () =>
	rejects({
		setup: wideFolder(21),
		command: ["sh", `${repo}/devtools/width.sh`, "size-limits.txt", "src"],
		messages: [
			"src/features/wide holds 21 entries, over 20. Folder rule: move each concept into a folder named for it, with its edge file inside.",
		],
	}));
